#ifdef _WIN32
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#include <process.h>
#include <windows.h>
#include <winsock2.h>
#include <ws2tcpip.h>
typedef int socklen_t;
#define CLOSE_SOCKET(s) closesocket(s)
typedef HANDLE thread_t;
#define IS_INVALID_SOCKET(s) ((s) == INVALID_SOCKET)
#else
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <pthread.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>
#define CLOSE_SOCKET(s) close(s)
#define IS_INVALID_SOCKET(s) ((s) < 0)
typedef pthread_t thread_t;
#endif

#include <stdint.h>
#include <inttypes.h>
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "auth_crypto.h"
#include "auth_msg.h"
#include "db.h"
#include "match.h"
#include "json_wire.h"
#include "net_framing.h"

#define DEFAULT_HOST "127.0.0.1"
#define DEFAULT_PORT 8080
#define DEFAULT_DB_PATH "server.db"
#define BACKLOG_QUEUE 128
#define MAX_CONCURRENT_CLIENTS 100
#define SESSION_EXPIRY_SECONDS (24 * 3600) /* 24 giờ */

typedef struct SendFrame {
  struct SendFrame *next;
  struct SendFrame *previous;
  size_t length;
  size_t sent;
  uint64_t queued_at;
  bool join_snapshot;
  char data[];
} SendFrame;
typedef struct {
  socket_t client_sock;
  struct sockaddr_in client_addr;
  int route;
  bool retiring, writing, failed, stopped;
  size_t queued_bytes;
  size_t queued_frames, peak_frames, peak_bytes, dropped_chat;
  uint64_t peak_wait_ns, peak_send_ns;
#ifndef _WIN32
  uint64_t retry_after_ns, stalled_since_ns;
#endif
  SendFrame *head, *tail;
} ClientContext;

/* Trạng thái dùng chung và bộ khóa mutex */
static int g_active_clients = 0;
static int g_next_route = 0;
static ClientContext *g_connections[MAX_CONCURRENT_CLIENTS];
static sqlite3 *g_db = NULL;
static MatchContext g_active_match;
static uint64_t g_reception_sequence;
/* Cached public events are replaced under the match lock. */
static char g_question_event[NET_MAX_MSG_LEN + 1];
static char g_result_event[NET_MAX_MSG_LEN + 1];
static uint64_t g_event_match;
static MatchPlayer g_postgame[MAX_MATCH_PLAYERS];
static int g_postgame_count;
static int64_t g_postgame_match;
static unsigned g_pending_answers;
/* Protected by the match lock. Multiple Ready mutations may share a roster. */
static bool g_ready_roster_pending;
static bool g_queue_metrics;
static bool g_request_metrics;
static bool g_transport_metrics;
static size_t g_queue_bytes, g_queue_frames, g_peak_bytes, g_peak_frames, g_overloaded_routes;

typedef struct {
  uint64_t received_ns;
  uint64_t sequence;
  AuthMsgType kind;
  bool pending;
  bool chat_open;
  int64_t chat_match_id;
  MatchState chat_phase;
} AnswerReceipt;

#ifdef _WIN32
static CRITICAL_SECTION g_clients_lock;
static CONDITION_VARIABLE g_send_ready = CONDITION_VARIABLE_INIT;
static void wait_send(void) {
  SleepConditionVariableCS(&g_send_ready, &g_clients_lock, INFINITE);
}
static void signal_send(void) { WakeAllConditionVariable(&g_send_ready); }
static CRITICAL_SECTION g_db_lock;
static CRITICAL_SECTION g_match_lock;
static void init_sync(void) {
  InitializeCriticalSection(&g_clients_lock);
  InitializeCriticalSection(&g_db_lock);
  InitializeCriticalSection(&g_match_lock);
}
static void cleanup_sync(void) {
  DeleteCriticalSection(&g_clients_lock);
  DeleteCriticalSection(&g_db_lock);
  DeleteCriticalSection(&g_match_lock);
}
static void lock_sync(void) { EnterCriticalSection(&g_clients_lock); }
static void unlock_sync(void) { LeaveCriticalSection(&g_clients_lock); }
static void lock_db(void) { EnterCriticalSection(&g_db_lock); }
static void unlock_db(void) { LeaveCriticalSection(&g_db_lock); }
static void lock_match(void) { EnterCriticalSection(&g_match_lock); }
static void unlock_match(void) { LeaveCriticalSection(&g_match_lock); }
#else
static pthread_mutex_t g_clients_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t g_send_ready = PTHREAD_COND_INITIALIZER;
static void wait_send(void) { pthread_cond_wait(&g_send_ready, &g_clients_lock); }
static void signal_send(void) { pthread_cond_broadcast(&g_send_ready); }
static pthread_mutex_t g_db_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_mutex_t g_match_lock = PTHREAD_MUTEX_INITIALIZER;
static void init_sync(void) {}
static void cleanup_sync(void) {
  pthread_mutex_destroy(&g_clients_lock);
  pthread_mutex_destroy(&g_db_lock);
  pthread_mutex_destroy(&g_match_lock);
}
static void lock_sync(void) { pthread_mutex_lock(&g_clients_lock); }
static void unlock_sync(void) { pthread_mutex_unlock(&g_clients_lock); }
static void lock_db(void) { pthread_mutex_lock(&g_db_lock); }
static void unlock_db(void) { pthread_mutex_unlock(&g_db_lock); }
static void lock_match(void) { pthread_mutex_lock(&g_match_lock); }
static void unlock_match(void) { pthread_mutex_unlock(&g_match_lock); }
#endif

static void init_network(void) {
#ifdef _WIN32
  WSADATA wsa_data;
  int res = WSAStartup(MAKEWORD(2, 2), &wsa_data);
  if (res != 0) {
    fprintf(stderr, "Lỗi WSAStartup thất bại: %d\n", res);
    exit(EXIT_FAILURE);
  }
#endif
  init_sync();
}

static void cleanup_network(void) {
#ifdef _WIN32
  WSACleanup();
#endif
  cleanup_sync();
}

#define SEND_QUEUE_BYTES (2 * 1024 * 1024)
#define SEND_TIMEOUT_MS 25
#ifndef _WIN32
#define SEND_RETRY_NS UINT64_C(2000000)
#define SEND_STALL_NS UINT64_C(2000000000)

static void wait_send_retry(void) {
  struct timespec until;
  clock_gettime(CLOCK_REALTIME, &until);
  until.tv_nsec += (long)SEND_RETRY_NS;
  if (until.tv_nsec >= 1000000000L) {
    until.tv_nsec -= 1000000000L;
    ++until.tv_sec;
  }
  pthread_cond_timedwait(&g_send_ready, &g_clients_lock, &until);
}
#endif

/* Registry and FIFO ownership are guarded by g_clients_lock. Only the
 * dispatcher writes to sockets. Routing IDs are independent of descriptors. */
static void clear_frames(ClientContext *ctx) {
  g_queue_bytes -= ctx->queued_bytes;
  g_queue_frames -= ctx->queued_frames;
  while (ctx->head) {
    SendFrame *frame = ctx->head;
    ctx->head = frame->next;
    free(frame);
  }
  ctx->tail = NULL;
  ctx->queued_bytes = 0;
  ctx->queued_frames = 0;
}

static bool enqueue_with_limit(int route, const char *data, size_t cap, int length,
                               bool chat, bool join_snapshot) {
  if (length <= 0 || (size_t)length >= cap || length > NET_MAX_MSG_LEN ||
      data[length - 1] != '\n') {
    fprintf(stderr, "Outgoing JSON frame rejected by serializer\n");
    return false;
  }

  lock_sync();
  for (int i = 0; i < MAX_CONCURRENT_CLIENTS; ++i) {
    ClientContext *ctx = g_connections[i];
    if (!ctx || ctx->route != route || ctx->retiring || ctx->failed)
      continue;
    if (chat && ctx->queued_bytes + (size_t)length > 128 * 1024) {
      ++ctx->dropped_chat;
      unlock_sync();
      return false;
    }
    /* Only adjacent, unsent JOIN snapshots for existing members can be
     * replaced. Never modify a frame the dispatcher may be sending. */
    SendFrame *older = ctx->tail;
    if (older && (!join_snapshot || !older->join_snapshot ||
                  (older == ctx->head && (ctx->writing || older->sent))))
      older = NULL;
    size_t new_bytes = ctx->queued_bytes - (older ? older->length : 0) + (size_t)length;
    SendFrame *frame = NULL;
    if (new_bytes <= SEND_QUEUE_BYTES)
      frame = malloc(sizeof(*frame) + (size_t)length);
    if (!frame) {
      if (new_bytes > SEND_QUEUE_BYTES) ++g_overloaded_routes;
      ctx->failed = true;
      signal_send();
      unlock_sync();
      return false;
    }
    frame->next = NULL;
    frame->previous = older ? older->previous : ctx->tail;
    frame->length = (size_t)length;
    frame->sent = 0;
    frame->queued_at = g_queue_metrics ? match_get_server_time_ns() : 0;
    frame->join_snapshot = join_snapshot;
    memcpy(frame->data, data, frame->length);
    if (frame->previous)
      frame->previous->next = frame;
    else
      ctx->head = frame;
    ctx->tail = frame;
    g_queue_bytes = g_queue_bytes - ctx->queued_bytes + new_bytes;
    ctx->queued_bytes = new_bytes;
    if (older) free(older);
    else {
      ++g_queue_frames;
      ++ctx->queued_frames;
    }
    if (ctx->queued_bytes > ctx->peak_bytes) ctx->peak_bytes = ctx->queued_bytes;
    if (ctx->queued_frames > ctx->peak_frames) ctx->peak_frames = ctx->queued_frames;
    if (g_queue_bytes > g_peak_bytes) g_peak_bytes = g_queue_bytes;
    if (g_queue_frames > g_peak_frames) g_peak_frames = g_queue_frames;
    signal_send();
    unlock_sync();
    return true;
  }
  unlock_sync();
  return false;
}

static bool enqueue_frame(int route, const char *data, size_t cap, int length) {
  return enqueue_with_limit(route, data, cap, length, false, false);
}

static void transport_event(const ClientContext *ctx, const char *origin, int error) {
  if (!g_transport_metrics) return;
  char address[INET_ADDRSTRLEN] = {0};
  inet_ntop(AF_INET, &ctx->client_addr.sin_addr, address, sizeof(address));
  lock_match();
  int phase = g_active_match.state;
  int64_t match_id = g_active_match.match_id;
  unlock_match();
  lock_sync();
  int active = g_active_clients;
  size_t frames = ctx->queued_frames, bytes = ctx->queued_bytes;
  unlock_sync();
  fprintf(stderr, "ARENA_TRANSPORT monotonic_ns=%" PRIu64 " route=%d peer=%s:%u"
          " origin=%s error=%d match=%" PRId64 " phase=%d active=%d frames=%zu bytes=%zu\n",
          match_get_server_time_ns(), ctx->route, address,
          (unsigned)ntohs(ctx->client_addr.sin_port), origin, error, match_id, phase,
          active, frames, bytes);
}

