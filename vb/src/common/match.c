#include "json_wire.h"
#ifndef _POSIX_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#endif

#include "match.h"
#include "net_framing.h"
#include <ctype.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#else
#include <sys/time.h>
#include <time.h>
#endif

uint64_t match_get_server_time_ns(void) {
#ifdef _WIN32
  LARGE_INTEGER freq, counter;
  if (!QueryPerformanceFrequency(&freq) || freq.QuadPart <= 0 ||
      !QueryPerformanceCounter(&counter))
    return (uint64_t)GetTickCount64() * 1000000ULL;
  uint64_t ticks = (uint64_t)counter.QuadPart;
  uint64_t rate = (uint64_t)freq.QuadPart;
  return (ticks / rate) * 1000000000ULL + (ticks % rate) * 1000000000ULL / rate;
#else
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
#endif
}

void match_init(MatchContext *ctx, int64_t match_id) {
  if (!ctx)
    return;
  memset(ctx, 0, sizeof(MatchContext));
  ctx->match_id = match_id;
  ctx->state = MATCH_STATE_LOBBY;
  ctx->player_count = 0;
  ctx->current_round = 0;
  ctx->main_user_id = -1;
  ctx->winner_user_id = -1;
  ctx->number_rng = (uint32_t)(match_get_server_time_ns() ^ (uint64_t)match_id);
  if (!ctx->number_rng) ctx->number_rng = 1;
}

static int draw_player_number(MatchContext *ctx) {
  bool taken[MAX_MATCH_PLAYERS + 1] = {false};
  int available[MAX_MATCH_PLAYERS];
  for (int i = 0; i < ctx->player_count; ++i)
    taken[ctx->players[i].player_number] = true;
  unsigned count = 0;
  for (int n = 1; n <= MAX_MATCH_PLAYERS; ++n)
    if (!taken[n]) available[count++] = n;

  /* Local PRNG is serialized by the match lock. Reject modulo bias. */
  uint32_t random;
  uint32_t limit = UINT32_MAX - UINT32_MAX % count;
  do {
    random = ctx->number_rng;
    random ^= random << 13;
    random ^= random >> 17;
    random ^= random << 5;
    ctx->number_rng = random;
  } while (random > limit);
  return available[(random - 1) % count];
}

JoinLobbyResult match_join_lobby(MatchContext *ctx, int64_t user_id,
                                 const char *username,
                                 const char *session_token, int socket_fd) {
  if (!ctx || user_id <= 0 || !username || !session_token) {
    return JOIN_LOBBY_ERR_INVALID_ARGS;
  }

  if (ctx->state != MATCH_STATE_LOBBY) {
    return JOIN_LOBBY_ERR_INVALID_STATE;
  }

  /* Kiểm tra xem người dùng đã tham gia phòng chưa (chặn người tham gia trùng)
   */
  for (int i = 0; i < ctx->player_count; i++) {
    if (ctx->players[i].user_id == user_id || ctx->players[i].socket_fd == socket_fd) {
      return JOIN_LOBBY_ERR_ALREADY_JOINED;
    }
  }

  /* Kiểm tra giới hạn tối đa 100 người */
  if (ctx->player_count >= MAX_MATCH_PLAYERS) {
    return JOIN_LOBBY_ERR_LOBBY_FULL;
  }

  /* Thêm người chơi vào danh sách phòng chờ */
  MatchPlayer *p = &ctx->players[ctx->player_count];
  memset(p, 0, sizeof(MatchPlayer));
  p->user_id = user_id;
  strncpy(p->username, username, USERNAME_MAX_LEN);
  p->username[USERNAME_MAX_LEN] = '\0';
  strncpy(p->session_token, session_token, SESSION_TOKEN_LEN);
  p->session_token[SESSION_TOKEN_LEN] = '\0';
  p->socket_fd = socket_fd;
  p->role = ROLE_NONE;
  p->status = PLAYER_STATUS_LOBBY;
  p->score_units = 0; /* Điểm sẽ được khởi tạo khi bắt đầu trận */
  p->skip_count = 0;
  p->joined_at = time(NULL);

  p->player_number = draw_player_number(ctx);
  if (!ctx->host_user_id) ctx->host_user_id = user_id;
  ctx->player_count++;
  return JOIN_LOBBY_OK;
}

bool match_remove_player(MatchContext *ctx, int64_t user_id) {
  if (!ctx || user_id <= 0)
    return false;

  for (int i = 0; i < ctx->player_count; i++) {
    if (ctx->players[i].user_id == user_id) {
      /* Dịch chuyển các phần tử phía sau lên */
      for (int j = i; j < ctx->player_count - 1; j++) {
        ctx->players[j] = ctx->players[j + 1];
      }
      ctx->player_count--;
      if (ctx->state == MATCH_STATE_COUNTDOWN) ctx->countdown_invalidated = true;
      if (ctx->state == MATCH_STATE_LOBBY || ctx->state == MATCH_STATE_COUNTDOWN) {
        if (ctx->player_count == 0) {
          ctx->host_user_id = 0;
          ctx->host_policy_pending = false;
        } else if (user_id == ctx->host_user_id) {
          ctx->host_policy_pending = true;
        }
      }
      memset(&ctx->players[ctx->player_count], 0, sizeof(MatchPlayer));
      return true;
    }
  }
  return false;
}

void match_start_initialize_scores(MatchContext *ctx) {
  if (!ctx)
    return;
  for (int i = 0; i < ctx->player_count; i++) {
    ctx->players[i].score_units =
        INITIAL_SCORE_UNITS;
    ctx->players[i].status = PLAYER_STATUS_ACTIVE;
  }
}

const char *match_lobby_phase(const MatchContext *ctx) {
  if (ctx->state == MATCH_STATE_LOBBY) return "WAITING";
  if (ctx->state == MATCH_STATE_COUNTDOWN) return "COUNTDOWN";
  return "IN_GAME";
}

static int member_index(const MatchContext *ctx, int64_t user_id) {
  for (int i = 0; i < ctx->player_count; ++i)
    if (ctx->players[i].user_id == user_id) return i;
  return -1;
}

const MatchPlayer *match_lobby_member(const MatchContext *ctx, int64_t user_id,
                                     int route, const char *token) {
  int i = member_index(ctx, user_id);
  if (i < 0) return NULL;
  const MatchPlayer *player = &ctx->players[i];
  return player->socket_fd == route && strcmp(player->session_token, token) == 0
             ? player : NULL;
}

LobbyChangeResult match_set_ready(MatchContext *ctx, int64_t user_id,
                                 bool ready, bool *changed) {
  *changed = false;
  int i = member_index(ctx, user_id);
  if (i < 0) return LOBBY_CHANGE_NOT_MEMBER;
  if (ctx->state != MATCH_STATE_LOBBY) return LOBBY_CHANGE_INVALID_STATE;
  *changed = ctx->players[i].ready != ready;
  ctx->players[i].ready = ready;
  return LOBBY_CHANGE_OK;
}

LobbyChangeResult match_leave_lobby(MatchContext *ctx, int64_t user_id) {
  if (member_index(ctx, user_id) < 0) return LOBBY_CHANGE_NOT_MEMBER;
  if (ctx->state != MATCH_STATE_LOBBY) return LOBBY_CHANGE_INVALID_STATE;
  if (ctx->host_user_id == user_id && ctx->player_count > 1)
    return LOBBY_CHANGE_HOST_PENDING;
  match_remove_player(ctx, user_id);
  return LOBBY_CHANGE_OK;
}

