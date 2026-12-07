#ifdef _WIN32
    #ifndef _WIN32_WINNT
        #define _WIN32_WINNT 0x0600
    #endif
    #include <winsock2.h>
    #include <ws2tcpip.h>
    #include <process.h>
    #define CLOSE_SOCKET(s) closesocket(s)
#else
    #define _POSIX_C_SOURCE 200809L
    #include <unistd.h>
    #include <pthread.h>
    #include <errno.h>
    #include <sys/types.h>
    #include <sys/socket.h>
    #include <netinet/in.h>
    #include <arpa/inet.h>
    #define CLOSE_SOCKET(s) close(s)
#endif

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <inttypes.h>
#include <time.h>

#define DEFAULT_HOST "127.0.0.1"
#define DEFAULT_PORT 8080
#include "net_framing.h"
#include "auth_msg.h"
#include "json_wire.h"

typedef struct {
    socket_t socket;
#ifdef _WIN32
    CRITICAL_SECTION lock;
#else
    pthread_mutex_t lock;
#endif
    uint64_t match_id, attempt, question_id, deadline_ms;
    uint64_t round_id, round_question;
} CliSelection;

#ifdef _WIN32
#define CLI_LOCK(cli) EnterCriticalSection(&(cli)->lock)
#define CLI_UNLOCK(cli) LeaveCriticalSection(&(cli)->lock)
#else
#define CLI_LOCK(cli) pthread_mutex_lock(&(cli)->lock)
#define CLI_UNLOCK(cli) pthread_mutex_unlock(&(cli)->lock)
#endif