#ifdef _WIN32
static unsigned __stdcall dispatch_frames(void *unused)
#else
static void *dispatch_frames(void *unused)
#endif
{
  (void)unused;
  unsigned cursor = 0;
  lock_sync();
  for (;;) {
    ClientContext *ctx = NULL;
#ifndef _WIN32
    bool retry_pending = false;
    uint64_t now = 0;
#endif
    for (unsigned checked = 0; checked < MAX_CONCURRENT_CLIENTS; ++checked) {
      ctx = g_connections[cursor];
      cursor = (cursor + 1) % MAX_CONCURRENT_CLIENTS;
      if (ctx && !ctx->retiring && !ctx->stopped && (ctx->head || ctx->failed)) {
#ifndef _WIN32
        if (!ctx->failed && ctx->retry_after_ns) {
          if (!now) now = match_get_server_time_ns();
          if (ctx->retry_after_ns > now) {
            retry_pending = true;
            ctx = NULL;
            continue;
          }
        }
#endif
        break;
      }
      ctx = NULL;
    }
    if (!ctx) {
#ifndef _WIN32
      if (retry_pending) wait_send_retry();
      else
#endif
      wait_send();
      continue;
    }

    bool failed = ctx->failed;
    const char *failure_origin = failed ? "queue_rejected" : NULL;
    int error = 0;
    SendFrame *frame = failed ? NULL : ctx->head;
    uint64_t send_ns = 0;
    ctx->writing = true;
    unlock_sync();

    if (frame) {
      uint64_t sending = g_queue_metrics ? match_get_server_time_ns() : 0;
      if (g_queue_metrics && !frame->sent) {
        uint64_t waited = sending - frame->queued_at;
        if (waited > ctx->peak_wait_ns) ctx->peak_wait_ns = waited;
      }
#ifdef _WIN32
      NetStatus sent = net_send_all_timed(ctx->client_sock, frame->data, frame->length, SEND_TIMEOUT_MS);
      failed = sent != NET_STATUS_OK;
      if (failed) {
        error = sent == NET_STATUS_EOF ? 0 : WSAGetLastError();
        failure_origin = "dispatcher_send";
      } else frame->sent = frame->length;
#else
      /* Keep the head frame pinned until all bytes are sent. A full TCP
       * buffer yields to the other routes without releasing socket ownership. */
      ssize_t sent = send(ctx->client_sock, frame->data + frame->sent,
                          frame->length - frame->sent, MSG_DONTWAIT | MSG_NOSIGNAL);
      if (sent > 0) {
        frame->sent += (size_t)sent;
        ctx->retry_after_ns = ctx->stalled_since_ns = 0;
      } else if (sent < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) {
        uint64_t blocked_at = match_get_server_time_ns();
        ctx->retry_after_ns = blocked_at + SEND_RETRY_NS;
        if (!ctx->stalled_since_ns) ctx->stalled_since_ns = blocked_at;
        if (blocked_at - ctx->stalled_since_ns >= SEND_STALL_NS) {
          failed = true;
          error = ETIMEDOUT;
          failure_origin = "dispatcher_stalled";
        }
      } else {
        failed = true;
        error = sent < 0 ? errno : 0;
        failure_origin = "dispatcher_send";
      }
#endif
      if (g_queue_metrics) send_ns = match_get_server_time_ns() - sending;
    }
    if (failed) {
      transport_event(ctx, failure_origin, error);
#ifdef _WIN32
      shutdown(ctx->client_sock, SD_BOTH);
#else
      shutdown(ctx->client_sock, SHUT_RDWR);
#endif
    }

    lock_sync();
    if (send_ns > ctx->peak_send_ns) ctx->peak_send_ns = send_ns;
    if (failed) {
      ctx->failed = true;
      ctx->stopped = true;
      clear_frames(ctx);
    } else if (frame && frame->sent == frame->length) {
      ctx->head = frame->next;
      if (ctx->head) ctx->head->previous = NULL;
      else ctx->tail = NULL;
      ctx->queued_bytes -= frame->length;
      --ctx->queued_frames;
      g_queue_bytes -= frame->length;
      --g_queue_frames;
      free(frame);
    }
    ctx->writing = false;
    signal_send();
  }
#ifdef _WIN32
  return 0;
#else
  return NULL;
#endif
}

static void close_connection(ClientContext *ctx) {
  lock_sync();
  ctx->retiring = true;
  while (ctx->writing) wait_send();
  for (int i = 0; i < MAX_CONCURRENT_CLIENTS; ++i) {
    if (g_connections[i] == ctx) {
      g_connections[i] = NULL;
      break;
    }
  }
  clear_frames(ctx);
  g_active_clients--;
  size_t peak_frames = g_peak_frames, peak_bytes = g_peak_bytes, overloads = g_overloaded_routes;
  unlock_sync();
  if (g_queue_metrics)
    fprintf(stderr, "ARENA_QUEUE route=%d frames=%zu bytes=%zu chat_drops=%zu "
            "server_frames=%zu server_bytes=%zu overloads=%zu wait_ns=%" PRIu64 " send_ns=%" PRIu64 "\n",
            ctx->route, ctx->peak_frames, ctx->peak_bytes, ctx->dropped_chat,
            peak_frames, peak_bytes, overloads, ctx->peak_wait_ns, ctx->peak_send_ns);
  CLOSE_SOCKET(ctx->client_sock);
}

static int enqueue_group(const int *routes, int count, const char *data,
                         size_t cap, int length) {
  if (length <= 0 || (size_t)length >= cap || length > NET_MAX_MSG_LEN ||
      data[length - 1] != '\n') {
    fprintf(stderr, "Broadcast JSON frame rejected by serializer\n");
    return 0;
  }
  int queued = 0;
  for (int i = 0; i < count; ++i)
    if (routes[i] >= 0 && enqueue_frame(routes[i], data, cap, length)) queued++;
  return queued;
}

/* Caller holds the match lock for the roster mutation and event publication. */
static bool remove_route_player(int route) {
  for (int i = 0; i < g_postgame_count; ++i)
    if (g_postgame[i].socket_fd == route) g_postgame[i].socket_fd = -1;
  for (int i = 0; i < g_active_match.player_count; ++i) {
    if (g_active_match.players[i].socket_fd == route)
      {
        MatchState phase = g_active_match.state;
        if (phase == MATCH_STATE_SELECTING_MAIN || phase == MATCH_STATE_ANNOUNCING_MAIN ||
            phase == MATCH_STATE_STARTING_ROUND || phase == MATCH_STATE_ROUND_ACTIVE ||
            phase == MATCH_STATE_ROUND_EVALUATING || phase == MATCH_STATE_ROUND_ANNOUNCING ||
            phase == MATCH_STATE_ROUND_HANDOFF || phase == MATCH_STATE_ROUND_ERROR ||
            phase == MATCH_STATE_ANNOUNCING_SUCCESSOR || phase == MATCH_STATE_FINISHING) {
          g_active_match.players[i].socket_fd = -1;
          return false;
        }
        return match_remove_player(&g_active_match, g_active_match.players[i].user_id);
      }
  }
  return false;
}

static void enqueue_lobby_snapshot(int joining_route) {
  g_ready_roster_pending = false;
  char payload[NET_MAX_MSG_LEN + 1];
  int length = match_build_lobby_updated(&g_active_match, payload, sizeof(payload));
  for (int i = 0; i < g_active_match.player_count; ++i) {
    int route = g_active_match.players[i].socket_fd;
    if (route >= 0)
      enqueue_with_limit(route, payload, sizeof(payload), length, false,
                         joining_route >= 0 && route != joining_route);
  }
}

static void enqueue_lobby_update(void) {
  enqueue_lobby_snapshot(-1);
}

/* Called under the match lock. Neither registry nor DB code takes it while
 * holding its own lock. Known failed routes and expired sessions cannot start. */
static bool countdown_members_connected(void) {
  for (int i = 0; i < g_active_match.player_count; ++i) {
    const MatchPlayer *player = &g_active_match.players[i];
    bool connected = false;
    lock_sync();
    for (int j = 0; j < MAX_CONCURRENT_CLIENTS; ++j) {
      const ClientContext *client = g_connections[j];
      if (client && client->route == player->socket_fd) {
        connected = !client->retiring && !client->failed;
        break;
      }
    }
    unlock_sync();
    if (!connected) return false;

    int64_t uid = 0;
    char username[USERNAME_MAX_LEN + 1];
    lock_db();
    int result = db_session_validate(g_db, player->session_token, &uid,
                                     username, sizeof(username));
    unlock_db();
    if (result != DB_SUCCESS || uid != player->user_id) return false;
  }
  return true;
}

static int countdown_last_seconds;

static uint64_t lobby_now_ms(void) {
#ifdef _WIN32
  return GetTickCount64();
#else
  return match_get_server_time_ns() / 1000000;
#endif
}

/* Holds the match mutex; takes a roster snapshot by enqueuing with no socket I/O. */
static void enqueue_countdown(const char *type, int seconds) {
  char frame[256];
  int routes[MAX_MATCH_PLAYERS];
  int length = snprintf(frame, sizeof(frame),
      "{\"type\":\"%s\",\"match_id\":%" PRId64 ",\"countdown_id\":%" PRIu64
      ",\"remaining_seconds\":%d}\n",
      type, g_active_match.match_id, g_active_match.countdown_id, seconds);
  int count = g_active_match.player_count;
  for (int i = 0; i < count; ++i) routes[i] = g_active_match.players[i].socket_fd;
  enqueue_group(routes, count, frame, sizeof(frame), length);
}

/* Only literal top-level fields are accepted by the lobby contract. */
static const unsigned char *lobby_field(const char *message, const char *name,
                                        bool *duplicate) {
  const unsigned char *p = (const unsigned char *)message;
  json_space(&p);
  ++p;
  json_space(&p);
  size_t length = strlen(name);
  const unsigned char *found = NULL;
  *duplicate = false;
  while (*p != '}') {
    const unsigned char *key = p;
    if (!json_wire_string(&p)) return NULL;
    if ((size_t)(p - key) == length + 2 && memcmp(key + 1, name, length) == 0) {
      if (found) *duplicate = true;
      found = key;
    }
    json_space(&p);
    ++p; /* colon */
    if (!json_wire_value(&p, 0)) return NULL;
    json_space(&p);
    if (*p != ',') break;
    ++p;
    json_space(&p);
  }
  return found;
}

static bool lobby_ready_value(const char *message, bool *ready) {
  bool duplicate;
  const unsigned char *key = lobby_field(message, "ready", &duplicate);
  if (!key || duplicate) return false;
  const unsigned char *value = key + sizeof("\"ready\"") - 1;
  json_space(&value);
  ++value; /* colon */
  json_space(&value);
  if (*value != 't' && *value != 'f') return false;
  *ready = *value == 't';
  return true;
}

static void lobby_session(const char *message, const char *bound, char *token,
                          size_t cap) {
  bool duplicate;
  const unsigned char *key = lobby_field(message, "session_id", &duplicate);
  if (!key) snprintf(token, cap, "%s", bound);
  else if (duplicate || json_extract_string((const char *)key, "session_id",
                                            token, cap) != 0)
    token[0] = '\0';
}

static int lobby_reply(char *out, size_t cap, const char *type, const char *error) {
  if (error)
    return snprintf(out, cap, "{\"type\":\"%s\",\"status\":\"error\","
                    "\"error\":{\"code\":\"%s\"}}\n", type, error);
  return snprintf(out, cap, "{\"type\":\"%s\",\"status\":\"ok\"}\n", type);
}

static void broadcast_game_started(void) {
  char started_buf[1024];
  int sock_list[MAX_MATCH_PLAYERS];
  int count = 0;

  lock_match();
  int length = match_build_game_started(&g_active_match, started_buf, sizeof(started_buf));
  for (int i = 0; i < g_active_match.player_count; i++) {
    sock_list[count++] = g_active_match.players[i].socket_fd;
  }
  unlock_match();

  enqueue_group(sock_list, count, started_buf, sizeof(started_buf), length);
}

/* Selection events are enqueued with the match lock held; the dispatcher alone
 * performs socket I/O. */
static void enqueue_selection_notice(const char *type, const char *reason) {
  char frame[512];
  int routes[MAX_MATCH_PLAYERS];
  int length = snprintf(frame, sizeof(frame),
      "{\"type\":\"%s\",\"match_id\":%" PRId64 ",\"selection_attempt\":%" PRIu64
      ",\"question_id\":%" PRId64 ",\"reason\":\"%s\"}\n", type,
      g_active_match.match_id, g_active_match.selection_attempt,
      g_active_match.selection_question_id, reason);
  int count = match_get_active_player_sockets(&g_active_match, false, routes,
                                               MAX_MATCH_PLAYERS);
  enqueue_group(routes, count, frame, sizeof(frame), length);
}

static void record_match_fault(const char *reason) {
  lock_db();
  db_match_event(g_db, g_active_match.match_id, "MATCH_TECHNICAL_FAILURE", reason);
  unlock_db();
}

static void stop_selection(const char *reason) {
  g_active_match.state = MATCH_STATE_ROUND_ERROR;
  record_match_fault(reason);
  enqueue_selection_notice("SELECTION_STOPPED", reason);
  fprintf(stderr, "Selection stopped: %s\n", reason);
}