static StartGameResult countdown_requirements(const MatchContext *ctx,
                                               int64_t user_id) {
  if (member_index(ctx, user_id) < 0) return START_GAME_ERR_NOT_IN_LOBBY;
  if (ctx->host_policy_pending) return START_GAME_ERR_HOST_PENDING;
  if (ctx->host_user_id != user_id) return START_GAME_ERR_UNAUTHORIZED;
  if (ctx->player_count < 2) return START_GAME_ERR_NOT_ENOUGH_PLAYERS;
  if (ctx->player_count > MAX_MATCH_PLAYERS) return START_GAME_ERR_INVALID_STATE;
  bool seen[MAX_MATCH_PLAYERS + 1] = {false};
  for (int i = 0; i < ctx->player_count; ++i) {
    const MatchPlayer *p = &ctx->players[i];
    int number = p->player_number;
    if (!p->ready) return START_GAME_ERR_NOT_READY;
    if (p->status != PLAYER_STATUS_LOBBY || number < 1 ||
        number > MAX_MATCH_PLAYERS || seen[number])
      return START_GAME_ERR_INVALID_STATE;
    seen[number] = true;
  }
  return START_GAME_OK;
}

StartGameResult match_begin_countdown(MatchContext *ctx, int64_t user_id,
                                      uint64_t now_ms) {
  if (ctx->state != MATCH_STATE_LOBBY) return START_GAME_ERR_INVALID_STATE;
  StartGameResult result = countdown_requirements(ctx, user_id);
  if (result != START_GAME_OK) return result;
  ++ctx->countdown_id;
  ctx->countdown_deadline_ms = now_ms + LOBBY_COUNTDOWN_MS;
  ctx->countdown_invalidated = false;
  ctx->state = MATCH_STATE_COUNTDOWN;
  return START_GAME_OK;
}

StartGameResult match_finish_countdown(MatchContext *ctx, uint64_t id,
                                       uint64_t now_ms) {
  if (ctx->state != MATCH_STATE_COUNTDOWN || id != ctx->countdown_id ||
      now_ms < ctx->countdown_deadline_ms) return START_GAME_ERR_INVALID_STATE;
  StartGameResult result = ctx->countdown_invalidated ? START_GAME_ERR_INVALID_STATE :
                            countdown_requirements(ctx, ctx->host_user_id);
  ctx->state = MATCH_STATE_LOBBY;
  ctx->countdown_deadline_ms = 0;
  if (ctx->player_count == 0) ctx->host_user_id = 0;
  if (result != START_GAME_OK) return result;
  return match_start_game(ctx, ctx->host_user_id);
}

int match_build_lobby_updated(const MatchContext *ctx, char *out_buf,
                              size_t out_size) {
  if (!ctx || !out_buf || out_size == 0)
    return -1;

  int written = snprintf(out_buf, out_size,
                         "{\"type\":\"LOBBY_UPDATED\",\"match_id\":%ld,"
                         "\"player_count\":%d,\"phase\":\"%s\",\"host_user_id\":%" PRId64 ",\"players\":[",
                         (long)ctx->match_id, ctx->player_count,
                         match_lobby_phase(ctx), ctx->host_policy_pending ? 0 : ctx->host_user_id);

  if (written < 0 || (size_t)written >= out_size)
    return -1;

  for (int i = 0; i < ctx->player_count; i++) {
    char escaped_name[USERNAME_MAX_LEN * 6 + 1];
    if (!json_escape(ctx->players[i].username, escaped_name, sizeof(escaped_name))) return -1;
    int n =
        snprintf(out_buf + written, out_size - written,
                 "%s{\"user_id\":%" PRId64 ",\"username\":\"%s\",\"ready\":%s,\"is_host\":%s,\"player_number\":%d}",
                 (i > 0 ? "," : ""), ctx->players[i].user_id, escaped_name,
                 ctx->players[i].ready ? "true" : "false",
                 !ctx->host_policy_pending && ctx->players[i].user_id == ctx->host_user_id ? "true" : "false",
                 ctx->players[i].player_number);

    if (n < 0 || (size_t)(written + n) >= out_size)
      return -1;
    written += n;
  }

  int closing = snprintf(out_buf + written, out_size - written, "]}\n");
  if (closing < 0 || (size_t)(written + closing) >= out_size)
    return -1;
  written += closing;

  return written;
}

int match_build_join_result(JoinLobbyResult res, int64_t match_id,
                            int player_count, char *out_buf, size_t out_size) {
  if (!out_buf || out_size == 0)
    return -1;

  if (res == JOIN_LOBBY_OK) {
    return snprintf(out_buf, out_size,
                    "{\"type\":\"JOIN_LOBBY_RESULT\",\"status\":\"ok\","
                    "\"payload\":{\"match_id\":%ld,\"player_count\":%d,"
                    "\"message\":\"Tham gia phòng chờ thành công\"}}\n",
                    (long)match_id, player_count);
  } else {
    const char *err_code = "UNKNOWN_ERROR";
    const char *err_msg = "Lỗi không xác định";
    switch (res) {
    case JOIN_LOBBY_ERR_UNAUTHORIZED:
      err_code = "UNAUTHORIZED";
      err_msg = "Yêu cầu đăng nhập trước khi tham gia phòng chờ";
      break;
    case JOIN_LOBBY_ERR_ALREADY_JOINED:
      err_code = "ALREADY_JOINED";
      err_msg = "Người dùng đã có mặt trong phòng chờ";
      break;
    case JOIN_LOBBY_ERR_LOBBY_FULL:
      err_code = "LOBBY_FULL";
      err_msg = "Phòng chờ đã đạt tối đa 100 người";
      break;
    case JOIN_LOBBY_ERR_INVALID_STATE:
      err_code = "INVALID_STATE";
      err_msg = "Trận đấu đang diễn ra hoặc đã kết thúc";
      break;
    default:
      break;
    }
    return snprintf(out_buf, out_size,
                    "{\"type\":\"JOIN_LOBBY_RESULT\",\"status\":\"error\","
                    "\"error\":{\"code\":\"%s\",\"message\":\"%s\"}}\n",
                    err_code, err_msg);
  }
}

StartGameResult match_start_game(MatchContext *ctx, int64_t requester_user_id) {
  if (!ctx)
    return START_GAME_ERR_INVALID_STATE;

  if (ctx->state != MATCH_STATE_LOBBY) {
    return START_GAME_ERR_INVALID_STATE;
  }

  if (ctx->player_count < 2) {
    return START_GAME_ERR_NOT_ENOUGH_PLAYERS;
  }

  /* Quyền host: Người đầu tiên tham gia phòng chờ (players[0]) */
  if (ctx->host_user_id != requester_user_id) {
    return START_GAME_ERR_UNAUTHORIZED;
  }

  /* Khởi tạo điểm cho tất cả người chơi. */
  match_start_initialize_scores(ctx);

  /* Chuyển trạng thái trận sang SELECTING_MAIN (chọn người chơi chính) */
  ctx->state = MATCH_STATE_SELECTING_MAIN;
  ctx->current_round = 0;

  return START_GAME_OK;
}

int match_build_game_started(const MatchContext *ctx, char *out_buf,
                             size_t out_size) {
  if (!ctx || !out_buf || out_size == 0)
    return -1;

  return snprintf(
      out_buf, out_size,
      "{\"type\":\"GAME_STARTED\",\"match_id\":%ld,\"player_count\":%d,"
      "\"state\":\"SELECTING_MAIN\",\"initial_score\":0}\n",
      (long)ctx->match_id, ctx->player_count);
}