static uint64_t cli_time_ms(void) {
#ifdef _WIN32
    return GetTickCount64();
#else
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (uint64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
#endif
}

/* These fields use the canonical numeric format of server events. */
static uint64_t event_number(const char *frame, const char *key) {
    const char *field = strstr(frame, key);
    return field ? strtoull(field + strlen(key), NULL, 10) : 0;
}

static void init_network(void)
{
#ifdef _WIN32
    WSADATA wsa_data;
    int res = WSAStartup(MAKEWORD(2, 2), &wsa_data);
    if (res != 0) {
        fprintf(stderr, "Lỗi WSAStartup thất bại: %d\n", res);
        exit(EXIT_FAILURE);
    }
#endif
}

static void cleanup_network(void)
{
#ifdef _WIN32
    WSACleanup();
#endif
}

static void print_events(CliSelection *cli) {
    NetRecvBuffer *buffer = malloc(sizeof(*buffer));
    char *frame = malloc(NET_MAX_MSG_LEN + 1);
    if (buffer && frame) {
        net_recv_buffer_init(buffer);
        while (net_recv_message(cli->socket, buffer, frame, NET_MAX_MSG_LEN + 1) == NET_STATUS_OK) {
            AuthMsgType type = parse_message_type(frame);
            if (strncmp(frame, "{\"type\":\"MATCH_STATE\"", sizeof("{\"type\":\"MATCH_STATE\"")-1) == 0) {
                CLI_LOCK(cli);
                cli->match_id = event_number(frame, "\"match_id\":");
                cli->round_id = strstr(frame, "\"phase\":\"ROUND_ACTIVE\"") ?
                                event_number(frame, "\"round_id\":") : 0;
                cli->round_question = event_number(frame, "\"question_id\":");
                cli->attempt = event_number(frame, "\"selection_attempt\":");
                cli->question_id = strstr(frame, "\"phase\":\"SELECTING_MAIN\"") ? cli->round_question : 0;
                cli->deadline_ms = cli_time_ms() + event_number(frame, "\"remaining_ms\":");
                CLI_UNLOCK(cli);
            } else if (type == MSG_TYPE_SELECTION_QUESTION) {
                CLI_LOCK(cli);
                cli->match_id = event_number(frame, "\"match_id\":");
                cli->attempt = event_number(frame, "\"selection_attempt\":");
                cli->question_id = event_number(frame, "\"question_id\":");
                cli->deadline_ms = cli_time_ms() + event_number(frame, "\"timeout_seconds\":") * 1000;
                CLI_UNLOCK(cli);
            } else if (type == MSG_TYPE_ROUND_STARTED) {
                CLI_LOCK(cli);
                cli->match_id = event_number(frame, "\"match_id\":");
                cli->round_id = event_number(frame, "\"round_id\":");
                cli->round_question = event_number(frame, "\"question_id\":");
                cli->deadline_ms = 0;
                CLI_UNLOCK(cli);
            } else if (type == MSG_TYPE_ROUND_RESULT) {
                CLI_LOCK(cli);
                cli->round_id = 0;
                cli->deadline_ms = 0;
                CLI_UNLOCK(cli);
            } else if (type == MSG_TYPE_ROLE_ASSIGNED ||
                       strncmp(frame, "{\"type\":\"SELECTION_RETRY\"",
                               sizeof("{\"type\":\"SELECTION_RETRY\"") - 1) == 0 ||
                       strncmp(frame, "{\"type\":\"SELECTION_STOPPED\"",
                               sizeof("{\"type\":\"SELECTION_STOPPED\"") - 1) == 0) {
                CLI_LOCK(cli);
                cli->question_id = 0;
                if (!cli->round_id) cli->deadline_ms = 0;
                CLI_UNLOCK(cli);
            }
            puts(frame);
            fflush(stdout);
        }
    }
    free(frame);
    free(buffer);
}

#ifdef _WIN32
static unsigned __stdcall event_worker(void *arg)
#else
static void *event_worker(void *arg)
#endif
{
    print_events(arg);
#ifdef _WIN32
    return 0;
#else
    return NULL;
#endif
}

static bool cli_number(const char *text, uint64_t maximum, uint64_t *number) {
    if (!text || !*text) return false;
    uint64_t value = 0;
    for (; *text; ++text) {
        if (*text < '0' || *text > '9') return false;
        unsigned digit = (unsigned)(*text - '0');
        if (value > maximum/10 || (value == maximum/10 && digit > maximum%10)) return false;
        value = value*10 + digit;
    }
    *number = value;
    return true;
}

static int history_command(char *line, char *out, size_t cap) {
    size_t length = strcspn(line, " ");
    bool history = length == 7 && strncmp(line,"history",length)==0;
    bool board = length == 11 && strncmp(line,"leaderboard",length)==0;
    bool detail = length == 11 && strncmp(line,"matchdetail",length)==0;
    if (!history && !board && !detail) return 0;
    strtok(line," ");
    char *argument = strtok(NULL," ");
    const char *section = "SUMMARY";
    uint64_t id = 0, offset = 0;
    if (detail) {
        if (!cli_number(argument,INT64_MAX,&id) || !id) return -1;
        argument = strtok(NULL," ");
        if (argument) {
            if (strcmp(argument,"SUMMARY") && strcmp(argument,"MY_RESULT") &&
                strcmp(argument,"PLAYERS") && strcmp(argument,"ROUNDS")) return -1;
            section = argument;
            argument = strtok(NULL," ");
        }
    }
    if ((argument && !cli_number(argument,1000000,&offset)) || strtok(NULL," ")) return -1;
    int n = detail ? snprintf(out,cap,
           "{\"type\":\"GET_MATCH_DETAIL\",\"match_id\":%" PRIu64 ",\"section\":\"%s\",\"offset\":%" PRIu64 "}\n",
           id,section,offset) : snprintf(out,cap,
           "{\"type\":\"%s\",\"offset\":%" PRIu64 "}\n",
           history ? "GET_MATCH_HISTORY" : "GET_LEADERBOARD", offset);
    return n < 0 || (size_t)n >= cap ? -1 : n;
}

static int interactive(socket_t socket) {
    CliSelection cli = {.socket = socket};
#ifdef _WIN32
    InitializeCriticalSection(&cli.lock);
    uintptr_t reader = _beginthreadex(NULL, 0, event_worker, &cli, 0, NULL);
    if (!reader) {
        DeleteCriticalSection(&cli.lock);
        return EXIT_FAILURE;
    }
#else
    pthread_t reader;
    if (pthread_mutex_init(&cli.lock, NULL) != 0) return EXIT_FAILURE;
    if (pthread_create(&reader, NULL, event_worker, &cli) != 0) {
        pthread_mutex_destroy(&cli.lock);
        return EXIT_FAILURE;
    }
#endif
    puts("Enter JSON for REGISTER/LOGIN or use: join leave ready unready roster start selection answer A skip resume ID sync ID remaining chat TEXT history [offset] leaderboard [offset] matchdetail ID [section [offset]] quit");
    char line[NET_MAX_MSG_LEN + 1];
    char selection_request[256];
    const struct { const char *command; const char *message; } commands[] = {
        {"join", "{\"type\":\"JOIN_LOBBY\"}\n"},
        {"leave", "{\"type\":\"LEAVE_LOBBY\"}\n"},
        {"ready", "{\"type\":\"SET_READY\",\"ready\":true}\n"},
        {"unready", "{\"type\":\"SET_READY\",\"ready\":false}\n"},
        {"roster", "{\"type\":\"GET_LOBBY\"}\n"},
        {"start", "{\"type\":\"START_GAME\"}\n"},
    };
    int result = EXIT_SUCCESS;
    while (fgets(line, sizeof(line), stdin)) {
        size_t length = strlen(line);
        if (!length || line[length - 1] != '\n') {
            int ch;
            while ((ch = getchar()) != '\n' && ch != EOF) {}
            fputs("Line too long or missing LF\n", stderr);
            continue;
        }
        char chat_request[6 * 512 + 64];
        const char *request = line;
        if (line[0] != '{') {
            line[strcspn(line, "\r\n")] = '\0';
            if (strcmp(line, "quit") == 0) break;
            if (strcmp(line, "selection") == 0 || strcmp(line, "remaining") == 0) {
                CLI_LOCK(&cli);
                uint64_t deadline = cli.deadline_ms;
                CLI_UNLOCK(&cli);
                uint64_t now = cli_time_ms();
                printf("%s remaining (local estimate): %" PRIu64 "s\n",
                       line[0] == 's' ? "Selection" : "Phase",
                       deadline > now ? (deadline - now + 999) / 1000 : 0);
                fflush(stdout);
                continue;
            }
            request = NULL;
            int history_length = history_command(line,selection_request,sizeof(selection_request));
            if (history_length < 0) {
                fputs("Invalid history command\n", stderr);
                continue;
            }
            if (history_length > 0) request = selection_request;
            if (strncmp(line, "resume ", 7) == 0 || strncmp(line, "sync ", 5) == 0) {
                bool resume = line[0] == 'r';
                const char *digits = line + (resume ? 7 : 5);
                char *end;
                uint64_t id = strtoull(digits, &end, 10);
                if (*digits < '0' || *digits > '9' || !id || *end) {
                    fputs("Invalid match ID\n", stderr);
                    continue;
                }
                snprintf(selection_request, sizeof(selection_request),
                         "{\"type\":\"%s\",\"match_id\":%" PRIu64 "}\n",
                         resume ? "RECONNECT" : "GET_MATCH_STATE", id);
                request = selection_request;
            }
            if (strncmp(line, "chat ", 5) == 0) {
                char message[6 * 512 + 1];
                if (!json_escape(line+5, message, sizeof(message)) || strlen(message) > 512) {
                    fputs("Invalid chat message\n", stderr);
                    continue;
                }
                snprintf(chat_request, sizeof(chat_request),
                         "{\"type\":\"CHAT_SEND\",\"message\":\"%s\"}\n", message);
                request = chat_request;
            }
            if (strcmp(line, "skip") == 0) {
                CLI_LOCK(&cli);
                uint64_t match = cli.match_id, round = cli.round_id, question = cli.round_question;
                CLI_UNLOCK(&cli);
                if (!round) {
                    fputs("No active gameplay question\n", stderr);
                    continue;
                }
                snprintf(selection_request, sizeof(selection_request),
                         "{\"type\":\"SKIP_REQUEST\",\"match_id\":%" PRIu64
                         ",\"round_id\":%" PRIu64 ",\"phase_id\":%" PRIu64
                         ",\"question_id\":%" PRIu64 "}\n", match, round, round, question);
                request = selection_request;
            }
            if (strncmp(line, "answer ", 7) == 0 && strlen(line) == 8 &&
                line[7] >= 'A' && line[7] <= 'D') {
                CLI_LOCK(&cli);
                uint64_t match = cli.match_id, attempt = cli.attempt, question = cli.question_id;
                CLI_UNLOCK(&cli);
                if (!question) {
                    fputs("No active selection question\n", stderr);
                    continue;
                }
                snprintf(selection_request, sizeof(selection_request),
                         "{\"type\":\"SELECTION_ANSWER\",\"match_id\":%" PRIu64
                         ",\"selection_attempt\":%" PRIu64 ",\"question_id\":%" PRIu64
                         ",\"choice\":\"%c\"}\n", match, attempt, question, line[7]);
                request = selection_request;
            }
            for (size_t i = 0; i < sizeof(commands) / sizeof(commands[0]); ++i)
                if (strcmp(line, commands[i].command) == 0) request = commands[i].message;
            if (!request) {
                fputs("Unknown command\n", stderr);
                continue;
            }
        }
        if (net_send_all_timed(socket, request, strlen(request), 1000) != NET_STATUS_OK) {
            result = EXIT_FAILURE;
            break;
        }
    }
#ifdef _WIN32
    shutdown(socket, SD_BOTH);
    WaitForSingleObject((HANDLE)reader, INFINITE);
    CloseHandle((HANDLE)reader);
    DeleteCriticalSection(&cli.lock);
#else
    shutdown(socket, SHUT_RDWR);
    pthread_join(reader, NULL);
    pthread_mutex_destroy(&cli.lock);
#endif
    return result;
}

int main(int argc, char *argv[])
{
    const char *server_ip = DEFAULT_HOST;
    int port = DEFAULT_PORT;

    if (argc >= 2) {
        server_ip = argv[1];
    }
    if (argc >= 3) {
        port = atoi(argv[2]);
        if (port <= 0 || port > 65535) {
            fprintf(stderr, "Cổng không hợp lệ: %s (chỉ cho phép 1-65535)\n", argv[2]);
            return EXIT_FAILURE;
        }
    }

    init_network();

    socket_t sock = socket(AF_INET, SOCK_STREAM, 0);
#ifdef _WIN32
    if (sock == INVALID_SOCKET) {
#else
    if (sock < 0) {
#endif
        perror("Lỗi tạo socket client");
        cleanup_network();
        return EXIT_FAILURE;
    }

    struct sockaddr_in server_addr;
    memset(&server_addr, 0, sizeof(server_addr));
    server_addr.sin_family = AF_INET;
    server_addr.sin_port = htons((uint16_t)port);
    if (inet_pton(AF_INET, server_ip, &server_addr.sin_addr) <= 0) {
        fprintf(stderr, "Địa chỉ IP server không hợp lệ: %s\n", server_ip);
        CLOSE_SOCKET(sock);
        cleanup_network();
        return EXIT_FAILURE;
    }

    printf("Đang kết nối tới server %s:%d ...\n", server_ip, port);
    if (connect(sock, (struct sockaddr *)&server_addr, sizeof(server_addr)) < 0) {
        perror("Lỗi kết nối tới server");
        CLOSE_SOCKET(sock);
        cleanup_network();
        return EXIT_FAILURE;
    }

    printf("Kết nối tới server %s:%d thành công!\n", server_ip, port);

    if (argc >= 4 && strcmp(argv[3], "--interactive") == 0) {
        int result = interactive(sock);
        CLOSE_SOCKET(sock);
        cleanup_network();
        return result;
    }

    const char request[] = "{\"type\":\"JOIN_LOBBY\"}\n";
    NetRecvBuffer *recv_buffer = malloc(sizeof(*recv_buffer));
    char *message = malloc(NET_MAX_MSG_LEN + 1);
    int result = EXIT_FAILURE;
    if (recv_buffer && message) {
        net_recv_buffer_init(recv_buffer);
        if (net_send_all_timed(sock, request, sizeof(request) - 1, 1000) == NET_STATUS_OK &&
            net_recv_message(sock, recv_buffer, message, NET_MAX_MSG_LEN + 1) == NET_STATUS_OK) {
            puts(message);
            result = EXIT_SUCCESS;
        } else {
            fprintf(stderr, "TCP JSON-line exchange failed\n");
        }
    }
    free(recv_buffer);
    free(message);
    CLOSE_SOCKET(sock);
    cleanup_network();

    return result;
}