/* Timer owns phase transitions and advances the room only after commit. */
static void finish_match(const char *reason, int64_t winner) {
  char frame[NET_MAX_MSG_LEN + 1];
  MatchPlacement placements[MAX_MATCH_PLAYERS];
  lock_match();
  if (g_active_match.state == MATCH_STATE_FINISHING ||
      g_active_match.state == MATCH_STATE_ROUND_ERROR ||
      g_active_match.state == MATCH_STATE_LOBBY) {
    unlock_match();
    return;
  }
  g_active_match.state = MATCH_STATE_FINISHING;
  g_active_match.finish_reason = reason;
  g_active_match.winner_user_id = winner;
  MatchContext snapshot = g_active_match;
  unlock_match();

  match_final_placements(&snapshot, placements);
  int length = match_build_game_finished(&snapshot, frame, sizeof(frame));
  int saved = DB_ERR_GENERIC;
  if (length > 0) {
    lock_db();
    saved = db_finish_match(g_db, &snapshot, placements);
    unlock_db();
  }

  lock_match();
  int routes[MAX_MATCH_PLAYERS];
  int count = match_get_active_player_sockets(&g_active_match, false, routes, MAX_MATCH_PLAYERS);
  bool all_wrong = strcmp(reason, "ALL_WRONG") == 0;
  if (saved != DB_SUCCESS) {
    record_match_fault("MATCH_FINALIZATION_FAILED");
    const char error[] = "{\"type\":\"ERROR\",\"error\":{\"code\":\"MATCH_FINALIZATION_FAILED\"}}\n";
    enqueue_group(routes, count, error, sizeof(error), sizeof(error)-1);
  } else {
    enqueue_group(routes, count, frame, sizeof(frame), length);
  }
  if (all_wrong) {
    const char no_winner[] = "{\"type\":\"MATCH_ENDED_NO_WINNER\",\"reason\":\"ALL_WRONG\"}\n";
    const char failure[] = "{\"type\":\"ERROR\",\"error\":{\"code\":\"MATCH_FINALIZATION_FAILED\"}}\n";
    const char home[] = "{\"type\":\"RETURN_HOME\",\"reason\":\"ELIMINATED\"}\n";
    for (int i = 0; i < g_active_match.player_count; ++i) {
      const MatchPlayer *p = &g_active_match.players[i];
      if (p->socket_fd < 0 || p->eliminated_round != g_active_match.current_round) continue;
      if (saved == DB_SUCCESS) enqueue_frame(p->socket_fd, no_winner, sizeof(no_winner), sizeof(no_winner)-1);
      else enqueue_frame(p->socket_fd, failure, sizeof(failure), sizeof(failure)-1);
      enqueue_frame(p->socket_fd, home, sizeof(home), sizeof(home)-1);
    }
  }
  if (saved == DB_SUCCESS && g_active_match.match_id < INT64_MAX) {
    g_postgame_count = 0;
    g_postgame_match = g_active_match.match_id;
    for (int i = 0; i < g_active_match.player_count; ++i) {
      const MatchPlayer *p = &g_active_match.players[i];
      if (p->status == PLAYER_STATUS_ACTIVE && p->socket_fd >= 0)
        g_postgame[g_postgame_count++] = *p;
    }
    match_init(&g_active_match, g_active_match.match_id + 1);
  } else g_active_match.state = MATCH_STATE_ROUND_ERROR;
  unlock_match();
}

/* Only the timer thread requests new questions, once per closed attempt. */
static void broadcast_selection_question(void) {
  lock_match();
  int64_t after_id = g_active_match.selection_question_id;
  unlock_match();

  DbQuestion question;
  unsigned mask = 0;
  lock_db();
  DbSelectionQuestionResult result = db_question_next_selection(g_db, after_id, &question, &mask);
  unlock_db();

  lock_match();
  if (result == DB_SELECTION_EXHAUSTED) {
    enqueue_selection_notice("SELECTION_STOPPED", "QUESTION_BANK_EXHAUSTED");
    unlock_match();
    finish_match("QUESTION_BANK_EXHAUSTED", -1);
    return;
  }
  if (result != DB_SELECTION_FOUND) {
    stop_selection(result == DB_SELECTION_INVALID_DATA ? "INVALID_QUESTION_DATA" : "DATABASE_ERROR");
  } else {
    char frame[NET_MAX_MSG_LEN + 1];
    int routes[MAX_MATCH_PLAYERS];
    int count = match_get_active_player_sockets(&g_active_match, false, routes,
                                                MAX_MATCH_PLAYERS);
    if (!count || !match_setup_selection_question(&g_active_match, question.question_id,
                          question.correct_choice[0], mask, match_get_server_time_ns())) {
      stop_selection("SELECTION_UNAVAILABLE");
    } else {
      int length = match_build_selection_question(&g_active_match, question.content,
                                question.options_json, 15, frame, sizeof(frame));
      if (length > 0 && (size_t)length < sizeof(frame)) {
        memcpy(g_question_event, frame, (size_t)length + 1);
        g_event_match = (uint64_t)g_active_match.match_id;
      }
      if (!enqueue_group(routes, count, frame, sizeof(frame), length))
        stop_selection("SELECTION_UNAVAILABLE");
    }
  }
  unlock_match();
}

static void enqueue_role_assigned(void);
static int round_recipient_routes(int *routes) {
  int count = 0;
  for (int i = 0; i < g_active_match.player_count; ++i) {
    const MatchPlayer *p = &g_active_match.players[i];
    if (p->socket_fd >= 0 && (p->status == PLAYER_STATUS_ACTIVE ||
        (p->status == PLAYER_STATUS_ELIMINATED && p->eliminated_round == g_active_match.current_round)))
      routes[count++] = p->socket_fd;
  }
  return count;
}

static void enqueue_round_announcement_end(uint64_t previous_generation) {
  char frame[512];
  int routes[MAX_MATCH_PLAYERS];
  int length = snprintf(frame, sizeof(frame),
      "{\"type\":\"ROUND_ANNOUNCEMENT_ENDED\",\"match_id\":%" PRId64
      ",\"round_id\":%d}\n", g_active_match.match_id, g_active_match.current_round);
  enqueue_group(routes, round_recipient_routes(routes), frame, sizeof(frame), length);
  for (int i = 0; i < g_active_match.player_count; ++i) {
    const MatchPlayer *p = &g_active_match.players[i];
    if (p->socket_fd < 0) continue;
    if (p->status == PLAYER_STATUS_ELIMINATED && p->eliminated_round == g_active_match.current_round &&
        !(g_active_match.pending_end && g_active_match.pending_winner_id < 0 &&
          g_active_match.finish_reason && strcmp(g_active_match.finish_reason, "ALL_WRONG") == 0)) {
      const char home[] = "{\"type\":\"RETURN_HOME\",\"reason\":\"ELIMINATED\"}\n";
      enqueue_frame(p->socket_fd, home, sizeof(home), sizeof(home) - 1);
    }
  }
  if (previous_generation == g_active_match.main_generation) return;
  for (int i = 0; i < g_active_match.player_count; ++i) {
    const MatchPlayer *p = &g_active_match.players[i];
    if (p->user_id != g_active_match.main_user_id) continue;
    char name[USERNAME_MAX_LEN * 6 + 1];
    if (!json_escape(p->username, name, sizeof(name))) return;
    length = snprintf(frame, sizeof(frame),
        "{\"type\":\"MAIN_CHANGED\",\"match_id\":%" PRId64 ",\"round_id\":%d,"
        "\"main_user_id\":%" PRId64 ",\"username\":\"%s\",\"player_number\":%d,"
        "\"score\":%" PRId32 ",\"skip_remaining\":1,\"main_generation\":%" PRIu64
        ",\"announcement_seconds\":%d}\n", g_active_match.match_id, g_active_match.current_round,
        p->user_id, name, p->player_number, p->score_units, g_active_match.main_generation,
        g_active_match.pending_end ? 0 : 5);
    int count = match_get_active_player_sockets(&g_active_match, false, routes, MAX_MATCH_PLAYERS);
    enqueue_group(routes, count, frame, sizeof(frame), length);
    return;
  }
}

static void broadcast_round_started(void);
static void broadcast_round_result_and_scores(const RoundEvaluationResult *eval);