int match_build_start_game_result(StartGameResult res, char *out_buf,
                                  size_t out_size) {
  if (!out_buf || out_size == 0)
    return -1;

  if (res == START_GAME_OK) {
    return snprintf(
        out_buf, out_size,
        "{\"type\":\"START_GAME_RESULT\",\"status\":\"ok\",\"payload\":{"
        "\"phase\":\"COUNTDOWN\"}}\n");
  }

  const char *err_code = "UNKNOWN_ERROR";
  const char *err_msg = "Lỗi không xác định";
  switch (res) {
  case START_GAME_ERR_UNAUTHORIZED:
    err_code = "UNAUTHORIZED";
    err_msg = "Chỉ chủ phòng (người tạo/vào phòng đầu tiên) mới có quyền bắt "
              "đầu trận";
    break;
  case START_GAME_ERR_NOT_IN_LOBBY:
    err_code = "NOT_IN_LOBBY";
    err_msg = "Bạn chưa tham gia phòng chờ";
    break;
  case START_GAME_ERR_NOT_ENOUGH_PLAYERS:
    err_code = "NOT_ENOUGH_PLAYERS";
    err_msg = "Cần tối thiểu 2 người chơi để bắt đầu trận đấu";
    break;
  case START_GAME_ERR_HOST_PENDING:
    err_code = "HOST_POLICY_PENDING";
    err_msg = "Host succession policy is pending";
    break;
  case START_GAME_ERR_NOT_READY:
    err_code = "NOT_READY";
    err_msg = "All players must be ready";
    break;
  case START_GAME_ERR_INVALID_STATE:
    err_code = "INVALID_STATE";
    err_msg = "Trận đấu không ở trạng thái phòng chờ";
    break;
  default:
    break;
  }

  return snprintf(out_buf, out_size,
                  "{\"type\":\"START_GAME_RESULT\",\"status\":\"error\","
                  "\"error\":{\"code\":\"%s\",\"message\":\"%s\"}}\n",
                  err_code, err_msg);
}

bool match_setup_selection_question(MatchContext *ctx, int64_t question_id,
                                    char correct_choice, unsigned option_mask,
                                    uint64_t now_ns) {
  if (ctx->state != MATCH_STATE_SELECTING_MAIN || ctx->selection_deadline_ns ||
      question_id <= ctx->selection_question_id || correct_choice < 'A' ||
      correct_choice > 'D' || !(option_mask & (1u << (correct_choice - 'A'))))
    return false;
  ctx->selection_question_id = question_id;
  ++ctx->selection_attempt;
  ctx->selection_started_ns = now_ns;
  ctx->selection_deadline_ns = now_ns + MAIN_SELECTION_NS;
  ctx->selection_option_mask = option_mask;
  ctx->selection_correct_choice[0] = correct_choice;
  ctx->selection_correct_choice[1] = '\0';
  ctx->selection_answer_count = 0;
  memset(ctx->selection_answers, 0, sizeof(ctx->selection_answers));
  return true;
}

SelectionAnswerResult match_submit_selection_answer(MatchContext *ctx,
    int64_t user_id, uint64_t match_id, uint64_t attempt, uint64_t question_id,
    const char *choice, uint64_t arrival_ns, uint64_t sequence) {
  if (match_id != (uint64_t)ctx->match_id) return SELECTION_ANS_ERR_WRONG_MATCH;
  if (attempt != ctx->selection_attempt) return SELECTION_ANS_ERR_STALE_SELECTION;
  if (question_id != (uint64_t)ctx->selection_question_id)
    return SELECTION_ANS_ERR_WRONG_QUESTION;
  if (ctx->selection_deadline_ns && arrival_ns >= ctx->selection_deadline_ns)
    return SELECTION_ANS_ERR_TIMEOUT;
  if (ctx->state != MATCH_STATE_SELECTING_MAIN || !ctx->selection_deadline_ns ||
      arrival_ns < ctx->selection_started_ns || !sequence)
    return SELECTION_ANS_ERR_INVALID_STATE;

  int index = member_index(ctx, user_id);
  if (index < 0 || ctx->players[index].status != PLAYER_STATUS_ACTIVE)
    return SELECTION_ANS_ERR_NOT_IN_MATCH;
  if (!choice || strlen(choice) != 1) return SELECTION_ANS_ERR_INVALID_CHOICE;
  int ch = toupper((unsigned char)choice[0]);
  if (ch < 'A' || ch > 'D' || !(ctx->selection_option_mask & (1u << (ch - 'A'))))
    return SELECTION_ANS_ERR_INVALID_CHOICE;

  for (int i = 0; i < ctx->selection_answer_count; i++)
    if (ctx->selection_answers[i].user_id == user_id)
      return SELECTION_ANS_ERR_ALREADY_SUBMITTED;
  if (ctx->selection_answer_count >= MAX_MATCH_PLAYERS)
    return SELECTION_ANS_ERR_INVALID_STATE;

  SelectionAnswerRecord *rec = &ctx->selection_answers[ctx->selection_answer_count++];
  rec->user_id = user_id;
  rec->choice[0] = (char)ch;
  rec->server_time_ns = arrival_ns;
  rec->reception_sequence = sequence;
  rec->answered = true;
  rec->is_correct = ch == ctx->selection_correct_choice[0];
  return SELECTION_ANS_OK;
}

int64_t match_evaluate_selection(MatchContext *ctx, uint64_t attempt, uint64_t now_ns) {
  if (ctx->state != MATCH_STATE_SELECTING_MAIN || attempt != ctx->selection_attempt ||
      !ctx->selection_deadline_ns || now_ns < ctx->selection_deadline_ns)
    return -1;

  const SelectionAnswerRecord *best = NULL;
  for (int i = 0; i < ctx->selection_answer_count; ++i) {
    const SelectionAnswerRecord *answer = &ctx->selection_answers[i];
    if (answer->answered && answer->is_correct &&
        (!best || answer->reception_sequence < best->reception_sequence))
      best = answer;
  }
  if (!best) {
    ctx->selection_deadline_ns = 0;
    return 0;
  }
  ctx->main_user_id = best->user_id;
  for (int i = 0; i < ctx->player_count; ++i)
    ctx->players[i].role = ctx->players[i].user_id == best->user_id ? ROLE_MAIN : ROLE_SUB;
  ctx->players[member_index(ctx, best->user_id)].skip_count = 1;
  ctx->main_generation = 1;
  ctx->announcement_deadline_ns = now_ns + MAIN_ANNOUNCEMENT_NS;
  ctx->state = MATCH_STATE_ANNOUNCING_MAIN;
  return best->user_id;
}

bool match_finish_announcement(MatchContext *ctx, uint64_t attempt, uint64_t now_ns) {
  if (ctx->state != MATCH_STATE_ANNOUNCING_MAIN || attempt != ctx->selection_attempt ||
      now_ns < ctx->announcement_deadline_ns)
    return false;
  ctx->state = MATCH_STATE_STARTING_ROUND;
  return true;
}

int match_build_selection_question(const MatchContext *ctx, const char *content,
                                   const char *options_json,
                                   int timeout_seconds, char *out_buf,
                                   size_t out_size) {
  if (!ctx || !content || !out_buf || out_size == 0)
    return -1;

  /* Bảo đảm không gửi correct_choice xuống client */
  char escaped_content[512 * 6 + 1];
  const char *options = options_json ? options_json : "{}";
  if (strchr(options, '\n') || strchr(options, '\r') ||
      !json_wire_object(options) ||
      !json_escape(content, escaped_content, sizeof(escaped_content))) return -1;
  return snprintf(out_buf, out_size,
                  "{\"type\":\"SELECTION_QUESTION\",\"match_id\":%" PRId64 ","
                  "\"payload\":{\"selection_attempt\":%" PRIu64 ",\"question_id\":%" PRId64 ",\"content\":\"%s\","
                  "\"options\":%s,\"timeout_seconds\":%d}}\n",
                  ctx->match_id, ctx->selection_attempt, ctx->selection_question_id,
                  escaped_content, options, timeout_seconds);
}