#ifdef _WIN32
static unsigned __stdcall timer_watcher_thread(void *arg)
#else
static void *timer_watcher_thread(void *arg)
#endif
{
  (void)arg;
  while (1) {
#ifdef _WIN32
    Sleep(100); /* Chờ 500ms không busy-wait */
#else
    struct timespec req = {0, 100000000L}; /* 500ms */
    nanosleep(&req, NULL);
#endif

    bool should_begin_match = false;
    bool should_retry_selection = false;
    bool should_begin_round = false;
    bool should_close_round = false;
    const char *terminal_reason = NULL;
    int64_t terminal_winner = -1;

    lock_match();
    if (g_ready_roster_pending) enqueue_lobby_update();
    if (g_active_match.state == MATCH_STATE_COUNTDOWN) {
      uint64_t now_ms = lobby_now_ms();
      if (now_ms >= g_active_match.countdown_deadline_ms) {
        if (!countdown_members_connected()) g_active_match.countdown_invalidated = true;
        should_begin_match = match_finish_countdown(&g_active_match,
                                   g_active_match.countdown_id, now_ms) == START_GAME_OK;
        enqueue_lobby_update();
      } else {
        int seconds = (int)((g_active_match.countdown_deadline_ms - now_ms + 999) / 1000);
        if (seconds != countdown_last_seconds) {
          countdown_last_seconds = seconds;
          enqueue_countdown("COUNTDOWN_TICK", seconds);
        }
      }
    } else if (g_active_match.state == MATCH_STATE_SELECTING_MAIN && !g_pending_answers) {
      int64_t selected = match_evaluate_selection(&g_active_match,
                          g_active_match.selection_attempt, match_get_server_time_ns());
      if (selected == 0) {
        enqueue_selection_notice("SELECTION_RETRY", "NO_CORRECT_ANSWER");
        should_retry_selection = true;
      } else if (selected > 0) {
        enqueue_role_assigned();
      }
    } else if (match_finish_announcement(&g_active_match, g_active_match.selection_attempt,
                                         match_get_server_time_ns())) {
      should_begin_round = true;
    } else if (g_active_match.state == MATCH_STATE_ROUND_HANDOFF) {
      terminal_reason = match_terminal_reason(&g_active_match);
      terminal_winner = g_active_match.pending_winner_id;
      if (!terminal_reason) {
        g_active_match.state = MATCH_STATE_STARTING_ROUND;
        should_begin_round = true;
      }
    } else if (g_active_match.state == MATCH_STATE_ROUND_ACTIVE && !g_pending_answers) {
      should_close_round = match_try_close_round(&g_active_match,
                            g_active_match.current_round, match_get_server_time_ns());
    } else {
      uint64_t generation = g_active_match.main_generation;
      uint64_t now_ns = match_get_server_time_ns();
      if (match_finish_round_announcement(&g_active_match, g_active_match.current_round, now_ns))
        enqueue_round_announcement_end(generation);
      else if (match_finish_successor_announcement(&g_active_match, generation, now_ns)) {
        char frame[256];
        int routes[MAX_MATCH_PLAYERS];
        int length = snprintf(frame, sizeof(frame),
            "{\"type\":\"MAIN_ANNOUNCEMENT_ENDED\",\"match_id\":%" PRId64
            ",\"round_id\":%d,\"main_generation\":%" PRIu64 "}\n",
            g_active_match.match_id, g_active_match.current_round, generation);
        int count = match_get_active_player_sockets(&g_active_match, false, routes, MAX_MATCH_PLAYERS);
        enqueue_group(routes, count, frame, sizeof(frame), length);
      }
    }
    unlock_match();

    if (should_begin_match) {
      lock_match();
      lock_db();
      int saved = db_start_match(g_db, &g_active_match);
      unlock_db();
      if (saved != DB_SUCCESS) stop_selection("MATCH_START_FAILED");
      unlock_match();
      if (saved == DB_SUCCESS) {
        broadcast_game_started();
        broadcast_selection_question();
      }
    }
    if (should_retry_selection) broadcast_selection_question();
    if (should_begin_round) broadcast_round_started();
    if (terminal_reason) finish_match(terminal_reason, terminal_winner);

    if (should_close_round) {
      RoundEvaluationResult eval;
      memset(&eval, 0, sizeof(eval));
      char history[NET_MAX_MSG_LEN + 1];
      DbRoundHistoryTx tx;
      memset(&tx, 0, sizeof(tx));

      lock_match();
      int eval_rc = match_evaluate_round_pure(&g_active_match, &eval);
      if (eval_rc == 0) {
        /* Chuẩn bị dữ liệu transaction ghi DB lịch sử */
        tx.match_id = g_active_match.match_id;
        tx.round_id = eval.round_id;
        tx.question_id = g_active_match.round_question_id;
        tx.main_user_id = eval.old_main_id;
        tx.round_type = "MAIN";
        tx.status = "EVALUATED";
        tx.event_type = "ROUND_EVALUATED_V13";
        int history_length = match_build_round_result(&eval, history, sizeof(history));
        if (history_length <= 0 || (size_t)history_length >= sizeof(history))
          eval_rc = -1;
        tx.event_description = history;

        /* Chép danh sách answers */
        for (int a = 0; a < g_active_match.round_answer_count &&
                        a < DB_MAX_ROUND_ANSWERS;
             a++) {
          tx.answers[a].user_id = g_active_match.round_answers[a].user_id;
          snprintf(tx.answers[a].choice, sizeof(tx.answers[a].choice), "%s",
                   g_active_match.round_answers[a].choice);
          tx.answers[a].is_correct =
              g_active_match.round_answers[a].is_correct ? 1 : 0;
          tx.answer_count++;
        }

        /* Chép danh sách score transfers từ deltas */
        for (int d = 0; d < eval.delta_count && d < DB_MAX_SCORE_TRANSFERS;
             d++) {
          if (eval.player_deltas[d].score_delta_units != 0) {
            tx.transfers[tx.transfer_count].from_user_id =
                (eval.player_deltas[d].score_delta_units < 0)
                    ? eval.player_deltas[d].user_id
                    : 0;
            tx.transfers[tx.transfer_count].to_user_id =
                (eval.player_deltas[d].score_delta_units > 0)
                    ? eval.player_deltas[d].user_id
                    : 0;
            tx.transfers[tx.transfer_count].amount_units =
                abs(eval.player_deltas[d].score_delta_units);
            snprintf(tx.transfers[tx.transfer_count].reason,
                     sizeof(tx.transfers[tx.transfer_count].reason), "%s",
                     (eval.outcome == ROUND_OUTCOME_MAIN_CORRECT)
                         ? "V13_MAIN_CORRECT_POINTS"
                         : eval.outcome == ROUND_OUTCOME_MAIN_SKIPPED
                           ? "V13_MAIN_SKIP_POINTS" : "V13_MAIN_WRONG_POINTS");
            tx.transfer_count++;
          }
        }
      }
      unlock_match();

      int saved = DB_ERR_GENERIC;
      if (eval_rc == 0) {
        lock_db();
        saved = db_round_record_history_tx(g_db, &tx);
        unlock_db();
      }
      lock_match();
      if (saved == DB_SUCCESS) {
        match_apply_evaluation(&g_active_match, &eval);
        g_active_match.round_evaluated = true;
        g_active_match.result_deadline = match_get_server_time_ns() + ROUND_RESULT_NS;
        snprintf(g_result_event, sizeof(g_result_event), "%s", history);
        broadcast_round_result_and_scores(&eval);
      } else {
        g_active_match.round_skipped = false;
        g_active_match.state = MATCH_STATE_ROUND_ERROR;
        record_match_fault("ROUND_FINALIZATION_FAILED");
      }
      unlock_match();
      if (saved != DB_SUCCESS) {
        int routes[MAX_MATCH_PLAYERS];
        lock_match();
        int count = match_get_active_player_sockets(&g_active_match, false, routes, MAX_MATCH_PLAYERS);
        unlock_match();
        const char error[] = "{\"type\":\"ERROR\",\"error\":{\"code\":\"ROUND_FINALIZATION_FAILED\"}}\n";
        enqueue_group(routes, count, error, sizeof(error), sizeof(error) - 1);
      }
    }
  }

#ifdef _WIN32
  return 0;
#else
  return NULL;
#endif
}

static void enqueue_role_assigned(void) {
  char frame[NET_MAX_MSG_LEN + 1];
  int routes[MAX_MATCH_PLAYERS];
  int count = match_get_active_player_sockets(&g_active_match, false, routes,
                                              MAX_MATCH_PLAYERS);
  int length = match_build_role_assigned(&g_active_match, frame, sizeof(frame));
  lock_db();
  int saved = length > 0 && (size_t)length < sizeof(frame) ?
      db_match_event(g_db, g_active_match.match_id, "MAIN_SELECTED_V13", frame) : DB_ERR_GENERIC;
  unlock_db();
  if (saved != DB_SUCCESS) {
    stop_selection("MAIN_SELECTION_SAVE_FAILED");
    return;
  }

  if (!enqueue_group(routes, count, frame, sizeof(frame), length))
    stop_selection("SELECTION_UNAVAILABLE");
}

static void broadcast_round_started(void) {
  DbQuestion q;
  memset(&q, 0, sizeof(q));

  lock_match();
  int64_t last_selection = g_active_match.round_question_id ?
      g_active_match.round_question_id : g_active_match.selection_question_id;
  unlock_match();
  lock_db();
  unsigned option_mask = 0;
  DbSelectionQuestionResult rc = db_question_next_selection(g_db, last_selection, &q, &option_mask);
  unlock_db();
  if (rc == DB_SELECTION_EXHAUSTED) {
    finish_match("QUESTION_BANK_EXHAUSTED", -1);
    return;
  }
  if (rc != DB_SELECTION_FOUND) {
    lock_match();
    stop_selection(rc == DB_SELECTION_INVALID_DATA ? "INVALID_QUESTION_DATA" : "DATABASE_ERROR");
    unlock_match();
    return;
  }

  char round_buf[NET_MAX_MSG_LEN + 1];
  int sock_list[MAX_MATCH_PLAYERS];
  int count = 0;

  lock_match();
  bool main_valid = false;
  for (int i = 0; i < g_active_match.player_count; ++i) {
    const MatchPlayer *p = &g_active_match.players[i];
    if (p->user_id == g_active_match.main_user_id && p->status == PLAYER_STATUS_ACTIVE) main_valid = true;
  }
  if (!main_valid || g_active_match.current_round == INT_MAX) {
    stop_selection("ROUND_UNAVAILABLE");
    unlock_match();
    return;
  }
  g_active_match.current_round++;
  match_setup_round_question(&g_active_match, q.question_id, q.correct_choice);
  g_active_match.round_option_mask = option_mask;
  int round_id = g_active_match.current_round;
  int length = match_build_round_started(&g_active_match, round_id, q.content,
                            q.options_json, TIMEOUT_SUB_SECONDS, round_buf,
                            sizeof(round_buf));
  count = match_get_active_player_sockets(&g_active_match, false, sock_list,
                                          MAX_MATCH_PLAYERS);
  if (length > 0 && (size_t)length < sizeof(round_buf)) {
    memcpy(g_question_event, round_buf, (size_t)length + 1);
    g_event_match = (uint64_t)g_active_match.match_id;
  }
  int sent = enqueue_group(sock_list, count, round_buf, sizeof(round_buf), length);
  unlock_match();
  printf("[Game] Đã phát ROUND_STARTED lượt %d tới %d/%d client còn trong trận "
         "(QID: %ld)\n",
         round_id, sent, count, (long)q.question_id);
}

static void broadcast_round_result_and_scores(const RoundEvaluationResult *eval) {
  if (!eval)
    return;

  char res_buf[NET_MAX_MSG_LEN + 1];
  char score_buf[NET_MAX_MSG_LEN + 1];
  int sock_list[MAX_MATCH_PLAYERS];
  int count = 0;

  int res_len = match_build_round_result(eval, res_buf, sizeof(res_buf));
  int score_len = match_build_score_updated(&g_active_match, score_buf, sizeof(score_buf));
  /* Gửi ROUND_RESULT và SCORE_UPDATED cho cả người chơi vừa bị ELIMINATED trong lượt */
  count = round_recipient_routes(sock_list);

  int sent_res = enqueue_group(sock_list, count, res_buf, sizeof(res_buf), res_len);
  int sent_score = enqueue_group(sock_list, count, score_buf, sizeof(score_buf), score_len);
  for (int i = 0; i < g_active_match.player_count; ++i) {
    const MatchPlayer *p = &g_active_match.players[i];
    if (p->status != PLAYER_STATUS_ELIMINATED || p->eliminated_round != eval->round_id ||
        p->socket_fd < 0) continue;
    char frame[256];
    int length = snprintf(frame, sizeof(frame),
        "{\"type\":\"PLAYER_ELIMINATED\",\"round_id\":%d,\"bring_home\":0}\n",
        eval->round_id);
    enqueue_frame(p->socket_fd, frame, sizeof(frame), length);
  }
  printf("[Game] Đã phát ROUND_RESULT (tới %d/%d) và SCORE_UPDATED (tới %d/%d) "
         "cho lượt %d\n",
         sent_res, count, sent_score, count, eval->round_id);
}

/**
 * Xử lý thông điệp từ client:
 * - REGISTER
 * - LOGIN
 * - LOGOUT
 * - JOIN_LOBBY
 * - Các thông điệp game (yêu cầu session hợp lệ)
 */
static bool selection_id(const char *frame, const char *name, uint64_t *id) {
  bool duplicate;
  const unsigned char *key = lobby_field(frame, name, &duplicate);
  if (!key || duplicate) return false;
  const unsigned char *value = key + strlen(name) + 2;
  json_space(&value);
  ++value;
  json_space(&value);
  if (!json_digit(*value)) return false;
  char *end;
  errno = 0;
  unsigned long long number = strtoull((const char *)value, &end, 10);
  if (errno == ERANGE || !number) return false;
  const unsigned char *tail = (const unsigned char *)end;
  json_space(&tail);
  if (*tail != ',' && *tail != '}') return false;
  *id = number;
  return true;
}

static const char *sync_phase(MatchState state) {
  switch (state) {
    case MATCH_STATE_LOBBY: return "WAITING";
    case MATCH_STATE_COUNTDOWN: return "COUNTDOWN";
    case MATCH_STATE_SELECTING_MAIN: return "SELECTING_MAIN";
    case MATCH_STATE_ANNOUNCING_MAIN: return "ANNOUNCING_MAIN";
    case MATCH_STATE_ROUND_ACTIVE: return "ROUND_ACTIVE";
    case MATCH_STATE_ROUND_EVALUATING: return "ROUND_EVALUATING";
    case MATCH_STATE_ROUND_ANNOUNCING: return "ROUND_ANNOUNCING";
    case MATCH_STATE_ANNOUNCING_SUCCESSOR: return "ANNOUNCING_SUCCESSOR";
    default: return "TRANSITION";
  }
}

static uint64_t participant_deadline(const MatchContext *m, const MatchPlayer *p) {
  switch (m->state) {
    case MATCH_STATE_SELECTING_MAIN: return m->selection_deadline_ns;
    case MATCH_STATE_ROUND_ACTIVE: return p->role == ROLE_MAIN ? m->main_deadline : m->sub_deadline;
    case MATCH_STATE_ANNOUNCING_MAIN:
    case MATCH_STATE_ANNOUNCING_SUCCESSOR: return m->announcement_deadline_ns;
    case MATCH_STATE_ROUND_ANNOUNCING: return m->result_deadline;
    case MATCH_STATE_COUNTDOWN: return m->countdown_deadline_ms * UINT64_C(1000000);
    default: return 0;
  }
}

static int build_match_snapshot(const MatchContext *m, const MatchPlayer *p, uint64_t now,
                                char *out, size_t cap) {
  uint64_t deadline = participant_deadline(m, p);
  uint64_t remaining = deadline > now ? (deadline - now + 999999) / 1000000 : 0;
  bool selecting = m->state == MATCH_STATE_SELECTING_MAIN;
  bool gameplay = m->state == MATCH_STATE_ROUND_ACTIVE;
  bool selection_records = selecting || m->state == MATCH_STATE_ANNOUNCING_MAIN;
  bool skipped = !selection_records && m->round_skipped && p->role == ROLE_MAIN;
  const SelectionAnswerRecord *records = selection_records ? m->selection_answers : m->round_answers;
  int record_count = selection_records ? m->selection_answer_count : m->round_answer_count;
  bool answered = skipped;
  for (int i = 0; i < record_count; ++i)
    if (records[i].user_id == p->user_id && records[i].answered) answered = true;
  const char *question = (selecting || gameplay) && deadline > now &&
                         g_event_match == (uint64_t)m->match_id ? g_question_event : "null";
  if (!*question) question = "null";
  const char *result = m->state == MATCH_STATE_ROUND_ANNOUNCING ? g_result_event : "null";
  if (!*result) result = "null";
  int used = snprintf(out, cap,
      "{\"type\":\"MATCH_STATE\",\"match_id\":%" PRId64 ",\"phase\":\"%s\","
      "\"round_id\":%d,\"phase_id\":%d,\"main_generation\":%" PRIu64 ",\"main_user_id\":%" PRId64
      ",\"selection_attempt\":%" PRIu64 ",\"total_rounds\":%d,\"cycle_round\":%d,"
      "\"you\":{\"user_id\":%" PRId64 ",\"player_number\":%d,\"role\":%d,\"score\":%" PRId32
      ",\"skip_remaining\":%d,\"confirmed\":%s,\"skipped\":%s},\"remaining_ms\":%" PRIu64
      ",\"server_now_ms\":%" PRIu64 ",\"deadline_ms\":%" PRIu64 ",\"question\":%.*s,\"result\":%.*s,\"players\":[",
      m->match_id, sync_phase(m->state), m->current_round, m->current_round, m->main_generation,
      m->main_user_id, m->selection_attempt, m->rounds_completed,
      m->cycle_completed + (gameplay ? 1 : 0), p->user_id, p->player_number, p->role,
      p->score_units, skipped ? 0 : p->skip_count, answered ? "true" : "false",
      skipped ? "true" : "false", remaining, now / 1000000, deadline / 1000000,
      (int)strcspn(question,"\n"), question,
      (int)strcspn(result,"\n"), result);
  if (used < 0 || (size_t)used >= cap) return -1;
  int count = 0;
  for (int i = 0; i < m->player_count; ++i) {
    const MatchPlayer *member = &m->players[i];
    if (member->status != PLAYER_STATUS_ACTIVE && member->status != PLAYER_STATUS_LOBBY) continue;
    char name[USERNAME_MAX_LEN * 6 + 1];
    if (!json_escape(member->username, name, sizeof(name))) return -1;
    int n = snprintf(out+used, cap-(size_t)used,
        "%s{\"user_id\":%" PRId64 ",\"username\":\"%s\",\"player_number\":%d,\"role\":%d,"
        "\"score\":%" PRId32 ",\"online\":%s}",
        count++ ? "," : "", member->user_id, name, member->player_number, member->role,
        member->score_units, (member == p || member->socket_fd >= 0) ? "true" : "false");
    if (n < 0 || (size_t)n >= cap-(size_t)used) return -1;
    used += n;
  }
  int n = snprintf(out+used, cap-(size_t)used, "]}\n");
  return n < 0 || (size_t)n >= cap-(size_t)used ? -1 : used+n;
}

static void retire_previous_route(int route) {
  if (route < 0) return;
  lock_sync();
  for (int i = 0; i < MAX_CONCURRENT_CLIENTS; ++i)
    if (g_connections[i] && g_connections[i]->route == route) {
      g_connections[i]->failed = true;
      signal_send();
      break;
    }
  unlock_sync();
}

static const char *sync_participant(AuthMsgType type, int route, int64_t uid, const char *token,
                                    const char *raw, char *snapshot, size_t cap, int *size) {
  MatchContext *m = &g_active_match;
  uint64_t match_id;
  if (!selection_id(raw, "match_id", &match_id)) return "INVALID_INPUT";
  if (match_id != (uint64_t)m->match_id) return "MATCH_NOT_ACTIVE";
  MatchPlayer *p = NULL;
  for (int i = 0; i < m->player_count; ++i)
    if (m->players[i].user_id == uid) p = &m->players[i];
  if (!p) return "NOT_IN_MATCH";
  if (p->status == PLAYER_STATUS_ELIMINATED) return "ELIMINATED";
  if (m->state == MATCH_STATE_FINISHING || m->state == MATCH_STATE_ROUND_ERROR)
    return "MATCH_NOT_ACTIVE";
  uint64_t now = match_get_server_time_ns();
  if (type == MSG_TYPE_RECONNECT && (p->socket_fd != route || strcmp(p->session_token, token) != 0)) {
    if (m->state == MATCH_STATE_LOBBY || m->state == MATCH_STATE_COUNTDOWN)
      return "LOBBY_POLICY_PENDING";
    uint64_t deadline = participant_deadline(m, p);
    if (((m->state == MATCH_STATE_SELECTING_MAIN || m->state == MATCH_STATE_ROUND_ACTIVE)
         && deadline && now >= deadline) || m->state == MATCH_STATE_ROUND_EVALUATING)
      return "DEADLINE_PASSED";
  } else if (!match_lobby_member(m, uid, route, token)) return "UNAUTHORIZED";
  *size = build_match_snapshot(m, p, now, snapshot, cap);
  if (*size < 0 || !enqueue_frame(route, snapshot, cap, *size)) return "SNAPSHOT_UNAVAILABLE";
  if (p->socket_fd != route) retire_previous_route(p->socket_fd);
  p->socket_fd = route;
  snprintf(p->session_token, sizeof(p->session_token), "%s", token);
  return NULL;
}

#define CHAT_LIMIT 512
#define CHAT_INTERVAL_NS UINT64_C(750000000)
static bool chat_message(const char *raw, const unsigned char **value, int *size) {
  bool duplicate;
  const unsigned char *key = lobby_field(raw, "message", &duplicate);
  if (!key || duplicate) return false;
  const unsigned char *start = key + sizeof("\"message\"") - 1;
  json_space(&start);
  ++start;
  json_space(&start);
  const unsigned char *end = start;
  if (!json_wire_string(&end) || end-start <= 2 || end-start > CHAT_LIMIT+2) return false;
  bool visible = false;
  for (const unsigned char *p = start+1; p < end-1; ++p) {
    if (*p != ' ') visible = true;
    if (*p != '\\') continue;
    ++p;
    if (*p == 'u') {
      char hex[5] = {0};
      memcpy(hex, p+1, 4);
      unsigned long code = strtoul(hex, NULL, 16);
      if (code < 0x20 || (code >= 0x7f && code < 0xa0)) return false;
      p += 4;
      if (code >= 0xd800 && code <= 0xdbff) {
        if (end-p < 8 || p[1] != '\\' || p[2] != 'u') return false;
        memcpy(hex, p+3, 4);
        unsigned long low = strtoul(hex, NULL, 16);
        if (low < 0xdc00 || low > 0xdfff) return false;
        p += 6;
      } else if (code >= 0xdc00 && code <= 0xdfff) return false;
    } else if (!strchr("\"\\/", *p)) return false;
  }
  *value = start;
  *size = (int)(end-start);
  return visible;
}

static const char *send_chat(int route, int64_t uid, const char *token, const char *raw, AnswerReceipt receipt) {
  MatchContext *m = &g_active_match;
  MatchPlayer *players = m->players, *sender = NULL;
  int count = m->player_count;
  int64_t match_id = m->match_id;
  bool postgame = false;
  for (int i = 0; i < count; ++i)
    if (players[i].user_id == uid && players[i].socket_fd == route &&
        strcmp(players[i].session_token, token) == 0) sender = &players[i];
  if (!sender && m->state == MATCH_STATE_LOBBY) {
    players = g_postgame;
    count = g_postgame_count;
    match_id = g_postgame_match;
    postgame = true;
    for (int i = 0; i < count; ++i)
      if (players[i].user_id == uid && players[i].socket_fd == route &&
          strcmp(players[i].session_token, token) == 0) sender = &players[i];
  }
  if (!sender || sender->status == PLAYER_STATUS_ELIMINATED) return "NOT_IN_ROOM";
  if (!receipt.chat_open || m->match_id != receipt.chat_match_id || m->state != receipt.chat_phase)
    return "CHAT_LOCKED";
  const unsigned char *message;
  int size;
  if (!chat_message(raw, &message, &size)) return "INVALID_MESSAGE";
  uint64_t now = match_get_server_time_ns();
  if (sender->chat_last_ns && now - sender->chat_last_ns < CHAT_INTERVAL_NS) return "RATE_LIMITED";
  char name[USERNAME_MAX_LEN * 6 + 1];
  if (!json_escape(sender->username, name, sizeof(name))) return "INVALID_MESSAGE";
  char frame[1024];
  int len = snprintf(frame, sizeof(frame),
      "{\"type\":\"CHAT_EVENT\",\"match_id\":%" PRId64 ",\"scope\":\"%s\","
      "\"user_id\":%" PRId64 ",\"username\":\"%s\",\"message\":%.*s}\n",
      match_id, postgame ? "POSTGAME" : m->state == MATCH_STATE_LOBBY ? "LOBBY" : "ROUND_RESULT",
      uid, name, size, (const char *)message);
  if (len < 0 || (size_t)len >= sizeof(frame)) return "INVALID_MESSAGE";
  sender->chat_last_ns = now;
  for (int i = 0; i < count; ++i)
    if (players[i].socket_fd >= 0 &&
        (players[i].status == PLAYER_STATUS_ACTIVE || players[i].status == PLAYER_STATUS_LOBBY))
      enqueue_with_limit(players[i].socket_fd, frame, sizeof(frame), len, true, false);
  return NULL;
}

static bool page_number(const char *raw, const char *field, int fallback, int maximum, int *out) {
  bool duplicate;
  const unsigned char *p = lobby_field(raw, field, &duplicate);
  if (!p) { *out = fallback; return true; }
  if (duplicate) return false;
  p += strlen(field) + 2;
  json_space(&p);
  ++p;
  json_space(&p);
  if (!json_digit(*p)) return false;
  int value = 0;
  do {
    int digit = *p++ - '0';
    if (value > maximum/10 || (value == maximum/10 && digit > maximum%10))
      return false;
    value = value*10 + digit;
  } while (json_digit(*p));
  json_space(&p);
  if (*p != ',' && *p != '}') return false;
  *out = value;
  return true;
}