int match_build_selection_answer_result(SelectionAnswerResult res,
                                        char *out_buf, size_t out_size) {
  if (!out_buf || out_size == 0)
    return -1;

  if (res == SELECTION_ANS_OK) {
    return snprintf(
        out_buf, out_size,
        "{\"type\":\"SELECTION_ANSWER_RESULT\",\"status\":\"ok\",\"payload\":{"
        "\"message\":\"Ghi nhận đáp án thành công\"}}\n");
  }

  const char *err_code = "UNKNOWN_ERROR";
  const char *err_msg = "Lỗi nộp đáp án";
  switch (res) {
  case SELECTION_ANS_ERR_INVALID_STATE:
    err_code = "INVALID_STATE";
    err_msg = "Trận đấu không ở trạng thái chọn người chơi chính";
    break;
  case SELECTION_ANS_ERR_NOT_IN_MATCH:
    err_code = "NOT_IN_MATCH";
    err_msg = "Bạn không có trong danh sách thi đấu";
    break;
  case SELECTION_ANS_ERR_ALREADY_SUBMITTED:
    err_code = "ALREADY_SUBMITTED";
    err_msg = "Bạn đã gửi đáp án cho câu hỏi này rồi";
    break;
  case SELECTION_ANS_ERR_TIMEOUT:
    err_code = "TIMEOUT";
    err_msg = "Đã hết thời gian nộp đáp án";
    break;
  case SELECTION_ANS_ERR_WRONG_MATCH:
    err_code = "WRONG_MATCH"; err_msg = "Wrong match"; break;
  case SELECTION_ANS_ERR_STALE_SELECTION:
    err_code = "STALE_SELECTION"; err_msg = "Wrong selection attempt"; break;
  case SELECTION_ANS_ERR_WRONG_QUESTION:
    err_code = "WRONG_QUESTION"; err_msg = "Wrong selection question"; break;
  case SELECTION_ANS_ERR_INVALID_CHOICE:
    err_code = "INVALID_CHOICE";
    err_msg = "Lựa chọn đáp án không hợp lệ (chỉ nhận A, B, C, D)";
    break;
  default:
    break;
  }

  return snprintf(out_buf, out_size,
                  "{\"type\":\"SELECTION_ANSWER_RESULT\",\"status\":\"error\","
                  "\"error\":{\"code\":\"%s\",\"message\":\"%s\"}}\n",
                  err_code, err_msg);
}

int match_build_role_assigned(const MatchContext *ctx, char *out_buf,
                              size_t out_size) {
  if (!ctx || !out_buf || out_size == 0)
    return -1;

  int index = member_index(ctx, ctx->main_user_id);
  if (index < 0) return -1;
  const MatchPlayer *main = &ctx->players[index];
  char escaped_name[USERNAME_MAX_LEN * 6 + 1];
  if (!json_escape(main->username, escaped_name, sizeof(escaped_name))) return -1;
  int used = snprintf(out_buf, out_size,
      "{\"type\":\"ROLE_ASSIGNED\",\"match_id\":%" PRId64 ",\"payload\":{"
      "\"main_user_id\":%" PRId64 ",\"main_username\":\"%s\",\"player_number\":%d,"
      "\"selection_attempt\":%" PRIu64 ",\"question_id\":%" PRId64
      ",\"announcement_seconds\":5,\"skip_remaining\":%d,\"player_count\":%d,\"players\":[",
      ctx->match_id, ctx->main_user_id, escaped_name, main->player_number,
      ctx->selection_attempt, ctx->selection_question_id, main->skip_count, ctx->player_count);
  if (used < 0 || (size_t)used >= out_size) return -1;
  for (int i = 0; i < ctx->player_count; ++i) {
    const MatchPlayer *player = &ctx->players[i];
    int length = snprintf(out_buf + used, out_size - (size_t)used,
        "%s{\"user_id\":%" PRId64 ",\"player_number\":%d,\"role\":\"%s\","
        "\"score_units\":%" PRId32 "}", i ? "," : "",
        player->user_id, player->player_number,
        player->role == ROLE_MAIN ? "MAIN" : "SUB", player->score_units);
    if (length < 0 || (size_t)length >= out_size - (size_t)used) return -1;
    used += length;
  }
  int closing = snprintf(out_buf + used, out_size - (size_t)used, "]}}\n");
  if (closing < 0 || (size_t)closing >= out_size - (size_t)used) return -1;
  return used + closing;
}

void match_setup_round_question(MatchContext *ctx, int64_t question_id,
                                const char *correct_choice) {
  if (!ctx)
    return;
  ctx->round_question_id = question_id;
  strncpy(ctx->round_correct_choice, correct_choice ? correct_choice : "",
          sizeof(ctx->round_correct_choice) - 1);
  ctx->round_correct_choice[sizeof(ctx->round_correct_choice) - 1] = '\0';
  ctx->round_answer_count = 0;
  memset(ctx->round_answers, 0, sizeof(ctx->round_answers));
  ctx->round_closed = false;
  ctx->round_evaluated = false;

  ctx->round_started_at = match_get_server_time_ns();
  ctx->sub_deadline = ctx->round_started_at + TIMEOUT_SUB_SECONDS * SECOND_NS;
  ctx->main_deadline = ctx->round_started_at + TIMEOUT_MAIN_SECONDS * SECOND_NS;
  ctx->round_option_mask = 15;
  ctx->round_skipped = false;
  ctx->state = MATCH_STATE_ROUND_ACTIVE;
}

bool match_is_player_timed_out(const MatchContext *ctx, int64_t user_id,
                               uint64_t received_ns) {
  return !ctx || received_ns >= (user_id == ctx->main_user_id ?
                                  ctx->main_deadline : ctx->sub_deadline);
}

bool match_try_close_round(MatchContext *ctx, int round_id, uint64_t now_ns) {
  if (ctx->state != MATCH_STATE_ROUND_ACTIVE || ctx->current_round != round_id)
    return false;
  for (int i = 0; i < ctx->player_count; ++i) {
    const MatchPlayer *p = &ctx->players[i];
    if (p->status != PLAYER_STATUS_ACTIVE ||
        match_is_player_timed_out(ctx, p->user_id, now_ns)) continue;
    bool answered = p->user_id == ctx->main_user_id && ctx->round_skipped;
    for (int j = 0; j < ctx->round_answer_count; ++j)
      if (ctx->round_answers[j].user_id == p->user_id) answered = true;
    if (!answered) return false;
  }
  match_close_round(ctx);
  return true;
}

void match_close_round(MatchContext *ctx) {
  if (!ctx)
    return;
  ctx->round_closed = true;
  ctx->state = MATCH_STATE_ROUND_EVALUATING;
}