static void history_request(AuthMsgType type, int route, int64_t bound_uid,
                            const char *bound_token, const char *raw) {
  const char *response = type == MSG_TYPE_GET_MATCH_HISTORY ? "MATCH_HISTORY_RESULT" :
      type == MSG_TYPE_GET_LEADERBOARD ? "LEADERBOARD_RESULT" : "MATCH_DETAIL_RESULT";
  char token[64] = {0};
  lobby_session(raw, bound_token, token, sizeof(token));
  char page[NET_MAX_MSG_LEN + 1], frame[NET_MAX_MSG_LEN + 1];
  const char *error = "UNAUTHORIZED";
  int result = DB_ERR_GENERIC;
  int limit, offset;
  uint64_t match_id = 0;
  DbReadKind kind = type == MSG_TYPE_GET_MATCH_HISTORY ? DB_HISTORY : DB_LEADERBOARD;
  uint64_t waiting_at = g_request_metrics ? match_get_server_time_ns() : 0;
  lock_db();
  uint64_t locked_at = g_request_metrics ? match_get_server_time_ns() : 0;
  int64_t uid = 0;
  bool authorized = bound_uid > 0 && token[0] && strcmp(token,bound_token) == 0 &&
      db_session_validate(g_db,token,&uid,NULL,0) == DB_SUCCESS && uid == bound_uid;
  if (authorized) {
    error = NULL;
    if (!page_number(raw,"limit",20,DB_PAGE_LIMIT,&limit) || limit == 0 ||
        !page_number(raw,"offset",0,DB_PAGE_OFFSET_MAX,&offset)) error = "INVALID_PAGE";
    if (!error && type == MSG_TYPE_GET_MATCH_DETAIL) {
      bool duplicate;
      const unsigned char *section_key = lobby_field(raw,"section",&duplicate);
      char section[20] = "SUMMARY";
      if (!selection_id(raw,"match_id",&match_id) || match_id > INT64_MAX || duplicate ||
          (section_key && json_extract_string((const char *)section_key,"section",section,sizeof(section)) != 0))
        error = "INVALID_INPUT";
      else if (strcmp(section,"SUMMARY")==0) kind = DB_DETAIL_SUMMARY;
      else if (strcmp(section,"MY_RESULT")==0) kind = DB_DETAIL_MY_RESULT;
      else if (strcmp(section,"PLAYERS")==0) kind = DB_DETAIL_PLAYERS;
      else if (strcmp(section,"ROUNDS")==0) kind = DB_DETAIL_ROUNDS;
      else error = "INVALID_INPUT";
    }
    if (!error) {
      result = db_read_page(g_db,kind,uid,(int64_t)match_id,limit,offset,page,sizeof(page));
      if (result == DB_ERR_NOTFOUND) error = "MATCH_NOT_AVAILABLE";
      else if (result != DB_SUCCESS) error = "QUERY_FAILED";
    }
  }
  unlock_db();
  uint64_t done_at = g_request_metrics ? match_get_server_time_ns() : 0;
  int length = error ? lobby_reply(frame,sizeof(frame),response,error) :
      snprintf(frame,sizeof(frame),"{\"type\":\"%s\",\"status\":\"ok\",\"payload\":%s}\n",response,page);
  if (length < 0 || (size_t)length >= sizeof(frame) || length > NET_MAX_MSG_LEN)
    length = lobby_reply(frame,sizeof(frame),response,"PAGE_TOO_LARGE");
  enqueue_frame(route,frame,sizeof(frame),length);
  if (g_request_metrics)
    fprintf(stderr, "ARENA_REQUEST type=%s route=%d db_wait_ns=%" PRIu64
            " db_ns=%" PRIu64 " frame_ns=%" PRIu64 "\n", response, route,
            locked_at - waiting_at, done_at - locked_at, match_get_server_time_ns() - done_at);
}

static void process_client_message(int route, const char *raw_msg,
                                   int64_t *thread_user_id,
                                   char *thread_session_id,
                                   const char *client_ip,
                                   uint16_t client_port, AnswerReceipt receipt) {
  char reply_buf[1024];
  reply_buf[0] = '\0';
  int reply_status = -1;

  AuthMsgType type = receipt.kind;

  if (type == MSG_TYPE_REGISTER) {
    char username[64] = {0};
    char password[128] = {0};

    json_extract_string(raw_msg, "username", username, sizeof(username));
    json_extract_string(raw_msg, "password", password, sizeof(password));

    size_t ulen = strlen(username);
    size_t plen = strlen(password);

    if (ulen < 3 || ulen > 32 || plen < 6) {
      reply_status = build_register_result(
          false, 0, username, "INVALID_INPUT",
          "Username phai từ 3-32 ký tự, mật khẩu tối thiểu 6 ký tự", reply_buf,
          sizeof(reply_buf));
    } else {
      char hashed_pw[256];
      if (auth_hash_password(password, hashed_pw, sizeof(hashed_pw)) != 0) {
        reply_status = build_register_result(false, 0, username, "INTERNAL_ERROR",
                              "Lỗi băm mật khẩu máy chủ", reply_buf,
                              sizeof(reply_buf));
      } else {
        int64_t new_uid = 0;
        lock_db();
        int rc = db_user_create(g_db, username, hashed_pw, &new_uid);
        unlock_db();

        if (rc == DB_SUCCESS) {
          printf("[Auth %s:%u] Đăng ký thành công user '%s' (ID: %ld)\n",
                 client_ip, client_port, username, (long)new_uid);
          reply_status = build_register_result(true, new_uid, username, NULL, NULL, reply_buf,
                                sizeof(reply_buf));
        } else if (rc == DB_ERR_EXISTS) {
          reply_status = build_register_result(false, 0, username, "USER_EXISTS",
                                "Tên đăng nhập đã tồn tại", reply_buf,
                                sizeof(reply_buf));
        } else {
          reply_status = build_register_result(false, 0, username, "INTERNAL_ERROR",
                                "Lỗi cơ sở dữ liệu", reply_buf,
                                sizeof(reply_buf));
        }
      }
    }
  } else if (type == MSG_TYPE_LOGIN) {
    char username[64] = {0};
    char password[128] = {0};

    json_extract_string(raw_msg, "username", username, sizeof(username));
    json_extract_string(raw_msg, "password", password, sizeof(password));

    if (strlen(username) == 0 || strlen(password) == 0) {
      reply_status = build_login_result(false, NULL, 0, username, "INVALID_INPUT",
                         "Vui lòng cung cấp username và password", reply_buf,
                         sizeof(reply_buf));
    } else {
      int64_t uid = 0;
      char stored_hash[256] = {0};

      lock_db();
      int rc = db_user_get_by_username(g_db, username, &uid, stored_hash,
                                       sizeof(stored_hash));
      unlock_db();

      if (rc == DB_SUCCESS && auth_verify_password(password, stored_hash)) {
        char sess_token[64];
        int s_rc = DB_ERR_GENERIC;
        if (auth_generate_session_token(sess_token, sizeof(sess_token)) == 0) {
          lock_db();
          s_rc = db_session_create(g_db, sess_token, uid, SESSION_EXPIRY_SECONDS);
          unlock_db();
        }

        if (s_rc == DB_SUCCESS) {
          if (*thread_user_id > 0 && *thread_user_id != uid) {
            lock_match();
            if (remove_route_player(route)) enqueue_lobby_update();
            unlock_match();
          }
          *thread_user_id = uid;
          snprintf(thread_session_id, 64, "%s", sess_token);

          printf("[Auth %s:%u] Login succeeded (user ID: %ld)\n",
                 client_ip, client_port, (long)uid);
          reply_status = build_login_result(true, sess_token, uid, username, NULL, NULL,
                             reply_buf, sizeof(reply_buf));
        } else {
          reply_status = build_login_result(false, NULL, 0, username, "INTERNAL_ERROR",
                             "Không thể tạo phiên đăng nhập", reply_buf,
                             sizeof(reply_buf));
        }
      } else {
        reply_status = build_login_result(false, NULL, 0, username, "AUTH_FAILED",
                           "Tên đăng nhập hoặc mật khẩu không chính xác",
                           reply_buf, sizeof(reply_buf));
      }
    }
  } else if (type == MSG_TYPE_LOGOUT) {
    char token[64] = {0};
    lobby_session(raw_msg, thread_session_id, token, sizeof(token));
    int64_t logout_uid = 0;
    lock_db();
    bool valid = *thread_user_id > 0 && token[0] && strcmp(token,thread_session_id) == 0 &&
        db_session_validate(g_db,token,&logout_uid,NULL,0) == DB_SUCCESS &&
        logout_uid == *thread_user_id && db_session_invalidate(g_db, token) == DB_SUCCESS;
    unlock_db();
    if (!valid) {
      int length = lobby_reply(reply_buf, sizeof(reply_buf), "LOGOUT_RESULT", "UNAUTHORIZED");
      enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
      return;
    }

    if (strcmp(thread_session_id, token) == 0) {
      lock_match();
      if (remove_route_player(route)) enqueue_lobby_update();
      unlock_match();
      *thread_user_id = 0;
      thread_session_id[0] = '\0';
    }

    printf("[Auth %s:%u] Logout succeeded\n", client_ip, client_port);
    reply_status = snprintf(reply_buf, sizeof(reply_buf),
             "{\"type\":\"LOGOUT_RESULT\",\"status\":\"ok\",\"payload\":{"
             "\"message\":\"Đăng xuất thành công\"}}\n");
  } else if (type == MSG_TYPE_GET_MATCH_HISTORY || type == MSG_TYPE_GET_MATCH_DETAIL ||
             type == MSG_TYPE_GET_LEADERBOARD) {
    history_request(type, route, *thread_user_id, thread_session_id, raw_msg);
    return;
  } else if (type == MSG_TYPE_RECONNECT || type == MSG_TYPE_GET_MATCH_STATE ||
             type == MSG_TYPE_CHAT_SEND) {
    char token[64] = {0};
    lobby_session(raw_msg, thread_session_id, token, sizeof(token));
    int64_t uid = 0;
    const char *error = "UNAUTHORIZED";
    const char *response = type == MSG_TYPE_CHAT_SEND ? "CHAT_RESULT" :
        type == MSG_TYPE_RECONNECT ? "RECONNECT_RESULT" : "GET_MATCH_STATE_RESULT";
    lock_match();
    lock_db();
    bool valid = *thread_user_id > 0 && token[0] && strcmp(token, thread_session_id) == 0 &&
        db_session_validate(g_db, token, &uid, NULL, 0) == DB_SUCCESS && uid == *thread_user_id;
    if (valid) {
      if (type == MSG_TYPE_CHAT_SEND) error = send_chat(route, uid, token, raw_msg, receipt);
      else {
        int size;
        char snapshot[NET_MAX_MSG_LEN + 1];
        error = sync_participant(type, route, uid, token, raw_msg, snapshot, sizeof(snapshot), &size);
      }
    }
    unlock_db();
    int length = lobby_reply(reply_buf, sizeof(reply_buf), response, error);
    enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
    unlock_match();
    return;
  } else if (type == MSG_TYPE_JOIN_LOBBY) {
    char token[64] = {0};
    lobby_session(raw_msg, thread_session_id, token, sizeof(token));

    int64_t val_uid = 0;
    char val_user[64] = {0};
    lock_db();
    int s_val = (*thread_user_id > 0 && token[0] && strcmp(token,thread_session_id) == 0)
                    ? db_session_validate(g_db, token, &val_uid, val_user,
                                          sizeof(val_user))
                    : DB_ERR_NOTFOUND;
    unlock_db();

    if (s_val != DB_SUCCESS || val_uid != *thread_user_id) {
      reply_status = match_build_join_result(JOIN_LOBBY_ERR_UNAUTHORIZED, 0, 0, reply_buf,
                              sizeof(reply_buf));
    } else {
      lock_match();
      JoinLobbyResult res = match_join_lobby(&g_active_match, val_uid, val_user,
                                             token, route);
      int p_count = g_active_match.player_count;
      int64_t m_id = g_active_match.match_id;
      int length = match_build_join_result(res, m_id, p_count, reply_buf, sizeof(reply_buf));
      enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
      if (res == JOIN_LOBBY_OK) {
        for (int i = 0; i < g_postgame_count; ++i)
          if (g_postgame[i].user_id == val_uid) g_postgame[i].socket_fd = -1;
        *thread_user_id = val_uid;
        snprintf(thread_session_id, 64, "%s", token);
        enqueue_lobby_snapshot(route);
      }
      unlock_match();
      return;
    }
  } else if (type == MSG_TYPE_START_GAME || type == MSG_TYPE_SET_READY ||
             type == MSG_TYPE_LEAVE_LOBBY || type == MSG_TYPE_GET_LOBBY) {
    char token[64] = {0};
    lobby_session(raw_msg, thread_session_id, token, sizeof(token));
    int64_t uid = 0;
    char user[64];
    bool profile = g_request_metrics && type == MSG_TYPE_SET_READY;
    uint64_t waiting_at = profile ? match_get_server_time_ns() : 0;
    lock_db();
    uint64_t db_at = profile ? match_get_server_time_ns() : 0;
    bool authorized = token[0] &&
        db_session_validate(g_db, token, &uid, user, sizeof(user)) == DB_SUCCESS;
    unlock_db();

    uint64_t match_wait_at = profile ? match_get_server_time_ns() : 0;
    lock_match();
    uint64_t match_at = profile ? match_get_server_time_ns() : 0;
    const MatchPlayer *member = authorized ?
        match_lobby_member(&g_active_match, uid, route, token) : NULL;
    if (type == MSG_TYPE_START_GAME) {
      StartGameResult res = !authorized ? START_GAME_ERR_UNAUTHORIZED :
                           !member ? START_GAME_ERR_NOT_IN_LOBBY :
                           match_begin_countdown(&g_active_match, uid, lobby_now_ms());
      if (res == START_GAME_OK && !countdown_members_connected()) {
        g_active_match.state = MATCH_STATE_LOBBY;
        g_active_match.countdown_deadline_ms = 0;
        res = START_GAME_ERR_INVALID_STATE;
      }
      int length = match_build_start_game_result(res, reply_buf, sizeof(reply_buf));
      enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
      if (res == START_GAME_OK) {
        g_postgame_count = 0;
        countdown_last_seconds = (int)(LOBBY_COUNTDOWN_MS / 1000);
        enqueue_lobby_update();
        enqueue_countdown("COUNTDOWN_STARTED", countdown_last_seconds);
      }
    } else {
      bool changed = false;
      const char *error = !authorized ? "UNAUTHORIZED" : !member ? "NOT_IN_LOBBY" : NULL;
      const char *response = type == MSG_TYPE_SET_READY ? "SET_READY_RESULT" :
                             type == MSG_TYPE_LEAVE_LOBBY ? "LEAVE_LOBBY_RESULT" :
                             "GET_LOBBY_RESULT";
      if (!error && type == MSG_TYPE_GET_LOBBY && member->status != PLAYER_STATUS_LOBBY)
        error = "INVALID_STATE";
      if (!error && type != MSG_TYPE_GET_LOBBY) {
        LobbyChangeResult result = LOBBY_CHANGE_OK;
        bool ready = false;
        if (type == MSG_TYPE_SET_READY) {
          if (!lobby_ready_value(raw_msg, &ready)) error = "INVALID_INPUT";
          else result = match_set_ready(&g_active_match, uid, ready, &changed);
        } else {
          result = match_leave_lobby(&g_active_match, uid);
          changed = result == LOBBY_CHANGE_OK;
        }
        if (result == LOBBY_CHANGE_INVALID_STATE) error = "INVALID_STATE";
        if (result == LOBBY_CHANGE_HOST_PENDING) error = "HOST_POLICY_PENDING";
      }
      int length = lobby_reply(reply_buf, sizeof(reply_buf), response, error);
      enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
      if (!error && changed) {
        if (type == MSG_TYPE_SET_READY) g_ready_roster_pending = true;
        else enqueue_lobby_update();
      }
      if (!error && type == MSG_TYPE_GET_LOBBY) {
        char roster[NET_MAX_MSG_LEN + 1];
        int size = match_build_lobby_updated(&g_active_match, roster, sizeof(roster));
        enqueue_frame(route, roster, sizeof(roster), size);
      }
    }
    unlock_match();
    if (profile)
      fprintf(stderr, "ARENA_REQUEST type=SET_READY_RESULT route=%d db_wait_ns=%" PRIu64
              " db_ns=%" PRIu64 " match_wait_ns=%" PRIu64 " match_ns=%" PRIu64 "\n", route,
              db_at - waiting_at, match_wait_at - db_at, match_at - match_wait_at,
              match_get_server_time_ns() - match_at);
    return;
  } else if (type == MSG_TYPE_SELECTION_ANSWER) {
    char token[64] = {0};
    lobby_session(raw_msg, thread_session_id, token, sizeof(token));
    int64_t uid = 0;
    char username[USERNAME_MAX_LEN + 1];
    lock_db();
    bool valid = token[0] && db_session_validate(g_db, token, &uid, username,
                                                 sizeof(username)) == DB_SUCCESS;
    unlock_db();

    uint64_t match_id, attempt, question_id;
    bool identities = selection_id(raw_msg, "match_id", &match_id) &&
        selection_id(raw_msg, "selection_attempt", &attempt) &&
        selection_id(raw_msg, "question_id", &question_id);
    char choice[8] = {0};
    bool duplicated_choice;
    const unsigned char *choice_key = lobby_field(raw_msg, "choice", &duplicated_choice);
    if (!choice_key || duplicated_choice ||
        json_extract_string((const char *)choice_key, "choice", choice, sizeof(choice)) != 0)
      choice[0] = '\0';

    lock_match();
    SelectionAnswerResult result = SELECTION_ANS_ERR_NOT_IN_MATCH;
    if (valid && match_lobby_member(&g_active_match, uid, route, token)) {
      result = identities ? match_submit_selection_answer(&g_active_match, uid, match_id,
                    attempt, question_id, choice, receipt.received_ns, receipt.sequence)
                    : SELECTION_ANS_ERR_WRONG_QUESTION;
    }
    if (result == SELECTION_ANS_OK) {
      int length = snprintf(reply_buf, sizeof(reply_buf),
          "{\"type\":\"SELECTION_ANSWER_RESULT\",\"status\":\"ok\",\"payload\":{"
          "\"match_id\":%" PRIu64 ",\"selection_attempt\":%" PRIu64
          ",\"question_id\":%" PRIu64 ",\"reception_sequence\":%" PRIu64 "}}\n",
          match_id, attempt, question_id, receipt.sequence);
      enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
      unlock_match();
      return;
    }
    reply_status = match_build_selection_answer_result(result, reply_buf, sizeof(reply_buf));
    enqueue_frame(route, reply_buf, sizeof(reply_buf), reply_status);
    unlock_match();
    return;
  } else if (type == MSG_TYPE_ANSWER_SUBMIT || type == MSG_TYPE_SKIP_REQUEST) {
    char token[64] = {0}, name[USERNAME_MAX_LEN + 1], choice[8] = {0};
    int64_t uid = 0;
    lobby_session(raw_msg, thread_session_id, token, sizeof(token));
    lock_db();
    bool valid = token[0] && db_session_validate(g_db, token, &uid, name, sizeof(name)) == DB_SUCCESS;
    unlock_db();
    uint64_t match_id = 0, round_id = 0, phase_id = 0, question_id = 0;
    bool ids = selection_id(raw_msg, "match_id", &match_id) &&
               selection_id(raw_msg, "round_id", &round_id) &&
               selection_id(raw_msg, "phase_id", &phase_id) &&
               selection_id(raw_msg, "question_id", &question_id);
    bool duplicate;
    const unsigned char *field = lobby_field(raw_msg, "choice", &duplicate);
    if (field && !duplicate)
      json_extract_string((const char *)field, "choice", choice, sizeof(choice));

    lock_match();
    AnswerSubmitResult result = ANSWER_ACK_ERR_UNAUTHORIZED;
    if (valid && match_lobby_member(&g_active_match, uid, route, token)) {
      result = ANSWER_ACK_ERR_INVALID_ROUND;
      if (ids && match_id <= INT64_MAX && round_id <= INT_MAX &&
          phase_id == round_id && question_id == (uint64_t)g_active_match.round_question_id)
        result = type == MSG_TYPE_SKIP_REQUEST ?
                 match_submit_skip(&g_active_match, uid, (int64_t)match_id, (int)round_id,
                                   receipt.received_ns) :
                 match_submit_round_answer_validated(&g_active_match, uid, (int64_t)match_id,
                    (int)round_id, choice, receipt.received_ns, receipt.sequence);
    }
    int length = match_build_answer_ack(result, g_active_match.current_round, reply_buf, sizeof(reply_buf));
    if (type == MSG_TYPE_ANSWER_SUBMIT && result == ANSWER_ACK_OK)
      length = snprintf(reply_buf, sizeof(reply_buf),
          "{\"type\":\"ANSWER_ACK\",\"status\":\"ok\",\"payload\":{\"round_id\":%d,"
          "\"accepted\":true,\"reception_sequence\":%" PRIu64 "}}\n",
          g_active_match.current_round, receipt.sequence);
    if (type == MSG_TYPE_SKIP_REQUEST)
      length = match_build_skip_result(result, g_active_match.current_round, reply_buf, sizeof(reply_buf));
    enqueue_frame(route, reply_buf, sizeof(reply_buf), length);
    unlock_match();
    return;
  } else {
    /* Bản tin không xác định hoặc JSON lỗi không hợp lệ */
    reply_status = snprintf(reply_buf, sizeof(reply_buf),
             "{\"type\":\"ERROR\",\"status\":\"error\",\"payload\":{\"code\":"
             "\"INVALID_JSON\",\"message\":\"Thông điệp JSON không hợp lệ hoặc "
             "không hỗ trợ\"}}\n");
  }

  if (reply_status < 0 || (size_t)reply_status >= sizeof(reply_buf) ||
      !json_wire_object(reply_buf)) {
    static const char error[] = "{\"type\":\"ERROR\",\"status\":\"error\","
                                "\"payload\":{\"code\":\"INTERNAL_ERROR\"}}\n";
    enqueue_frame(route, error, sizeof(error), sizeof(error) - 1);
    return;
  }
  enqueue_frame(route, reply_buf, sizeof(reply_buf), (int)strlen(reply_buf));
}