AnswerSubmitResult match_submit_round_answer_validated(
    MatchContext *ctx, int64_t user_id, int64_t match_id, int round_id,
    const char *choice, uint64_t received_ns, uint64_t reception_sequence) {
  if (!ctx || !choice)
    return ANSWER_ACK_ERR_INVALID_CHOICE;

  /* 1. Kiểm tra session/user_id hợp lệ */
  if (user_id <= 0)
    return ANSWER_ACK_ERR_UNAUTHORIZED;

  /* 2. Kiểm tra match_id khớp với trận hiện tại */
  if (match_id != ctx->match_id)
    return ANSWER_ACK_ERR_INVALID_MATCH;

  /* 3. Kiểm tra round_id khớp với lượt thi hiện tại */
  if (round_id != ctx->current_round)
    return ANSWER_ACK_ERR_INVALID_ROUND;

  /* 5. Kiểm tra người chơi và vai trò (phải là MAIN hoặc SUB, và ACTIVE) */
  bool in_match = false;
  PlayerRole role = ROLE_NONE;
  for (int i = 0; i < ctx->player_count; i++) {
    if (ctx->players[i].user_id == user_id) {
      if (ctx->players[i].status == PLAYER_STATUS_ACTIVE) {
        in_match = true;
        role = ctx->players[i].role;
      }
      break;
    }
  }
  if (!in_match) {
    return ANSWER_ACK_ERR_UNAUTHORIZED;
  }
  if (role != ROLE_MAIN && role != ROLE_SUB) {
    return ANSWER_ACK_ERR_INVALID_ROLE;
  }

  if (ctx->main_deadline && match_is_player_timed_out(ctx, user_id, received_ns)) {
    return ANSWER_ACK_ERR_TIMEOUT;
  }
  if (ctx->state != MATCH_STATE_ROUND_ACTIVE || ctx->round_closed ||
      received_ns < ctx->round_started_at) return ANSWER_ACK_ERR_INVALID_STATE;

  /* 7. Kiểm tra định dạng lựa chọn (chỉ nhận A, B, C, D) */
  if (strlen(choice) != 1) {
    return ANSWER_ACK_ERR_INVALID_CHOICE;
  }
  char ch = (char)toupper((unsigned char)choice[0]);
  if (ch < 'A' || ch > 'D' || !(ctx->round_option_mask & (1u << (ch - 'A')))) {
    return ANSWER_ACK_ERR_INVALID_CHOICE;
  }

  if (user_id == ctx->main_user_id && ctx->round_skipped)
    return ANSWER_ACK_ERR_ALREADY_SUBMITTED;

  /* 8. Kiểm tra xem người chơi đã nộp đáp án trong lượt này chưa (chỉ nhận 1 lần nộp hợp lệ) */
  for (int i = 0; i < ctx->round_answer_count; i++) {
    if (ctx->round_answers[i].user_id == user_id &&
        ctx->round_answers[i].answered) {
      return ANSWER_ACK_ERR_ALREADY_SUBMITTED;
    }
  }

  if (ctx->round_answer_count >= MAX_MATCH_PLAYERS) {
    return ANSWER_ACK_ERR_INVALID_STATE;
  }

  /* Ghi nhận đáp án hợp lệ vào RAM */
  SelectionAnswerRecord *rec = &ctx->round_answers[ctx->round_answer_count++];
  rec->user_id = user_id;
  rec->choice[0] = ch;
  rec->choice[1] = '\0';
  rec->server_time_ns = received_ns;
  rec->reception_sequence = reception_sequence;
  rec->answered = true;
  rec->is_correct =
      (ch == (char)toupper((unsigned char)ctx->round_correct_choice[0]));

  return ANSWER_ACK_OK;
}

AnswerSubmitResult match_submit_skip(MatchContext *ctx, int64_t uid,
    int64_t match_id, int round_id, uint64_t received_ns) {
  if (match_id != ctx->match_id) return ANSWER_ACK_ERR_INVALID_MATCH;
  if (round_id != ctx->current_round) return ANSWER_ACK_ERR_INVALID_ROUND;
  int index = member_index(ctx, uid);
  if (index < 0 || ctx->players[index].status != PLAYER_STATUS_ACTIVE)
    return ANSWER_ACK_ERR_UNAUTHORIZED;
  if (uid != ctx->main_user_id || ctx->players[index].role != ROLE_MAIN)
    return ANSWER_ACK_ERR_INVALID_ROLE;
  if (ctx->main_deadline && received_ns >= ctx->main_deadline)
    return ANSWER_ACK_ERR_TIMEOUT;
  if (ctx->state != MATCH_STATE_ROUND_ACTIVE || received_ns < ctx->round_started_at)
    return ANSWER_ACK_ERR_INVALID_STATE;
  if (!ctx->players[index].skip_count || ctx->round_skipped)
    return ANSWER_ACK_ERR_SKIP_USED;
  for (int i = 0; i < ctx->round_answer_count; ++i)
    if (ctx->round_answers[i].user_id == uid) return ANSWER_ACK_ERR_ALREADY_SUBMITTED;
  /* Reserve the choice now. Consume the durable right only after round commit. */
  ctx->round_skipped = true;
  return ANSWER_ACK_OK;
}

bool match_finish_round_announcement(MatchContext *ctx, int round_id, uint64_t now_ns) {
  if (ctx->state != MATCH_STATE_ROUND_ANNOUNCING || round_id != ctx->current_round ||
      now_ns < ctx->result_deadline) return false;
  int index = member_index(ctx, ctx->pending_main_id);
  if (ctx->main_user_id < 0 && index >= 0 &&
      ctx->players[index].status == PLAYER_STATUS_ACTIVE) {
    ctx->main_user_id = ctx->pending_main_id;
    ctx->players[index].role = ROLE_MAIN;
    ctx->players[index].skip_count = 1;
    ++ctx->main_generation;
    ctx->cycle_completed = 0;
    ctx->announcement_deadline_ns = now_ns + MAIN_ANNOUNCEMENT_NS;
    ctx->state = ctx->pending_end ? MATCH_STATE_ROUND_HANDOFF : MATCH_STATE_ANNOUNCING_SUCCESSOR;
  } else {
    ctx->state = MATCH_STATE_ROUND_HANDOFF;
  }
  return true;
}

bool match_finish_successor_announcement(MatchContext *ctx, uint64_t generation, uint64_t now_ns) {
  if (ctx->state != MATCH_STATE_ANNOUNCING_SUCCESSOR || generation != ctx->main_generation ||
      now_ns < ctx->announcement_deadline_ns) return false;
  ctx->state = MATCH_STATE_ROUND_HANDOFF;
  return true;
}