/* Linearize reception when a complete LF-delimited frame is extracted, before
 * authentication. The timer cannot publish a verdict while any in-window
 * submission is still being validated. Never hold this lock around recv. */
static NetStatus receive_with_receipt(socket_t socket, NetRecvBuffer *rb, char *out,
                                       AnswerReceipt *receipt) {
  for (;;) {
    lock_match();
    NetStatus status = net_extract_message(rb, out, NET_MAX_MSG_LEN + 1);
    uint64_t received_ns = status == NET_STATUS_OK ? match_get_server_time_ns() : 0;
    AuthMsgType kind = status == NET_STATUS_OK ? parse_message_type(out) : MSG_TYPE_UNKNOWN;
    receipt->kind = kind;
    if (kind == MSG_TYPE_CHAT_SEND) {
      receipt->chat_open = g_active_match.state == MATCH_STATE_LOBBY ||
                           g_active_match.state == MATCH_STATE_ROUND_ANNOUNCING;
      receipt->chat_match_id = g_active_match.match_id;
      receipt->chat_phase = g_active_match.state;
    }
    if (kind == MSG_TYPE_SELECTION_ANSWER || kind == MSG_TYPE_ANSWER_SUBMIT ||
        kind == MSG_TYPE_SKIP_REQUEST) {
      receipt->received_ns = received_ns;
      receipt->sequence = ++g_reception_sequence;
      receipt->pending = (kind == MSG_TYPE_SELECTION_ANSWER &&
                         g_active_match.state == MATCH_STATE_SELECTING_MAIN &&
                         g_active_match.selection_deadline_ns &&
                         receipt->received_ns < g_active_match.selection_deadline_ns) ||
                         ((kind == MSG_TYPE_ANSWER_SUBMIT || kind == MSG_TYPE_SKIP_REQUEST) &&
                          g_active_match.state == MATCH_STATE_ROUND_ACTIVE &&
                          received_ns < g_active_match.main_deadline);
      if (receipt->pending) ++g_pending_answers;
    }
    unlock_match();
    if (status != NET_STATUS_MORE) return status;
    status = net_read_to_buffer(socket, rb);
    if (status < 0) return status;
  }
}

#ifdef _WIN32
static unsigned __stdcall handle_client_thread(void *arg)
#else
static void *handle_client_thread(void *arg)
#endif
{
  ClientContext *ctx = (ClientContext *)arg;
  socket_t client_sock = ctx->client_sock;
  struct sockaddr_in client_addr = ctx->client_addr;

  char client_ip[INET_ADDRSTRLEN];
  inet_ntop(AF_INET, &(client_addr.sin_addr), client_ip, INET_ADDRSTRLEN);
  uint16_t client_port = ntohs(client_addr.sin_port);

  int64_t thread_user_id = 0;
  char thread_session_id[64] = {0};

  NetRecvBuffer *rb = (NetRecvBuffer *)malloc(sizeof(NetRecvBuffer));
  char *msg_buf = (char *)malloc(NET_MAX_MSG_LEN + 1);

  if (!rb || !msg_buf) {
    fprintf(stderr, "[Thread %s:%u] Cấp phát bộ nhớ thất bại!\n", client_ip,
            (unsigned)client_port);
    free(rb);
    free(msg_buf);
    close_connection(ctx);
    free(ctx);
#ifdef _WIN32
    return 0;
#else
    return NULL;
#endif
  }

  net_recv_buffer_init(rb);

  while (1) {
    AnswerReceipt receipt = {0};
    NetStatus status = receive_with_receipt(client_sock, rb, msg_buf, &receipt);

    if (status == NET_STATUS_OK) {
      process_client_message(ctx->route, msg_buf, &thread_user_id,
                             thread_session_id, client_ip, client_port, receipt);
      if (receipt.pending) {
        lock_match();
        --g_pending_answers;
        unlock_match();
      }
    } else if (status == NET_STATUS_EOF) {
      transport_event(ctx, "worker_recv_eof", 0);
      printf("[Thread %s:%u] Client đã chủ động ngắt kết nối.\n", client_ip,
             (unsigned)client_port);
      break;
    } else {
#ifdef _WIN32
      int network_error = status == NET_STATUS_ERR_SOCKET ? WSAGetLastError() : 0;
#else
      int network_error = status == NET_STATUS_ERR_SOCKET ? errno : 0;
#endif
      transport_event(ctx, "worker_recv_error", network_error);
      fprintf(stderr, "[Thread %s:%u] Lỗi I/O socket (status=%d).\n", client_ip,
              (unsigned)client_port, status);
      break;
    }
  }

  /* Khi client disconnect, tự động xóa khỏi lobby (nếu đang ở lobby) và vô hiệu
   * hóa session trong DB */
  if (thread_user_id > 0) {
    lock_match();
    bool removed = remove_route_player(ctx->route);
    if (removed) enqueue_lobby_update();
    unlock_match();

    lock_db();
    db_session_invalidate(g_db, thread_session_id);
    unlock_db();
    printf(
        "[Thread %s:%u] Đã vô hiệu hóa phiên của user ID %ld khi ngắt kết nối\n",
        client_ip, (unsigned)client_port, (long)thread_user_id);
  }

  free(rb);
  free(msg_buf);
  close_connection(ctx);

  free(ctx);

#ifdef _WIN32
  return 0;
#else
  return NULL;
#endif
}

static void resolve_default_db_path(char *out, size_t out_cap) {
  if (!out || out_cap == 0) return;
  const char *env_db = getenv("ARENA_DB_PATH");
  if (env_db && env_db[0] != '\0') {
    snprintf(out, out_cap, "%s", env_db);
    return;
  }
#ifdef _WIN32
  wchar_t wexe[MAX_PATH];
  DWORD wlen = GetModuleFileNameW(NULL, wexe, MAX_PATH);
  if (wlen > 0 && wlen < MAX_PATH) {
    char utf8_exe[MAX_PATH * 4];
    int ulen = WideCharToMultiByte(CP_UTF8, 0, wexe, (int)wlen, utf8_exe,
                                   (int)sizeof(utf8_exe) - 1, NULL, NULL);
    if (ulen > 0) {
      utf8_exe[ulen] = '\0';
      char *slash = strrchr(utf8_exe, '\\');
      if (!slash) slash = strrchr(utf8_exe, '/');
      if (slash) {
        *slash = '\0';
        /* Nếu binary nằm trong thư mục bin/, lùi lên thư mục gốc dự án */
        char *parent = strrchr(utf8_exe, '\\');
        if (!parent) parent = strrchr(utf8_exe, '/');
        if (parent && strcmp(parent + 1, "bin") == 0) {
          *parent = '\0';
        }
        if ((size_t)snprintf(out, out_cap, "%s\\%s", utf8_exe, DEFAULT_DB_PATH) < out_cap) {
          return;
        }
      }
    }
  }
#else
  char exe_path[4096];
  ssize_t len = readlink("/proc/self/exe", exe_path, sizeof(exe_path) - 1);
  if (len > 0) {
    exe_path[len] = '\0';
    char *slash = strrchr(exe_path, '/');
    if (slash) {
      *slash = '\0';
      char *parent = strrchr(exe_path, '/');
      if (parent && strcmp(parent + 1, "bin") == 0) {
        *parent = '\0';
      }
      if ((size_t)snprintf(out, out_cap, "%s/%s", exe_path, DEFAULT_DB_PATH) < out_cap) {
        return;
      }
    }
  }
#endif
  snprintf(out, out_cap, "%s", DEFAULT_DB_PATH);
}

int main(int argc, char *argv[]) {
  const char *bind_ip = DEFAULT_HOST;
  int port = DEFAULT_PORT;
  char default_db_buf[4096];
  resolve_default_db_path(default_db_buf, sizeof(default_db_buf));
  const char *db_path = default_db_buf;

  if (argc >= 2) {
    port = atoi(argv[1]);
    if (port <= 0 || port > 65535) {
      fprintf(stderr, "Cổng không hợp lệ: %s (chỉ cho phép 1-65535)\n",
              argv[1]);
      return EXIT_FAILURE;
    }
  }
  if (argc >= 3) {
    db_path = argv[2];
  }
  if (argc >= 4) {
    bind_ip = argv[3];
  }
  g_queue_metrics = getenv("ARENA_QA_METRICS") != NULL;
  g_request_metrics = getenv("ARENA_QA_REQUEST_METRICS") != NULL;
  g_transport_metrics = getenv("ARENA_QA_TRANSPORT") != NULL;

  init_network();

  /* Khởi tạo cơ sở dữ liệu SQLite */
  if (db_init(db_path, &g_db) != DB_SUCCESS) {
    fprintf(stderr, "Khởi tạo cơ sở dữ liệu %s thất bại!\n", db_path);
    cleanup_network();
    return EXIT_FAILURE;
  }
  printf("Cơ sở dữ liệu SQLite khởi tạo thành công tại: %s\n", db_path);

  /* Khởi tạo phòng chờ trận mặc định (match_id = 1) */
  sqlite3_stmt *latest = NULL;
  int64_t match_id = -1;
  if (sqlite3_prepare_v2(g_db, "SELECT COALESCE(MAX(match_id),0) FROM matches",
                         -1, &latest, NULL) == SQLITE_OK && sqlite3_step(latest) == SQLITE_ROW)
    match_id = sqlite3_column_int64(latest, 0);
  sqlite3_finalize(latest);
  if (match_id < 0 || match_id == INT64_MAX) {
    db_close(g_db);
    cleanup_network();
    return EXIT_FAILURE;
  }
  match_init(&g_active_match, match_id + 1);
  printf("Đã khởi tạo phòng chờ cho trận đấu (Match ID: 1)\n");

  /* Khởi chạy luồng timer watcher không busy-wait để tự động chốt lượt khi hết
   * hạn */
#ifdef _WIN32
  uintptr_t timer_handle =
      _beginthreadex(NULL, 0, timer_watcher_thread, NULL, 0, NULL);
  if (timer_handle != 0) {
    CloseHandle((HANDLE)timer_handle);
  }
#else
  pthread_t timer_tid;
  if (pthread_create(&timer_tid, NULL, timer_watcher_thread, NULL) == 0) {
    pthread_detach(timer_tid);
  }
#endif

  socket_t server_sock = socket(AF_INET, SOCK_STREAM, 0);
  if (IS_INVALID_SOCKET(server_sock)) {
    perror("Lỗi tạo socket");
    db_close(g_db);
    cleanup_network();
    return EXIT_FAILURE;
  }

  int optval = 1;
#ifdef _WIN32
  setsockopt(server_sock, SOL_SOCKET, SO_REUSEADDR, (const char *)&optval,
             sizeof(optval));
#else
  setsockopt(server_sock, SOL_SOCKET, SO_REUSEADDR, &optval, sizeof(optval));
#endif

  struct sockaddr_in server_addr;
  memset(&server_addr, 0, sizeof(server_addr));
  server_addr.sin_family = AF_INET;
  server_addr.sin_port = htons((uint16_t)port);
  if (inet_pton(AF_INET, bind_ip, &server_addr.sin_addr) <= 0) {
    fprintf(stderr, "Địa chỉ IP bind không hợp lệ: %s\n", bind_ip);
    CLOSE_SOCKET(server_sock);
    db_close(g_db);
    cleanup_network();
    return EXIT_FAILURE;
  }

  if (bind(server_sock, (struct sockaddr *)&server_addr, sizeof(server_addr)) <
      0) {
    perror("Lỗi bind socket");
    CLOSE_SOCKET(server_sock);
    db_close(g_db);
    cleanup_network();
    return EXIT_FAILURE;
  }

  if (listen(server_sock, BACKLOG_QUEUE) < 0) {
    perror("Lỗi listen");
    CLOSE_SOCKET(server_sock);
    db_close(g_db);
    cleanup_network();
    return EXIT_FAILURE;
  }

#ifdef _WIN32
  uintptr_t writer = _beginthreadex(NULL, 0, dispatch_frames, NULL, 0, NULL);
  if (!writer) {
#else
  pthread_t writer;
  if (pthread_create(&writer, NULL, dispatch_frames, NULL) != 0) {
#endif
    fprintf(stderr, "Cannot start socket dispatcher\n");
    CLOSE_SOCKET(server_sock);
    return EXIT_FAILURE;
  }
#ifdef _WIN32
  CloseHandle((HANDLE)writer);
#else
  pthread_detach(writer);
#endif

  printf("Server đang lắng nghe trên %s:%d ...\n", bind_ip, port);
  printf("Mô hình đồng thời: Multi-threading (tối đa %d clients đồng thời)\n",
         MAX_CONCURRENT_CLIENTS);
  printf("Đang chờ kết nối từ client (nhấn Ctrl+C để dừng)...\n");

  while (1) {
    struct sockaddr_in client_addr;
    socklen_t client_len = sizeof(client_addr);
    socket_t client_sock =
        accept(server_sock, (struct sockaddr *)&client_addr, &client_len);
    if (IS_INVALID_SOCKET(client_sock)) {
#ifdef _WIN32
      int err = WSAGetLastError();
      if (err == WSAEINTR)
        continue;
#else
      if (errno == EINTR)
        continue;
#endif
      perror("Lỗi accept kết nối");
      continue;
    }

    int no_delay = 1;
    setsockopt(client_sock, IPPROTO_TCP, TCP_NODELAY, (const char *)&no_delay, sizeof(no_delay));
    lock_sync();
    if (g_active_clients >= MAX_CONCURRENT_CLIENTS) {
      unlock_sync();
      fprintf(
          stderr,
          "Cảnh báo: Đã đạt giới hạn tối đa %d clients! Từ chối kết nối mới.\n",
          MAX_CONCURRENT_CLIENTS);
      CLOSE_SOCKET(client_sock);
      continue;
    }
    int keepalive = 1;
    setsockopt(client_sock, SOL_SOCKET, SO_KEEPALIVE, (const char *)&keepalive, sizeof(keepalive));
#ifdef __linux__
    int idle = 20, interval = 5, probes = 3;
    setsockopt(client_sock, IPPROTO_TCP, TCP_KEEPIDLE, &idle, sizeof(idle));
    setsockopt(client_sock, IPPROTO_TCP, TCP_KEEPINTVL, &interval, sizeof(interval));
    setsockopt(client_sock, IPPROTO_TCP, TCP_KEEPCNT, &probes, sizeof(probes));
#endif
    ClientContext *ctx = calloc(1, sizeof(*ctx));
    if (!ctx || g_next_route == INT_MAX) {
      unlock_sync();
      CLOSE_SOCKET(client_sock);
      free(ctx);
      continue;
    }
    ctx->client_sock = client_sock;
    ctx->client_addr = client_addr;
    ctx->route = ++g_next_route;
    for (int i = 0; i < MAX_CONCURRENT_CLIENTS; ++i) {
      if (!g_connections[i]) {
        g_connections[i] = ctx;
        break;
      }
    }
    int total = ++g_active_clients;
    unlock_sync();

#ifdef _WIN32
    uintptr_t handle =
        _beginthreadex(NULL, 0, handle_client_thread, ctx, 0, NULL);
    if (handle == 0) {
      fprintf(stderr, "Lỗi tạo luồng Windows cho client mới!\n");
      close_connection(ctx);
      free(ctx);
      continue;
    }
    CloseHandle((HANDLE)handle);
#else
    pthread_t tid;
    int err = pthread_create(&tid, NULL, handle_client_thread, ctx);
    if (err != 0) {
      fprintf(stderr, "Lỗi pthread_create: %s\n", strerror(err));
      close_connection(ctx);
      free(ctx);
      continue;
    }
    pthread_detach(tid);
#endif

    printf("[Server] Đã chấp nhận kết nối mới. Đang phục vụ: %d clients.\n",
           total);
  }

  CLOSE_SOCKET(server_sock);
  db_close(g_db);
  cleanup_network();
  return EXIT_SUCCESS;
}