static int build_action_ack(AnswerSubmitResult res, int round_id, bool skip, char *out_buf,
                           size_t out_size) {
  if (!out_buf || out_size == 0)
    return -1;

  const char *type = skip ? "SKIP_RESULT" : "ANSWER_ACK";
  if (res == ANSWER_ACK_OK) {
    return snprintf(out_buf, out_size,
                    "{\"type\":\"%s\",\"status\":\"ok\","
                    "\"payload\":{\"round_id\":%d,\"accepted\":true%s}}\n",
                    type, round_id, skip ? ",\"skip_remaining\":0" : "");
  }

  const char *err_code = "UNKNOWN_ERROR";
  const char *err_msg = "Lỗi gửi đáp án";
  switch (res) {
  case ANSWER_ACK_ERR_UNAUTHORIZED:
    err_code = "UNAUTHORIZED";
    err_msg = "Người chơi không hợp lệ hoặc không có trong danh sách thi đấu";
    break;
  case ANSWER_ACK_ERR_INVALID_MATCH:
    err_code = "INVALID_MATCH";
    err_msg = "Mã trận đấu không khớp";
    break;
  case ANSWER_ACK_ERR_INVALID_ROUND:
    err_code = "INVALID_ROUND";
    err_msg = "Mã lượt thi không khớp";
    break;
  case ANSWER_ACK_ERR_INVALID_ROLE:
    err_code = "INVALID_ROLE";
    err_msg = "Vai trò người chơi không hợp lệ";
    break;
  case ANSWER_ACK_ERR_INVALID_STATE:
    err_code = "INVALID_STATE";
    err_msg = "Lượt thi đã kết thúc hoặc không ở trạng thái nhận đáp án";
    break;
  case ANSWER_ACK_ERR_ALREADY_SUBMITTED:
    err_code = "ALREADY_SUBMITTED";
    err_msg = "Bạn đã gửi đáp án trong lượt này rồi (chỉ được gửi tối đa 1 lần)";
    break;
  case ANSWER_ACK_ERR_SKIP_USED:
    err_code = "SKIP_USED";
    err_msg = "Skip already used";
    break;
  case ANSWER_ACK_ERR_TIMEOUT:
    err_code = "TIMEOUT";
    err_msg = "Đáp án đến muộn (đã quá thời hạn quy định)";
    break;
  case ANSWER_ACK_ERR_INVALID_CHOICE:
    err_code = "INVALID_CHOICE";
    err_msg = "Lựa chọn đáp án không hợp lệ (chỉ chấp nhận A, B, C, D)";
    break;
  default:
    break;
  }

  return snprintf(out_buf, out_size,
                  "{\"type\":\"%s\",\"status\":\"error\","
                  "\"error\":{\"code\":\"%s\",\"message\":\"%s\"}}\n",
                  type, err_code, err_msg);
}

int match_build_answer_ack(AnswerSubmitResult res, int round_id, char *out_buf, size_t out_size) {
  return build_action_ack(res, round_id, false, out_buf, out_size);
}

int match_build_skip_result(AnswerSubmitResult res, int round_id, char *out_buf, size_t out_size) {
  return build_action_ack(res, round_id, true, out_buf, out_size);
}

int match_build_round_started(const MatchContext *ctx, int round_id,
                              const char *content, const char *options_json,
                              int timeout_seconds, char *out_buf,
                              size_t out_size) {
  if (!ctx || !content || !out_buf || out_size == 0)
    return -1;

  /* Tuyệt đối không gửi đáp án đúng round_correct_choice tới client */
  char escaped_content[512 * 6 + 1];
  const char *options = options_json ? options_json : "{}";
  if (strchr(options, '\n') || strchr(options, '\r') ||
      !json_wire_object(options) ||
      !json_escape(content, escaped_content, sizeof(escaped_content))) return -1;
  int main_index = member_index(ctx, ctx->main_user_id);
  return snprintf(
      out_buf, out_size,
      "{\"type\":\"ROUND_STARTED\",\"match_id\":%ld,\"payload\":{\"round_"
      "id\":%d,\"question_id\":%ld,\"content\":\"%s\",\"options\":%s,"
      "\"phase_id\":%d,\"sub_timeout_seconds\":%d,\"main_timeout_seconds\":%d,\"total_rounds\":%d,\"cycle_round\":%d,\"main_generation\":%" PRIu64 ",\"main_user_id\":%" PRId64 ",\"skip_remaining\":%d}}\n",
      (long)ctx->match_id, round_id, (long)ctx->round_question_id, escaped_content,
      options, round_id, timeout_seconds, TIMEOUT_MAIN_SECONDS,
      ctx->rounds_completed, ctx->cycle_completed + 1, ctx->main_generation, ctx->main_user_id,
      main_index < 0 ? 0 : ctx->players[main_index].skip_count);
}

/* =========================================================================
 * P8.2 — Cài đặt bộ xử lý kết quả lượt thi đấu độc lập với socket
 * ========================================================================= */

static const SelectionAnswerRecord *round_answer(const MatchContext *ctx, int64_t uid) {
  for (int i = 0; i < ctx->round_answer_count; ++i)
    if (ctx->round_answers[i].user_id == uid && ctx->round_answers[i].answered)
      return &ctx->round_answers[i];
  return NULL;
}

int match_evaluate_round_pure(const MatchContext *ctx, RoundEvaluationResult *result) {
  if (!ctx || !result || ctx->player_count < 1 || ctx->player_count > MAX_MATCH_PLAYERS)
    return -1;
  int main_index = member_index(ctx, ctx->main_user_id);
  if (main_index < 0 || ctx->players[main_index].status != PLAYER_STATUS_ACTIVE)
    return -1;

  memset(result, 0, sizeof(*result));
  result->round_id = ctx->current_round;
  result->cycle_round = ctx->cycle_completed + 1;
  result->main_generation = ctx->main_generation;
  result->match_id = ctx->match_id;
  result->question_id = ctx->round_question_id;
  result->correct_choice = ctx->round_correct_choice[0];
  result->old_main_id = result->new_main_id = ctx->main_user_id;
  result->winner_user_id = -1;
  result->new_match_state = MATCH_STATE_ROUND_ANNOUNCING;
  result->delta_count = ctx->player_count;

  bool correct[MAX_MATCH_PLAYERS] = {false};
  int64_t successor = -1;
  uint64_t earliest = UINT64_MAX;
  for (int i = 0; i < ctx->player_count; ++i) {
    const MatchPlayer *player = &ctx->players[i];
    if (player->score_units < 0) return -1;
    PlayerRoundDelta *delta = &result->player_deltas[i];
    delta->user_id = player->user_id;
    delta->old_score_units = delta->new_score_units = player->score_units;
    delta->old_status = delta->new_status = player->status;
    delta->old_role = delta->new_role = player->role;
    delta->skip_remaining = player->skip_count;
    if (player->status != PLAYER_STATUS_ACTIVE) continue;
    const SelectionAnswerRecord *answer = round_answer(ctx, player->user_id);
    delta->timed_out = !answer && (i != main_index || !ctx->round_skipped);
    correct[i] = answer && answer->is_correct;
    if (i != main_index) {
      if (correct[i]) {
        ++result->sub_correct;
        if (successor < 0 || answer->reception_sequence < earliest) {
          successor = player->user_id;
          earliest = answer->reception_sequence;
        }
      } else ++result->sub_wrong;
    }
  }
  result->main_timeout = result->player_deltas[main_index].timed_out;
  bool skipped = ctx->round_skipped;
  bool main_correct = correct[main_index];
  bool main_eliminated = !main_correct && !skipped;
  result->outcome = skipped ? ROUND_OUTCOME_MAIN_SKIPPED :
                    main_correct ? ROUND_OUTCOME_MAIN_CORRECT : ROUND_OUTCOME_MAIN_WRONG;
  int wrong_bonus = 10 * result->sub_wrong;
  int32_t points = ctx->players[main_index].score_units;
  int32_t deduction = skipped ? points / 2 : points;
  if (!main_correct) result->pool = (int64_t)deduction + wrong_bonus;
  if (main_eliminated) result->new_main_id = successor;
  result->pending_end = result->sub_correct == 0 ||
                        (main_eliminated && result->sub_correct == 1);
  if (result->pending_end) result->winner_user_id = result->new_main_id;
  if (!main_eliminated && result->cycle_round == 20) result->pending_end = true;
  int64_t sub_bonus = 10;
  if (!main_correct && result->sub_correct) {
    sub_bonus += result->pool / result->sub_correct;
    result->discarded = (int)(result->pool % result->sub_correct);
  }
  for (int i = 0; i < ctx->player_count; ++i) {
    PlayerRoundDelta *delta = &result->player_deltas[i];
    int64_t next = delta->old_score_units;
    if (i == main_index) {
      next = main_correct ? next + 10 + wrong_bonus : next - deduction;
      if (skipped) delta->skip_remaining = 0;
    } else if (correct[i]) next += sub_bonus;
    if (delta->old_status == PLAYER_STATUS_ACTIVE &&
        (i == main_index ? main_eliminated : !correct[i])) {
      delta->new_status = PLAYER_STATUS_ELIMINATED;
      delta->new_role = ROLE_NONE;
      delta->skip_remaining = 0;
    }
    if (next > INT32_MAX) return -1;
    delta->new_score_units = (int32_t)next;
    delta->score_delta_units = delta->new_score_units - delta->old_score_units;
  }
  return 0;
}

int match_apply_evaluation(MatchContext *ctx, const RoundEvaluationResult *eval) {
  if (!ctx || !eval || !ctx->round_closed || ctx->round_evaluated ||
      ctx->state != MATCH_STATE_ROUND_EVALUATING ||
      eval->round_id != ctx->current_round || eval->match_id != ctx->match_id)
    return -1;
  ++ctx->rounds_completed;
  ++ctx->cycle_completed;
  ctx->round_evaluated = true;

  /* Cập nhật thông tin trận đấu */
  ctx->state = eval->new_match_state;
  ctx->main_user_id = eval->outcome == ROUND_OUTCOME_MAIN_WRONG ? -1 : eval->new_main_id;
  ctx->pending_main_id = eval->new_main_id;
  ctx->pending_winner_id = eval->winner_user_id;
  ctx->pending_end = eval->pending_end;
  if (eval->pending_end) {
    if (eval->outcome == ROUND_OUTCOME_MAIN_WRONG)
      ctx->finish_reason = eval->new_main_id > 0 ? "SOLE_CORRECT_SUB" : "ALL_WRONG";
    else if (eval->sub_correct == 0)
      ctx->finish_reason = eval->outcome == ROUND_OUTCOME_MAIN_SKIPPED ?
                           "MAIN_SKIPPED_LAST_SUB" : "MAIN_CORRECT_LAST_SUB";
    else ctx->finish_reason = "MAIN_CYCLE_COMPLETED";
  }

  /* Cập nhật điểm, vai trò và trạng thái cho từng người chơi */
  for (int d = 0; d < eval->delta_count; d++) {
    int64_t uid = eval->player_deltas[d].user_id;
    for (int p = 0; p < ctx->player_count; p++) {
      if (ctx->players[p].user_id == uid) {
        ctx->players[p].score_units = eval->player_deltas[d].new_score_units;
        if (eval->player_deltas[d].old_status == PLAYER_STATUS_ACTIVE &&
            eval->player_deltas[d].new_status == PLAYER_STATUS_ELIMINATED)
          ctx->players[p].eliminated_round = ctx->current_round;
        ctx->players[p].status = eval->player_deltas[d].new_status;
        ctx->players[p].skip_count = eval->player_deltas[d].skip_remaining;
        ctx->players[p].role = eval->player_deltas[d].new_role;
        break;
      }
    }
  }

  return 0;
}

int match_evaluate_and_commit_round(MatchContext *ctx, RoundEvaluationResult *out_eval) {
  if (!ctx)
    return -1;

  /* 1. Kiểm tra điều kiện: chỉ chấm khi lượt đã chốt (round_closed) */
  if (!ctx->round_closed) {
    return -2; /* Lượt chưa chốt, không được chấm */
  }

  /* 2. Bảo đảm mỗi lượt CHỈ ĐƯỢC CHẤM MỘT LẦN DUY NHẤT */
  if (ctx->round_evaluated) {
    return -3; /* Lượt này đã chấm rồi, từ chối chấm đúp */
  }

  /* 3. Tính toán trước (evaluation trên bản copy kết quả) */
  RoundEvaluationResult local_eval;
  int eval_rc = match_evaluate_round_pure(ctx, &local_eval);
  if (eval_rc != 0) {
    return -4; /* Lỗi khi phân tích lượt */
  }

  if (match_apply_evaluation(ctx, &local_eval) != 0) return -4;

  /* Đánh dấu đã chấm xong lượt này */
  ctx->round_evaluated = true;

  if (out_eval) {
    *out_eval = local_eval;
  }

  return 0;
}

int match_build_round_result(const RoundEvaluationResult *eval, char *out_buf,
                             size_t out_size) {
  if (!eval || !out_buf || out_size == 0)
    return -1;

  const char *outcome_str = "MAIN_WRONG";
  if (eval->outcome == ROUND_OUTCOME_MAIN_CORRECT)
    outcome_str = "MAIN_CORRECT";
  else if (eval->outcome == ROUND_OUTCOME_MAIN_SKIPPED)
    outcome_str = "MAIN_SKIPPED";

  int written = snprintf(
      out_buf, out_size,
      "{\"type\":\"ROUND_RESULT\",\"round_id\":%d,\"payload\":{\"outcome\":"
      "\"%s\",\"winner_user_id\":%ld,\"new_main_id\":%ld,\"match_state\":%d,"
      "\"match_id\":%" PRId64 ",\"question_id\":%" PRId64 ",\"announcement_seconds\":5,"
      "\"correct_choice\":\"%c\",\"pool\":%" PRId64 ",\"discarded\":%d,"
      "\"sub_correct\":%d,\"sub_wrong\":%d,\"main_timeout\":%s,\"pending_end\":%s,\"active_count\":%d,\"successor_skip_remaining\":%d,\"total_rounds\":%d,\"cycle_round\":%d,\"main_generation\":%" PRIu64 ",\"deltas\":[",
      eval->round_id, outcome_str, (long)eval->winner_user_id,
      (long)eval->new_main_id, (int)eval->new_match_state, eval->match_id,
      eval->question_id, eval->correct_choice >= 'A' && eval->correct_choice <= 'D' ?
                         eval->correct_choice : '?',
      eval->pool, eval->discarded, eval->sub_correct,
      eval->sub_wrong, eval->main_timeout ? "true" : "false", eval->pending_end ? "true" : "false",
      eval->sub_correct + (eval->outcome != ROUND_OUTCOME_MAIN_WRONG),
      eval->new_main_id > 0 && eval->new_main_id != eval->old_main_id,
      eval->round_id, eval->cycle_round, eval->main_generation);

  if (written < 0 || (size_t)written >= out_size)
    return -1;

  for (int i = 0; i < eval->delta_count; i++) {
    const PlayerRoundDelta *d = &eval->player_deltas[i];
    int n = snprintf(
        out_buf + written, out_size - written,
        "%s{\"user_id\":%ld,\"old_score\":%d,\"timeout\":%s,\"score_delta\":%d,\"new_score\":%d,\"status\":%d,"
        "\"role\":%d,\"skip_remaining\":%d,\"bring_home\":%s}",
        (i > 0 ? "," : ""), (long)d->user_id, (int)d->old_score_units,
        d->timed_out ? "true" : "false", (int)d->score_delta_units,
        (int)d->new_score_units, (int)d->new_status, (int)d->new_role,
        d->skip_remaining, d->new_status == PLAYER_STATUS_ELIMINATED ? "0" : "null");

    if (n < 0 || (size_t)(written + n) >= out_size)
      return -1;
    written += n;
  }

  int closing = snprintf(out_buf + written, out_size - written, "]}}\n");
  if (closing < 0 || (size_t)(written + closing) >= out_size)
    return -1;
  written += closing;

  return written;
}

/* =========================================================================
 * P8.5 — Cài đặt điều kiện kết thúc trận và GAME_FINISHED
 * ========================================================================= */

bool match_is_game_finished(const MatchContext *ctx, MatchEndReason *out_reason) {
  if (!ctx)
    return false;

  if (ctx->state != MATCH_STATE_ENDED)
    return false;

  if (ctx->winner_user_id > 0) {
    if (out_reason)
      *out_reason = END_REASON_WINNER;
    return true;
  }

  /* Trận kết thúc nhưng không có winner (tất cả đều sai) */
  if (out_reason)
    *out_reason = END_REASON_ALL_WRONG;
  return true;
}

const char *match_terminal_reason(const MatchContext *ctx) {
  return ctx->pending_end ? ctx->finish_reason : NULL;
}

void match_final_placements(const MatchContext *ctx, MatchPlacement *placements) {
  for (int i = 0; i < ctx->player_count; ++i) {
    const MatchPlayer *p = &ctx->players[i];
    placements[i].bring_home = p->status == PLAYER_STATUS_ACTIVE ? p->score_units : 0;
    placements[i].rank = placements[i].bring_home > 0 ? 1 : 0;
  }
  for (int i = 0; i < ctx->player_count; ++i) {
    if (!placements[i].rank) continue;
    for (int j = 0; j < ctx->player_count; ++j)
      if (placements[j].bring_home > placements[i].bring_home) ++placements[i].rank;
  }
}

int match_build_game_finished(const MatchContext *ctx, char *out, size_t cap) {
  if (!ctx || !out || cap == 0) return -1;
  const char *reason = ctx->finish_reason ? ctx->finish_reason :
      (ctx->winner_user_id > 0 ? "WINNER" : "ALL_WRONG");
  MatchPlacement results[MAX_MATCH_PLAYERS];
  match_final_placements(ctx, results);
  int order[MAX_MATCH_PLAYERS], count = 0;
  const char *winner_name = "";
  for (int i = 0; i < ctx->player_count; ++i) {
    if (ctx->players[i].user_id == ctx->winner_user_id) winner_name = ctx->players[i].username;
    if (!results[i].rank) continue;
    int j = count++;
    while (j && results[order[j-1]].rank > results[i].rank) {
      order[j] = order[j-1];
      --j;
    }
    order[j] = i;
  }
  char name[USERNAME_MAX_LEN * 6 + 1];
  if (!json_escape(winner_name, name, sizeof(name))) return -1;
  int used = snprintf(out, cap,
      "{\"type\":\"GAME_FINISHED\",\"match_id\":%" PRId64 ",\"payload\":{\"reason\":\"%s\","
      "\"winner_user_id\":%" PRId64 ",\"winner_username\":\"%s\",\"total_rounds\":%d,"
      "\"cycle_rounds\":%d,\"main_generation\":%" PRIu64 ",\"final_scores\":[",
      ctx->match_id, reason, ctx->winner_user_id, name, ctx->rounds_completed,
      ctx->cycle_completed, ctx->main_generation);
  if (used < 0 || (size_t)used >= cap) return -1;
  for (int i = 0; i < count; ++i) {
    int j = order[i];
    const MatchPlayer *p = &ctx->players[j];
    if (!json_escape(p->username, name, sizeof(name))) return -1;
    int n = snprintf(out + used, cap - (size_t)used,
        "%s{\"user_id\":%" PRId64 ",\"username\":\"%s\",\"player_number\":%d,\"score\":%" PRId32
        ",\"bring_home\":%" PRId32 ",\"rank\":%d,\"role\":%d,\"status\":%d}",
        i ? "," : "", p->user_id, name, p->player_number, p->score_units,
        results[j].bring_home, results[j].rank, p->role, p->status);
    if (n < 0 || (size_t)n >= cap - (size_t)used) return -1;
    used += n;
  }
  int n = snprintf(out + used, cap - (size_t)used, "]}}\n");
  return n < 0 || (size_t)n >= cap - (size_t)used ? -1 : used + n;
}

/* =========================================================================
 * P9.1 — Cài đặt phát thông báo ROUND_STARTED, ROUND_RESULT và SCORE_UPDATED
 * ========================================================================= */

int match_build_score_updated(const MatchContext *ctx, char *out_buf,
                              size_t out_size) {
  if (!ctx || !out_buf || out_size == 0)
    return -1;

  int written = snprintf(
      out_buf, out_size,
      "{\"type\":\"SCORE_UPDATED\",\"match_id\":%ld,\"payload\":{\"round_id\":"
      "%d,\"scores\":[",
      (long)ctx->match_id, ctx->current_round);

  if (written < 0 || (size_t)written >= out_size)
    return -1;

  int item_count = 0;
  for (int i = 0; i < ctx->player_count; i++) {
    const MatchPlayer *p = &ctx->players[i];
    /* Chỉ gửi thông tin điểm của người chơi trong trận (không bao gồm DISCONNECTED) */
    if (p->status == PLAYER_STATUS_ACTIVE || p->status == PLAYER_STATUS_ELIMINATED) {
      char escaped_name[USERNAME_MAX_LEN * 6 + 1];
      if (!json_escape(p->username, escaped_name, sizeof(escaped_name))) return -1;
      int n = snprintf(
          out_buf + written, out_size - written,
          "%s{\"user_id\":%ld,\"username\":\"%s\",\"score\":%d,\"status\":%d,"
          "\"role\":%d}",
          (item_count > 0 ? "," : ""), (long)p->user_id, escaped_name,
          (int)p->score_units, (int)p->status, (int)p->role);

      if (n < 0 || (size_t)(written + n) >= out_size)
        return -1;
      written += n;
      item_count++;
    }
  }

  int closing = snprintf(out_buf + written, out_size - written, "]}}\n");
  if (closing < 0 || (size_t)(written + closing) >= out_size)
    return -1;
  written += closing;

  return written;
}

int match_get_active_player_sockets(const MatchContext *ctx, bool allow_eliminated,
                                    int *out_sockets, int max_sockets) {
  if (!ctx || !out_sockets || max_sockets <= 0)
    return 0;

  int count = 0;
  for (int i = 0; i < ctx->player_count && count < max_sockets; i++) {
    const MatchPlayer *p = &ctx->players[i];
    if (p->socket_fd < 0)
      continue;

    bool eligible = false;
    if (p->status == PLAYER_STATUS_ACTIVE) {
      eligible = true;
    } else if (allow_eliminated && p->status == PLAYER_STATUS_ELIMINATED) {
      eligible = true;
    }

    if (eligible) {
      out_sockets[count++] = p->socket_fd;
    }
  }

  return count;
}

int match_broadcast_message_safe(const int *sockets, int socket_count,
                                 const char *message, size_t message_len,
                                 int timeout_ms, int *out_failed_sockets,
                                 int max_failed) {
  if (!sockets || socket_count <= 0 || !message || message_len == 0)
    return 0;

  int success_count = 0;
  int failed_count = 0;

  for (int i = 0; i < socket_count; i++) {
    int s = sockets[i];
    if (s < 0)
      continue;

    /* Cài đặt SO_SNDTIMEO để một client gửi chậm/treo không chặn vô hạn luồng phục vụ */
    if (timeout_ms > 0) {
#ifdef _WIN32
      DWORD tv = (DWORD)timeout_ms;
      setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (const char *)&tv, sizeof(tv));
#else
      struct timeval tv;
      tv.tv_sec = timeout_ms / 1000;
      tv.tv_usec = (timeout_ms % 1000) * 1000;
      setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
#endif
    }

    NetStatus st = net_send_all((socket_t)s, message, message_len);
    if (st == NET_STATUS_OK) {
      success_count++;
    } else {
      if (out_failed_sockets && failed_count < max_failed) {
        out_failed_sockets[failed_count++] = s;
      }
    }
  }

  return success_count;
}
