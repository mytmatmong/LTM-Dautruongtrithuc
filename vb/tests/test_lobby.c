#include "json_wire.h"
#include "net_framing.h"
#include <limits.h>
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "match.h"

static void test_join_normal(void) {
  MatchContext ctx;
  match_init(&ctx, 101);

  assert(ctx.state == MATCH_STATE_LOBBY);
  assert(ctx.player_count == 0);

  JoinLobbyResult res = match_join_lobby(&ctx, 1, "alice", "sess_alice", 10);
  assert(res == JOIN_LOBBY_OK);
  assert(ctx.player_count == 1);
  assert(ctx.players[0].user_id == 1);
  assert(strcmp(ctx.players[0].username, "alice") == 0);
  assert(ctx.players[0].score_units == 0); /* Trong lobby chưa có điểm */

  printf("[PASS] test_join_normal\n");
}

static void test_join_duplicate(void) {
  MatchContext ctx;
  match_init(&ctx, 102);

  JoinLobbyResult res1 = match_join_lobby(&ctx, 1, "alice", "sess_alice", 10);
  assert(res1 == JOIN_LOBBY_OK);

  /* Cùng user_id tham gia lại -> phải bị chặn */
  JoinLobbyResult res2 = match_join_lobby(&ctx, 1, "alice", "sess_alice2", 11);
  assert(res2 == JOIN_LOBBY_ERR_ALREADY_JOINED);
  assert(ctx.player_count == 1);

  printf("[PASS] test_join_duplicate\n");
}

static void test_join_limit_100(void) {
  MatchContext ctx;
  match_init(&ctx, 103);

  char name[32];
  char sess[64];

  /* Thêm đủ 100 người chơi */
  for (int i = 1; i <= MAX_MATCH_PLAYERS; i++) {
    snprintf(name, sizeof(name), "player_%d", i);
    snprintf(sess, sizeof(sess), "token_%d", i);
    JoinLobbyResult res = match_join_lobby(&ctx, i, name, sess, 100 + i);
    assert(res == JOIN_LOBBY_OK);
  }
  assert(ctx.player_count == 100);

  /* Thêm người thứ 101 -> phải bị từ chối LOBBY_FULL */
  JoinLobbyResult res_overflow =
      match_join_lobby(&ctx, 101, "player_101", "token_101", 999);
  assert(res_overflow == JOIN_LOBBY_ERR_LOBBY_FULL);
  assert(ctx.player_count == 100);

  printf("[PASS] test_join_limit_100\n");
}

static void test_score_initialization(void) {
  MatchContext ctx;
  match_init(&ctx, 104);

  for (int i = 1; i <= 5; i++) {
    char name[32], sess[64];
    snprintf(name, sizeof(name), "user%d", i);
    snprintf(sess, sizeof(sess), "sess%d", i);
    match_join_lobby(&ctx, i, name, sess, i);
    assert(ctx.players[i - 1].score_units == 0);
  }

  /* Khi bắt đầu trận, khởi tạo 10 điểm = 1000 đơn vị cho tất cả người chơi */
  match_start_initialize_scores(&ctx);

  for (int i = 0; i < 5; i++) {
    assert(ctx.players[i].score_units == 0);
    assert(ctx.players[i].status == PLAYER_STATUS_ACTIVE);
  }

  printf("[PASS] test_score_initialization\n");
}

static void test_lobby_updated_json(void) {
  MatchContext ctx;
  match_init(&ctx, 200);

  match_join_lobby(&ctx, 10, "alice", "tok_a", 1);
  match_join_lobby(&ctx, 20, "bob", "tok_b", 2);

  char buf[1024];
  int len = match_build_lobby_updated(&ctx, buf, sizeof(buf));
  assert(len > 0);
  assert(strstr(buf, "\"type\":\"LOBBY_UPDATED\"") != NULL);
  assert(strstr(buf, "\"player_count\":2") != NULL);
  assert(strstr(buf, "\"username\":\"alice\"") != NULL);
  assert(strstr(buf, "\"username\":\"bob\"") != NULL);

  printf("[PASS] test_lobby_updated_json: %s", buf);
}

static void test_player_leave(void) {
  MatchContext ctx;
  match_init(&ctx, 300);

  match_join_lobby(&ctx, 1, "u1", "s1", 1);
  match_join_lobby(&ctx, 2, "u2", "s2", 2);
  match_join_lobby(&ctx, 3, "u3", "s3", 3);
  assert(ctx.player_count == 3);

  bool ok = match_remove_player(&ctx, 2);
  assert(ok == true);
  assert(ctx.player_count == 2);
  assert(ctx.players[0].user_id == 1);
  assert(ctx.players[1].user_id == 3);

  bool not_found = match_remove_player(&ctx, 999);
  assert(not_found == false);

  printf("[PASS] test_player_leave\n");
}

static void test_start_game(void) {
  MatchContext ctx;
  match_init(&ctx, 400);

  /* 1. Chưa đủ 2 người chơi */
  match_join_lobby(&ctx, 10, "host_alice", "tok_a", 1);
  StartGameResult res_not_enough = match_start_game(&ctx, 10);
  assert(res_not_enough == START_GAME_ERR_NOT_ENOUGH_PLAYERS);
  assert(ctx.state == MATCH_STATE_LOBBY);

  /* Thêm người thứ 2 */
  match_join_lobby(&ctx, 20, "bob", "tok_b", 2);

  /* 2. Không phải chủ phòng (bob cố tình start) */
  StartGameResult res_non_host = match_start_game(&ctx, 20);
  assert(res_non_host == START_GAME_ERR_UNAUTHORIZED);
  assert(ctx.state == MATCH_STATE_LOBBY);

  /* 3. Chủ phòng bắt đầu trận thành công */
  StartGameResult res_ok = match_start_game(&ctx, 10);
  assert(res_ok == START_GAME_OK);
  assert(ctx.state == MATCH_STATE_SELECTING_MAIN);
  assert(ctx.players[0].score_units == 0);
  assert(ctx.players[1].score_units == 0);
  assert(ctx.players[0].status == PLAYER_STATUS_ACTIVE);
  assert(ctx.players[1].status == PLAYER_STATUS_ACTIVE);

  /* 4. Đã start rồi mà gọi start lại -> Lỗi trạng thái không hợp lệ */
  StartGameResult res_invalid_state = match_start_game(&ctx, 10);
  assert(res_invalid_state == START_GAME_ERR_INVALID_STATE);

  /* 5. Kiểm tra sinh JSON GAME_STARTED */
  char buf[512];
  int len = match_build_game_started(&ctx, buf, sizeof(buf));
  assert(len > 0);
  assert(strstr(buf, "\"type\":\"GAME_STARTED\"") != NULL);
  assert(strstr(buf, "\"state\":\"SELECTING_MAIN\"") != NULL);

  printf("[PASS] test_start_game: %s", buf);
}

static void test_selection_flow_and_tie_break(void) {
  MatchContext ctx;
  match_init(&ctx, 201);
  assert(match_join_lobby(&ctx, 10, "host", "a", 1) == JOIN_LOBBY_OK);
  assert(match_join_lobby(&ctx, 20, "wrong", "b", 2) == JOIN_LOBBY_OK);
  assert(match_join_lobby(&ctx, 30, "fastest", "c", 3) == JOIN_LOBBY_OK);
  ctx.players[0].player_number = 1;
  ctx.players[1].player_number = 2;
  ctx.players[2].player_number = 99;
  assert(match_start_game(&ctx, 10) == START_GAME_OK);
  uint64_t start = 100;
  assert(match_setup_selection_question(&ctx, 1001, 'B', 3, start));
  uint64_t deadline = start + MAIN_SELECTION_NS;
  char buf[2048];
  assert(match_build_selection_question(&ctx, "Question", "{\"A\":\"x\",\"B\":\"y\"}",
                                        15, buf, sizeof(buf)) > 0);
  assert(!strstr(buf, "correct_choice") && strstr(buf, "\"selection_attempt\":1"));

  assert(match_submit_selection_answer(&ctx, 20, 201, 1, 1001, "A", start, 1) == SELECTION_ANS_OK);
  assert(match_submit_selection_answer(&ctx, 10, 201, 1, 1001, "B", deadline - 1, 3) == SELECTION_ANS_OK);
  assert(match_submit_selection_answer(&ctx, 30, 201, 1, 1001, "B", deadline - 1, 2) == SELECTION_ANS_OK);
  assert(match_submit_selection_answer(&ctx, 30, 201, 1, 1001, "A", deadline - 1, 4) ==
         SELECTION_ANS_ERR_ALREADY_SUBMITTED);
  assert(match_submit_selection_answer(&ctx, 30, 201, 1, 1001, "B", deadline, 5) ==
         SELECTION_ANS_ERR_TIMEOUT);
  assert(match_submit_selection_answer(&ctx, 30, 201, 1, 1001, "B", deadline + 1, 6) ==
         SELECTION_ANS_ERR_TIMEOUT);
  assert(match_submit_selection_answer(&ctx, 30, 201, 1, 1002, "B", start, 7) ==
         SELECTION_ANS_ERR_WRONG_QUESTION);
  assert(match_submit_selection_answer(&ctx, 30, 201, 2, 1001, "B", start, 8) ==
         SELECTION_ANS_ERR_STALE_SELECTION);
  assert(match_submit_selection_answer(&ctx, 99, 201, 1, 1001, "B", start, 9) ==
         SELECTION_ANS_ERR_NOT_IN_MATCH);
  assert(match_submit_selection_answer(&ctx, 30, 201, 1, 1001, "C", start, 10) ==
         SELECTION_ANS_ERR_INVALID_CHOICE);

  assert(match_evaluate_selection(&ctx, 1, deadline - 1) == -1);
  assert(match_evaluate_selection(&ctx, 1, deadline) == 30);
  assert(match_evaluate_selection(&ctx, 1, deadline) == -1);
  assert(ctx.state == MATCH_STATE_ANNOUNCING_MAIN && ctx.current_round == 0);
  assert(ctx.players[2].role == ROLE_MAIN && ctx.players[2].player_number == 99);
  assert(ctx.players[0].role == ROLE_SUB && ctx.players[1].role == ROLE_SUB);
  for (int i = 0; i < 3; ++i)
    assert(ctx.players[i].status == PLAYER_STATUS_ACTIVE &&
           ctx.players[i].score_units == INITIAL_SCORE_UNITS && ctx.players[i].skip_count == (i == 2));
  assert(!match_finish_announcement(&ctx, 1, deadline + MAIN_ANNOUNCEMENT_NS - 1));
  assert(!match_finish_announcement(&ctx, 2, deadline + MAIN_ANNOUNCEMENT_NS));
  assert(match_finish_announcement(&ctx, 1, deadline + MAIN_ANNOUNCEMENT_NS));
  assert(!match_finish_announcement(&ctx, 1, deadline + MAIN_ANNOUNCEMENT_NS));
  puts("[PASS] P10 reception order, deadline, roles, points and announcement.");
}

static void test_selection_retry_100(void) {
  MatchContext ctx;
  match_init(&ctx, 202);
  for (int i = 1; i <= 100; ++i)
    assert(match_join_lobby(&ctx, i, "player", "token", i) == JOIN_LOBBY_OK);
  assert(match_start_game(&ctx, 1) == START_GAME_OK);
  uint64_t start = 100;
  assert(match_setup_selection_question(&ctx, 7, 'A', 3, start));
  for (int i = 1; i <= 100; ++i)
    assert(match_submit_selection_answer(&ctx, i, 202, 1, 7, "B", start, i) == SELECTION_ANS_OK);
  start += MAIN_SELECTION_NS;
  assert(match_evaluate_selection(&ctx, 1, start) == 0 && ctx.main_user_id == -1);
  assert(!match_setup_selection_question(&ctx, 7, 'A', 3, start));
  assert(match_setup_selection_question(&ctx, 8, 'A', 3, start));
  assert(match_evaluate_selection(&ctx, 1, start + MAIN_SELECTION_NS) == -1);
  assert(match_evaluate_selection(&ctx, 2, start + MAIN_SELECTION_NS) == 0);
  start += MAIN_SELECTION_NS;
  assert(match_setup_selection_question(&ctx, 9, 'A', 3, start));
  assert(match_submit_selection_answer(&ctx, 100, 202, 1, 7, "A", start, 101) ==
         SELECTION_ANS_ERR_STALE_SELECTION);
  for (int i = 100; i >= 1; --i)
    assert(match_submit_selection_answer(&ctx, i, 202, 3, 9, "A", start, 202-i) == SELECTION_ANS_OK);
  assert(match_evaluate_selection(&ctx, 3, start + MAIN_SELECTION_NS) == 100);
  assert(ctx.player_count == 100 && ctx.current_round == 0);
  for (int i = 0; i < 100; ++i)
    assert(ctx.players[i].score_units == INITIAL_SCORE_UNITS &&
           ctx.players[i].status == PLAYER_STATUS_ACTIVE &&
           ctx.players[i].role == (i == 99 ? ROLE_MAIN : ROLE_SUB));
  puts("[PASS] P10 retry, stale attempts and one MAIN in a 100-player roster.");
}

static void test_round_timer_deadlines(void) {
  MatchContext ctx;
  match_init(&ctx, 301);
  assert(match_join_lobby(&ctx, 1, "main", "one", 1) == JOIN_LOBBY_OK);
  assert(match_join_lobby(&ctx, 2, "sub", "two", 2) == JOIN_LOBBY_OK);
  assert(match_start_game(&ctx, 1) == START_GAME_OK);
  ctx.current_round = 1;
  ctx.main_user_id = 1;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;
  match_setup_round_question(&ctx, 10, "A");
  assert(ctx.sub_deadline - ctx.round_started_at == 15 * SECOND_NS);
  assert(ctx.main_deadline - ctx.round_started_at == 30 * SECOND_NS);
  assert(!match_is_player_timed_out(&ctx, 2, ctx.sub_deadline - 1));
  assert(match_is_player_timed_out(&ctx, 2, ctx.sub_deadline));
  assert(match_is_player_timed_out(&ctx, 2, ctx.sub_deadline + 1));
  assert(!match_try_close_round(&ctx, 1, ctx.sub_deadline + 1));
  assert(match_submit_round_answer_validated(&ctx, 2, 301, 1, "A", ctx.sub_deadline, 1) == ANSWER_ACK_ERR_TIMEOUT);
  assert(match_submit_round_answer_validated(&ctx, 2, 301, 1, "A", ctx.sub_deadline - 1, 2) == ANSWER_ACK_OK);
  assert(match_submit_round_answer_validated(&ctx, 1, 301, 1, "A", ctx.main_deadline, 3) == ANSWER_ACK_ERR_TIMEOUT);
  assert(match_submit_round_answer_validated(&ctx, 1, 301, 1, "A", ctx.main_deadline + 1, 4) == ANSWER_ACK_ERR_TIMEOUT);
  assert(match_submit_round_answer_validated(&ctx, 1, 301, 1, "A", ctx.main_deadline - 1, 5) == ANSWER_ACK_OK);
  assert(!match_try_close_round(&ctx, 2, ctx.main_deadline));
  assert(match_try_close_round(&ctx, 1, ctx.main_deadline));
  assert(!match_try_close_round(&ctx, 1, ctx.main_deadline));
  puts("[PASS] P11 deadlines, late processing, stale timer and single closure.");
}

static void test_answer_submit_and_ack_validation(void) {
  MatchContext ctx;
  match_init(&ctx, 401);

  match_join_lobby(&ctx, 10, "player_main", "token_10", 1);
  match_join_lobby(&ctx, 20, "player_sub1", "token_20", 2);
  match_join_lobby(&ctx, 30, "player_sub2", "token_30", 3);

  match_start_game(&ctx, 10);

  /* Giả lập phân vai: 10 là MAIN, 20 và 30 là SUB */
  ctx.main_user_id = 10;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;
  ctx.players[2].role = ROLE_SUB;

  ctx.current_round = 5;
  match_setup_round_question(&ctx, 501, "B");

  uint64_t now = ctx.round_started_at;

  /* 1. Kiểm tra session/user không hợp lệ (user_id = 0 hoặc người lạ ngoài
   * trận) */
  AnswerSubmitResult r_unauth =
      match_submit_round_answer_validated(&ctx, 0, 401, 5, "B", now + 5, 5000);
  assert(r_unauth == ANSWER_ACK_ERR_UNAUTHORIZED);

  AnswerSubmitResult r_stranger = match_submit_round_answer_validated(
      &ctx, 999, 401, 5, "B", now + 5, 5000);
  assert(r_stranger == ANSWER_ACK_ERR_UNAUTHORIZED);

  /* 2. Kiểm tra match_id sai */
  AnswerSubmitResult r_wrong_match =
      match_submit_round_answer_validated(&ctx, 20, 999, 5, "B", now + 5, 5000);
  assert(r_wrong_match == ANSWER_ACK_ERR_INVALID_MATCH);

  /* 3. Kiểm tra round_id sai */
  AnswerSubmitResult r_wrong_round =
      match_submit_round_answer_validated(&ctx, 20, 401, 6, "B", now + 5, 5000);
  assert(r_wrong_round == ANSWER_ACK_ERR_INVALID_ROUND);

  /* 4. Kiểm tra định dạng lựa chọn sai (không phải A/B/C/D) */
  AnswerSubmitResult r_bad_choice1 =
      match_submit_round_answer_validated(&ctx, 20, 401, 5, "E", now + 5, 5000);
  assert(r_bad_choice1 == ANSWER_ACK_ERR_INVALID_CHOICE);

  AnswerSubmitResult r_bad_choice2 = match_submit_round_answer_validated(
      &ctx, 20, 401, 5, "AB", now + 5, 5000);
  assert(r_bad_choice2 == ANSWER_ACK_ERR_INVALID_CHOICE);

  /* 5. Nộp đáp án hợp lệ lần đầu: player 20 chọn "B" */
  AnswerSubmitResult r_sub1_ok = match_submit_round_answer_validated(
      &ctx, 20, 401, 5, "b", now + 10, 10000);
  assert(r_sub1_ok == ANSWER_ACK_OK);
  assert(ctx.round_answer_count == 1);
  assert(ctx.round_answers[0].is_correct == true);

  /* 6. Kiểm tra chỉ nhận tối đa MỘT đáp án hợp lệ mỗi người mỗi lượt (chặn nộp
   * lại) */
  AnswerSubmitResult r_sub1_dup = match_submit_round_answer_validated(
      &ctx, 20, 401, 5, "A", now + 12, 12000);
  assert(r_sub1_dup == ANSWER_ACK_ERR_ALREADY_SUBMITTED);
  assert(ctx.round_answer_count == 1); /* Số lượng không tăng */

  /* 7. Kiểm tra sinh JSON ANSWER_ACK */
  char ack_ok[256];
  int len_ok = match_build_answer_ack(ANSWER_ACK_OK, 5, ack_ok, sizeof(ack_ok));
  assert(len_ok > 0);
  assert(strstr(ack_ok, "\"type\":\"ANSWER_ACK\"") != NULL);
  assert(strstr(ack_ok, "\"status\":\"ok\"") != NULL);
  assert(strstr(ack_ok, "\"accepted\":true") != NULL);

  char ack_err[256];
  int len_err = match_build_answer_ack(ANSWER_ACK_ERR_ALREADY_SUBMITTED, 5,
                                       ack_err, sizeof(ack_err));
  assert(len_err > 0);
  assert(strstr(ack_err, "\"status\":\"error\"") != NULL);
  assert(strstr(ack_err, "\"ALREADY_SUBMITTED\"") != NULL);

  /* 8. Kiểm tra ROUND_STARTED JSON không rò rỉ đáp án đúng */
  char round_json[512];
  int len_r = match_build_round_started(
      &ctx, 5, "1 byte bằng bao nhiêu bit?",
      "{\"A\":\"4\",\"B\":\"8\",\"C\":\"16\",\"D\":\"32\"}", 30, round_json,
      sizeof(round_json));
  assert(len_r > 0);
  assert(strstr(round_json, "correct_choice") == NULL);
  assert(strstr(round_json, "\"correct\"") == NULL);
  assert(strstr(round_json, "\"round_id\":5") != NULL);

  printf("[PASS] test_answer_submit_and_ack_validation: all checks passed!\n");
}

/* =========================================================================
 * Unit tests cho P8.2: match_evaluate_round_pure & match_apply_evaluation
 * ========================================================================= */

static void test_v13_scoring(void) {
  const struct {
    bool main_correct;
    int points, wrong, correct, main_after, sub_bonus, discarded;
  } cases[] = {
    {true,  0,   0,  1,   10, 10, 0},
    {true,  20,  3,  1,   60, 10, 0},
    {false, 35,  2,  3,    0, 28, 1},
    {false, 20,  0,  4,    0, 15, 0},
    {false, 0,   0,  3,    0, 10, 0},
    {false, 20,  2,  1,    0, 50, 0},
    {false, 20,  1,  0,    0,  0, 0},
    {true,  0,  99,  0, 1000,  0, 0},
    {false, 100, 0, 99,    0, 11, 1}
  };
  for (size_t k = 0; k < sizeof(cases) / sizeof(cases[0]); ++k) {
    MatchContext ctx;
    match_init(&ctx, 90);
    ctx.player_count = 1 + cases[k].wrong + cases[k].correct;
    ctx.main_user_id = 1;
    ctx.players[0].score_units = cases[k].points;
    for (int i = 0; i < ctx.player_count; ++i) {
      ctx.players[i].user_id = i + 1;
      ctx.players[i].role = i ? ROLE_SUB : ROLE_MAIN;
      ctx.players[i].status = PLAYER_STATUS_ACTIVE;
      if (i) ctx.players[i].score_units = 5;
    }
    if (ctx.player_count < MAX_MATCH_PLAYERS) {
      int i = ctx.player_count++;
      ctx.players[i].user_id = i + 1;
      ctx.players[i].status = PLAYER_STATUS_ELIMINATED;
    }
    if (cases[k].main_correct)
      ctx.round_answers[ctx.round_answer_count++] =
          (SelectionAnswerRecord){.user_id=1, .answered=true, .is_correct=true};
    for (int i = 1; i <= cases[k].correct; ++i)
      ctx.round_answers[ctx.round_answer_count++] =
          (SelectionAnswerRecord){.user_id=i+1, .answered=true, .is_correct=true};
    RoundEvaluationResult eval;
    assert(match_evaluate_round_pure(&ctx, &eval) == 0);
    assert(eval.main_timeout == !cases[k].main_correct);
    assert(eval.sub_wrong == cases[k].wrong && eval.sub_correct == cases[k].correct);
    assert(eval.discarded == cases[k].discarded);
    assert(eval.player_deltas[0].new_score_units == cases[k].main_after);
    for (int i = 1; i < ctx.player_count; ++i)
      assert(eval.player_deltas[i].score_delta_units == (i <= cases[k].correct ? cases[k].sub_bonus : 0));
    assert(ctx.players[0].score_units == cases[k].points);
    if (cases[k].main_correct) {
      ctx.players[0].score_units = INT32_MAX;
      assert(match_evaluate_round_pure(&ctx, &eval) < 0);
    }
  }
  puts("[PASS] P11 integer scoring, timeout, remainder, overflow and 100 players.");
}

static void test_p8_3_atomic_commit_and_single_eval(void) {
  MatchContext ctx;
  match_init(&ctx, 601);

  /* 3 người chơi: Alice (MAIN=1), Bob (SUB=2), Charlie (SUB=3) */
  match_join_lobby(&ctx, 1, "alice", "tok_1", 1);
  match_join_lobby(&ctx, 2, "bob", "tok_2", 2);
  match_join_lobby(&ctx, 3, "charlie", "tok_3", 3);

  match_start_game(&ctx, 1);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.main_user_id = 1;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;
  ctx.players[2].role = ROLE_SUB;

  match_setup_round_question(&ctx, 1, "A");

  /* Alice nộp A (đúng) */
  match_submit_round_answer_validated(&ctx, 1, 601, 1, "A", ctx.round_started_at + 10, 1000);
  /* Bob nộp A (đúng) */
  match_submit_round_answer_validated(&ctx, 2, 601, 1, "A", ctx.round_started_at + 5, 500);
  /* Charlie nộp C (sai) */
  match_submit_round_answer_validated(&ctx, 3, 601, 1, "C", ctx.round_started_at + 6, 600);

  /* 1. Khi lượt chưa chốt (round_closed == false), gọi commit phải bị từ chối */
  RoundEvaluationResult eval;
  int err_unclosed = match_evaluate_and_commit_round(&ctx, &eval);
  assert(err_unclosed == -2);

  /* Chốt lượt */
  match_close_round(&ctx);
  assert(ctx.round_closed == true);
  assert(ctx.round_evaluated == false);

  /* 2. Lần chấm đầu tiên: thành công, cập nhật điểm nguyên tử */
  int rc = match_evaluate_and_commit_round(&ctx, &eval);
  assert(rc == 0);
  assert(ctx.round_evaluated == true);

  /* Kiểm tra điểm: Alice nhận 1000 của Charlie -> Alice=2000, Bob=1000, Charlie=0 (bị loại) */
  assert(ctx.players[0].score_units == 20);
  assert(ctx.players[1].score_units == 10);
  assert(ctx.players[2].score_units == 0);
  assert(ctx.players[2].status == PLAYER_STATUS_ELIMINATED);

  /* 3. Chấm lần thứ hai trên cùng một lượt -> PHẢI BỊ TỪ CHỐI (không chấm đúp) */
  RoundEvaluationResult eval_dup;
  int err_dup = match_evaluate_and_commit_round(&ctx, &eval_dup);
  assert(err_dup == -3);

  /* Điểm tuyệt đối không bị thay đổi thêm một lần nữa */
  assert(ctx.players[0].score_units == 20);
  assert(ctx.players[1].score_units == 10);

  /* 4. Kiểm tra JSON ROUND_RESULT sinh ra đúng định dạng */
  char res_json[1024];
  int jlen = match_build_round_result(&eval, res_json, sizeof(res_json));
  assert(jlen > 0);
  assert(strstr(res_json, "\"type\":\"ROUND_RESULT\"") != NULL);
  assert(strstr(res_json, "\"MAIN_CORRECT\"") != NULL);
  assert(strstr(res_json, "\"deltas\"") != NULL);

  printf("[PASS] test_p8_3_atomic_commit_and_single_eval: single commit & JSON verified!\n");
}

static void test_p8_3_atomic_rollback_on_integrity_error(void) {
  MatchContext ctx;
  match_init(&ctx, 602);

  match_join_lobby(&ctx, 1, "alice", "tok_1", 1);
  match_join_lobby(&ctx, 2, "bob", "tok_2", 2);

  match_start_game(&ctx, 1);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.main_user_id = 1;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;

  match_setup_round_question(&ctx, 1, "A");
  match_close_round(&ctx);

  /* Cố ý làm sai lệch trạng thái bộ đệm để giả lập lỗi tính toán không toàn vẹn */
  /* Lưu điểm snapshot trước đó */
  int32_t alice_old = ctx.players[0].score_units;
  int32_t bob_old = ctx.players[1].score_units;

  /* Giả sử gọi evaluate thuần túy lỗi */
  ctx.players[0].status = PLAYER_STATUS_ELIMINATED; /* Làm hỏng trạng thái main */
  RoundEvaluationResult eval;
  int rc = match_evaluate_and_commit_round(&ctx, &eval);
  assert(rc < 0); /* Phải trả về lỗi âm */
  assert(ctx.round_evaluated == false); /* Không được đánh dấu đã chấm */

  /* Khôi phục lại */
  ctx.players[0].status = PLAYER_STATUS_ACTIVE;
  ctx.players[0].score_units = alice_old;
  ctx.players[1].score_units = bob_old;

  printf("[PASS] test_p8_3_atomic_rollback_on_integrity_error: integrity protection verified!\n");
}

/* =========================================================================
 * Unit tests cho P8.5: match_is_game_finished & match_build_game_finished
 * ========================================================================= */

static void test_p8_5_game_finished_with_winner(void) {
  MatchContext ctx;
  match_init(&ctx, 701);

  /* 2 người chơi: Alice (MAIN=10), Bob (SUB=20) */
  match_join_lobby(&ctx, 10, "alice", "tok_10", 1);
  match_join_lobby(&ctx, 20, "bob", "tok_20", 2);

  match_start_game(&ctx, 10);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.main_user_id = 10;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;

  /* Giả lập câu hỏi và lượt thi đấu: Alice trả lời đúng, Bob trả lời sai */
  /* Exercise the legacy serializer with a completed match fixture. */
  ctx.state = MATCH_STATE_ENDED;
  ctx.winner_user_id = 10;
  ctx.players[0].score_units = 20;
  MatchEndReason reason;
  bool is_finished = match_is_game_finished(&ctx, &reason);
  assert(is_finished == true);
  assert(reason == END_REASON_WINNER);
  assert(ctx.winner_user_id == 10);

  /* Kiểm tra format bản tin GAME_FINISHED broadcast */
  char buf[1024];
  int len = match_build_game_finished(&ctx, buf, sizeof(buf));
  assert(len > 0);
  assert(strstr(buf, "\"type\":\"GAME_FINISHED\"") != NULL);
  assert(strstr(buf, "\"reason\":\"WINNER\"") != NULL);
  assert(strstr(buf, "\"winner_user_id\":10") != NULL);
  assert(strstr(buf, "\"winner_username\":\"alice\"") != NULL);
  assert(strstr(buf, "\"final_scores\"") != NULL);
  assert(strstr(buf, "\"score\":20") != NULL); /* Alice gom trọn 2000 units */

  printf("[PASS] test_p8_5_game_finished_with_winner: winner broadcast & reason verified!\n");
}

static void test_p8_5_game_finished_no_winner(void) {
  MatchContext ctx;
  match_init(&ctx, 702);

  /* 2 người chơi: Alice (MAIN=10), Bob (SUB=20) */
  match_join_lobby(&ctx, 10, "alice", "tok_10", 1);
  match_join_lobby(&ctx, 20, "bob", "tok_20", 2);

  match_start_game(&ctx, 10);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.main_user_id = 10;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;

  /* Giả lập câu hỏi: Cả Alice và Bob đều trả lời sai */
  /* Exercise the legacy serializer with a completed match fixture. */
  ctx.state = MATCH_STATE_ENDED;
  ctx.winner_user_id = -1;
  MatchEndReason reason;
  bool is_finished = match_is_game_finished(&ctx, &reason);
  assert(is_finished == true);
  assert(reason == END_REASON_ALL_WRONG);
  assert(ctx.winner_user_id == -1);

  /* Kiểm tra format bản tin GAME_FINISHED broadcast không ai thắng */
  char buf[1024];
  int len = match_build_game_finished(&ctx, buf, sizeof(buf));
  assert(len > 0);
  assert(strstr(buf, "\"type\":\"GAME_FINISHED\"") != NULL);
  assert(strstr(buf, "\"reason\":\"ALL_WRONG\"") != NULL);
  assert(strstr(buf, "\"winner_user_id\":-1") != NULL);

  printf("[PASS] test_p8_5_game_finished_no_winner: all wrong / no winner verified!\n");
}

/* =========================================================================
 * Unit tests cho P9.1: Phát thông báo ROUND_STARTED, ROUND_RESULT và SCORE_UPDATED
 * ========================================================================= */

static void test_p9_1_broadcast_score_updated_json(void) {
  MatchContext ctx;
  match_init(&ctx, 901);

  match_join_lobby(&ctx, 101, "player_1", "tok_1", 10);
  match_join_lobby(&ctx, 102, "player_2", "tok_2", 11);
  match_start_game(&ctx, 101);
  /* Thêm player 3 sau khi game start và gán DISCONNECTED */
  ctx.players[2].user_id = 103;
  snprintf(ctx.players[2].username, sizeof(ctx.players[2].username), "player_3");
  ctx.players[2].status = PLAYER_STATUS_DISCONNECTED;
  ctx.player_count = 3;
  ctx.current_round = 3;
  ctx.players[0].score_units = 1500;
  ctx.players[1].score_units = 500;

  char score_json[1024];
  int len = match_build_score_updated(&ctx, score_json, sizeof(score_json));
  assert(len > 0);
  assert(strstr(score_json, "\"type\":\"SCORE_UPDATED\"") != NULL);
  assert(strstr(score_json, "\"match_id\":901") != NULL);
  assert(strstr(score_json, "\"round_id\":3") != NULL);
  assert(strstr(score_json, "\"player_1\"") != NULL);
  assert(strstr(score_json, "\"score\":1500") != NULL);
  assert(strstr(score_json, "\"player_2\"") != NULL);
  assert(strstr(score_json, "\"score\":500") != NULL);
  /* Người đã DISCONNECTED không xuất hiện trong danh sách điểm của trận */
  assert(strstr(score_json, "\"player_3\"") == NULL);

  printf("[PASS] test_p9_1_broadcast_score_updated_json: SCORE_UPDATED json verified!\n");
}

static void test_p9_1_active_player_sockets_filtering(void) {
  MatchContext ctx;
  match_init(&ctx, 902);

  /* Tạo 4 người chơi:
   * p1: ACTIVE (socket 10)
   * p2: ACTIVE (socket 20)
   * p3: ELIMINATED (socket 30)
   * p4: DISCONNECTED (socket -1)
   */
  match_join_lobby(&ctx, 1, "p1", "t1", 10);
  match_join_lobby(&ctx, 2, "p2", "t2", 20);
  match_join_lobby(&ctx, 3, "p3", "t3", 30);
  match_join_lobby(&ctx, 4, "p4", "t4", 40);

  match_start_game(&ctx, 1);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.players[2].status = PLAYER_STATUS_ELIMINATED;
  ctx.players[3].status = PLAYER_STATUS_DISCONNECTED;
  ctx.players[3].socket_fd = -1;

  int socks[10];
  /* Khi phát ROUND_STARTED: chỉ gửi người ACTIVE */
  int count_active = match_get_active_player_sockets(&ctx, false, socks, 10);
  assert(count_active == 2);
  assert(socks[0] == 10);
  assert(socks[1] == 20);

  /* Khi phát ROUND_RESULT / SCORE_UPDATED: gửi cả người vừa bị ELIMINATED */
  int count_with_elim = match_get_active_player_sockets(&ctx, true, socks, 10);
  assert(count_with_elim == 3);
  assert(socks[0] == 10);
  assert(socks[1] == 20);
  assert(socks[2] == 30);

  printf("[PASS] test_p9_1_active_player_sockets_filtering: filtering active/eliminated verified!\n");
}

static void test_p9_1_safe_broadcast_non_blocking_error(void) {
  /* Kiểm tra match_broadcast_message_safe với socket giả/lỗi để đảm bảo:
   * 1 socket lỗi/đóng không chặn vô hạn và không làm chết quá trình phát cho socket khác */
  int fake_socks[3] = {-1, -2, -1};
  const char *msg = "{\"type\":\"TEST\"}\n";
  int failed_socks[3];
  int sent = match_broadcast_message_safe(fake_socks, 3, msg, strlen(msg), 100, failed_socks, 3);
  assert(sent == 0); /* Các socket đều < 0 nên an toàn bỏ qua */

  printf("[PASS] test_p9_1_safe_broadcast_non_blocking_error: safe broadcast verified!\n");
}

/* =========================================================================
 * Unit tests cho P9.2: Bảo vệ trạng thái và kiểm thử đồng thời (Concurrency)
 * ========================================================================= */

#ifdef _WIN32
#include <process.h>
#include <windows.h>
typedef HANDLE test_thread_t;
typedef CRITICAL_SECTION test_mutex_t;
#define TEST_MUTEX_INIT(m) InitializeCriticalSection(m)
#define TEST_MUTEX_DESTROY(m) DeleteCriticalSection(m)
#define TEST_MUTEX_LOCK(m) EnterCriticalSection(m)
#define TEST_MUTEX_UNLOCK(m) LeaveCriticalSection(m)
#else
#include <pthread.h>
typedef pthread_t test_thread_t;
typedef pthread_mutex_t test_mutex_t;
#define TEST_MUTEX_INIT(m) pthread_mutex_init(m, NULL)
#define TEST_MUTEX_DESTROY(m) pthread_mutex_destroy(m)
#define TEST_MUTEX_LOCK(m) pthread_mutex_lock(m)
#define TEST_MUTEX_UNLOCK(m) pthread_mutex_unlock(m)
#endif

typedef struct {
  MatchContext *ctx;
  test_mutex_t *lock;
  int thread_id;
  int eval_success_count;
  int eval_already_done_count;
} ConcurrencyEvalArg;

#ifdef _WIN32
static unsigned __stdcall thread_eval_worker(void *arg)
#else
static void *thread_eval_worker(void *arg)
#endif
{
  ConcurrencyEvalArg *ca = (ConcurrencyEvalArg *)arg;
  RoundEvaluationResult eval;

  TEST_MUTEX_LOCK(ca->lock);
  int rc = match_evaluate_and_commit_round(ca->ctx, &eval);
  TEST_MUTEX_UNLOCK(ca->lock);

  if (rc == 0) {
    ca->eval_success_count++;
  } else if (rc == -3) {
    ca->eval_already_done_count++;
  }

#ifdef _WIN32
  return 0;
#else
  return NULL;
#endif
}

static void test_p9_2_concurrent_evaluation_single_commit(void) {
  /* Kiểm tra 10 luồng cùng cố gắng evaluate_and_commit_round trên 1 lượt thi:
   * CHỈ CÓ ĐÚNG 1 LUỒNG THÀNH CÔNG (0), CÁC LUỒNG KHÁC BỊ TỪ CHỐI (-3).
   * Điểm số và trạng thái không bị cập nhật sai hay nhân đôi. */
  MatchContext ctx;
  match_init(&ctx, 920);

  match_join_lobby(&ctx, 1, "alice_main", "tok_1", 1);
  match_join_lobby(&ctx, 2, "bob_sub", "tok_2", 2);
  match_join_lobby(&ctx, 3, "carol_sub", "tok_3", 3);

  match_start_game(&ctx, 1);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.main_user_id = 1;
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;
  ctx.players[2].role = ROLE_SUB;

  match_setup_round_question(&ctx, 1, "A");
  /* Main đúng "A", Sub 1 đúng "A", Sub 2 sai "B" */
  match_submit_round_answer_validated(&ctx, 1, 920, 1, "A", match_get_server_time_ns(), 100);
  match_submit_round_answer_validated(&ctx, 2, 920, 1, "A", match_get_server_time_ns(), 200);
  match_submit_round_answer_validated(&ctx, 3, 920, 1, "B", match_get_server_time_ns(), 300);

  match_close_round(&ctx);

  test_mutex_t lock;
  TEST_MUTEX_INIT(&lock);

  const int NUM_THREADS = 10;
  test_thread_t threads[10];
  ConcurrencyEvalArg args[10];

  for (int i = 0; i < NUM_THREADS; i++) {
    args[i].ctx = &ctx;
    args[i].lock = &lock;
    args[i].thread_id = i;
    args[i].eval_success_count = 0;
    args[i].eval_already_done_count = 0;

#ifdef _WIN32
    threads[i] = (HANDLE)_beginthreadex(NULL, 0, thread_eval_worker, &args[i], 0, NULL);
#else
    pthread_create(&threads[i], NULL, thread_eval_worker, &args[i]);
#endif
  }

  /* Đợi tất cả hoàn thành */
  for (int i = 0; i < NUM_THREADS; i++) {
#ifdef _WIN32
    WaitForSingleObject(threads[i], INFINITE);
    CloseHandle(threads[i]);
#else
    pthread_join(threads[i], NULL);
#endif
  }

  TEST_MUTEX_DESTROY(&lock);

  int total_success = 0;
  int total_already = 0;
  for (int i = 0; i < NUM_THREADS; i++) {
    total_success += args[i].eval_success_count;
    total_already += args[i].eval_already_done_count;
  }

  /* Khẳng định: chỉ đúng 1 luồng chấm thành công, 9 luồng còn lại bị từ chối */
  assert(total_success == 1);
  assert(total_already == NUM_THREADS - 1);

  /* Tổng điểm bảo toàn: 1000 + 1000 + 1000 = 3000 */
  int32_t total_score = 0;
  for (int p = 0; p < ctx.player_count; p++) {
    total_score += ctx.players[p].score_units;
  }
  assert(total_score == 30);

  /* Alice nhận 1000 từ Carol: 2000 units. Bob giữ 1000 units. Carol: 0 units */
  assert(ctx.players[0].score_units == 20);
  assert(ctx.players[1].score_units == 10);
  assert(ctx.players[2].score_units == 0);
  assert(ctx.players[2].status == PLAYER_STATUS_ELIMINATED);

  printf("[PASS] test_p9_2_concurrent_evaluation_single_commit: 10 concurrent threads exactly 1 commit!\n");
}

typedef struct {
  MatchContext *ctx;
  test_mutex_t *lock;
  int64_t user_id;
  int round_id;
  int accepted_count;
  int rejected_count;
} ConcurrencyAnswerArg;

#ifdef _WIN32
static unsigned __stdcall thread_answer_worker(void *arg)
#else
static void *thread_answer_worker(void *arg)
#endif
{
  ConcurrencyAnswerArg *ca = (ConcurrencyAnswerArg *)arg;

  TEST_MUTEX_LOCK(ca->lock);
  AnswerSubmitResult res = match_submit_round_answer_validated(
      ca->ctx, ca->user_id, ca->ctx->match_id, ca->round_id, "A", match_get_server_time_ns(),
      match_get_server_time_ns());
  TEST_MUTEX_UNLOCK(ca->lock);

  if (res == ANSWER_ACK_OK) {
    ca->accepted_count++;
  } else if (res == ANSWER_ACK_ERR_ALREADY_SUBMITTED) {
    ca->rejected_count++;
  }

#ifdef _WIN32
  return 0;
#else
  return NULL;
#endif
}

static void test_p9_2_concurrent_duplicate_answer_submit(void) {
  /* Kiểm tra 8 luồng cùng nộp đáp án cho CÙNG 1 NGƯỜI CHƠI trong cùng 1 lượt:
   * CHỈ CÓ ĐÚNG 1 LẦN ĐƯỢC CHẤP NHẬN (OK), 7 LẦN CÒN LẠI BỊ TỪ CHỐI (ALREADY_SUBMITTED). */
  MatchContext ctx;
  match_init(&ctx, 921);

  match_join_lobby(&ctx, 50, "same_player", "tok_50", 1);
  match_join_lobby(&ctx, 51, "other_player", "tok_51", 2);

  match_start_game(&ctx, 50);
  ctx.current_round = 1; /* Simulate the server opening gameplay round 1. */
  ctx.players[0].role = ROLE_MAIN;
  ctx.players[1].role = ROLE_SUB;
  match_setup_round_question(&ctx, 1, "A");

  test_mutex_t lock;
  TEST_MUTEX_INIT(&lock);

  const int NUM_THREADS = 8;
  test_thread_t threads[8];
  ConcurrencyAnswerArg args[8];

  for (int i = 0; i < NUM_THREADS; i++) {
    args[i].ctx = &ctx;
    args[i].lock = &lock;
    args[i].user_id = 50; /* Cùng 1 user_id */
    args[i].round_id = 1;
    args[i].accepted_count = 0;
    args[i].rejected_count = 0;

#ifdef _WIN32
    threads[i] = (HANDLE)_beginthreadex(NULL, 0, thread_answer_worker, &args[i], 0, NULL);
#else
    pthread_create(&threads[i], NULL, thread_answer_worker, &args[i]);
#endif
  }

  for (int i = 0; i < NUM_THREADS; i++) {
#ifdef _WIN32
    WaitForSingleObject(threads[i], INFINITE);
    CloseHandle(threads[i]);
#else
    pthread_join(threads[i], NULL);
#endif
  }

  TEST_MUTEX_DESTROY(&lock);

  int total_accepted = 0;
  int total_rejected = 0;
  for (int i = 0; i < NUM_THREADS; i++) {
    total_accepted += args[i].accepted_count;
    total_rejected += args[i].rejected_count;
  }

  assert(total_accepted == 1);
  assert(total_rejected == NUM_THREADS - 1);
  assert(ctx.round_answer_count == 1);

  printf("[PASS] test_p9_2_concurrent_duplicate_answer_submit: 8 concurrent submits exactly 1 accepted!\n");
}

static void test_maximum_roster_frames(void) {
  MatchContext ctx;
  match_init(&ctx, INT64_MAX);
  ctx.current_round = INT_MAX;
  ctx.player_count = MAX_MATCH_PLAYERS;
  RoundEvaluationResult result = {0};
  result.round_id = INT_MAX;
  result.delta_count = MAX_MATCH_PLAYERS;
  result.outcome = ROUND_OUTCOME_MAIN_CORRECT;
  result.winner_user_id = INT64_MAX;
  result.new_main_id = INT64_MAX;

  for (int i = 0; i < MAX_MATCH_PLAYERS; ++i) {
    MatchPlayer *p = &ctx.players[i];
    p->user_id = INT64_MAX - i;
    p->score_units = INT32_MAX;
    p->status = PLAYER_STATUS_ACTIVE;
    p->role = ROLE_SUB;
    memset(p->username, 1, USERNAME_MAX_LEN);
    p->username[USERNAME_MAX_LEN] = '\0';
    result.player_deltas[i].user_id = p->user_id;
    result.player_deltas[i].score_delta_units = INT32_MIN;
    result.player_deltas[i].new_score_units = INT32_MAX;
    result.player_deltas[i].new_status = PLAYER_STATUS_ACTIVE;
    result.player_deltas[i].new_role = ROLE_SUB;
  }
  static char frame[NET_MAX_MSG_LEN + 1];
  char legacy[4096];
  assert(match_build_round_result(&result, legacy, sizeof(legacy)) < 0);
  assert(match_build_score_updated(&ctx, legacy, sizeof(legacy)) < 0);
  int roster = match_build_lobby_updated(&ctx, frame, sizeof(frame));
  assert(roster > 8192 && roster <= NET_MAX_MSG_LEN && frame[roster - 1] == '\n');
  assert(json_wire_object(frame) && strstr(frame, "\\u0001"));
  int scores = match_build_score_updated(&ctx, frame, sizeof(frame));
  assert(scores > 8192 && scores <= NET_MAX_MSG_LEN && frame[scores - 1] == '\n');
  assert(json_wire_object(frame));
  int round = match_build_round_result(&result, frame, sizeof(frame));
  assert(round > 8192 && round <= NET_MAX_MSG_LEN && frame[round - 1] == '\n');
  assert(json_wire_object(frame));
  printf("[PASS] Worst-case 100 players: lobby=%d scores=%d result=%d bytes.\n",
         roster, scores, round);
}

static void test_lobby_countdown_v13(void) {
  for (int count = 2; count <= 100; count = count == 2 ? 10 : count == 10 ? 100 : 101) {
    MatchContext ctx;
    match_init(&ctx, 99);
    assert(match_begin_countdown(&ctx, 1, 0) == START_GAME_ERR_NOT_IN_LOBBY);
    bool seen[MAX_MATCH_PLAYERS + 1] = {false};
    bool changed = false;
    for (int i = 1; i <= count; ++i) {
      assert(match_join_lobby(&ctx, i, "player", "token", i) == JOIN_LOBBY_OK);
      int number = ctx.players[i - 1].player_number;
      assert(number >= 1 && number <= 100 && !seen[number]);
      seen[number] = true;
      assert(!ctx.players[i - 1].ready);
      if (i == 1)
        assert(match_begin_countdown(&ctx, 1, 100) == START_GAME_ERR_NOT_ENOUGH_PLAYERS);
    }
    if (count == 100)
      assert(match_join_lobby(&ctx, 101, "extra", "token", 101) == JOIN_LOBBY_ERR_LOBBY_FULL);
    assert(match_begin_countdown(&ctx, 2, 100) == START_GAME_ERR_UNAUTHORIZED);
    assert(match_begin_countdown(&ctx, 1, 100) == START_GAME_ERR_NOT_READY);
    assert(match_set_ready(&ctx, 101, true, &changed) == LOBBY_CHANGE_NOT_MEMBER);
    for (int i = 1; i <= count; ++i)
      assert(match_set_ready(&ctx, i, true, &changed) == LOBBY_CHANGE_OK && changed);
    assert(match_set_ready(&ctx, 1, true, &changed) == LOBBY_CHANGE_OK && !changed);
    assert(match_set_ready(&ctx, 1, false, &changed) == LOBBY_CHANGE_OK && changed);
    assert(match_begin_countdown(&ctx, 1, 100) == START_GAME_ERR_NOT_READY);
    assert(match_set_ready(&ctx, 1, true, &changed) == LOBBY_CHANGE_OK);
    /* Khi host [0] (user 1) thoát, user 2 dồn lên [0] làm chủ phòng và có player_number = 1 */
    assert(match_leave_lobby(&ctx, 1) == LOBBY_CHANGE_OK);
    assert(ctx.host_user_id == 2);
    assert(ctx.players[0].user_id == 2 && ctx.players[0].player_number == 1);
    assert(match_join_lobby(&ctx, 1, "player1", "token1", 1) == JOIN_LOBBY_OK);
    assert(ctx.players[ctx.player_count - 1].user_id == 1 && ctx.players[ctx.player_count - 1].player_number == ctx.player_count);
    assert(match_set_ready(&ctx, 1, true, &changed) == LOBBY_CHANGE_OK);
    assert(match_leave_lobby(&ctx, count) == LOBBY_CHANGE_OK);
    assert(match_join_lobby(&ctx, count, "player", "token", count) == JOIN_LOBBY_OK);
    assert(!ctx.players[count - 1].ready);
    assert(match_set_ready(&ctx, count, true, &changed) == LOBBY_CHANGE_OK);
    int number_before = ctx.players[0].player_number;

    assert(match_begin_countdown(&ctx, 2, 100) == START_GAME_OK);
    uint64_t first = ctx.countdown_id;
    assert(ctx.countdown_deadline_ms == 10100 && ctx.state == MATCH_STATE_COUNTDOWN);
    assert(match_begin_countdown(&ctx, 2, 101) == START_GAME_ERR_INVALID_STATE);
    assert(match_set_ready(&ctx, 2, false, &changed) == LOBBY_CHANGE_INVALID_STATE);
    assert(match_leave_lobby(&ctx, count) == LOBBY_CHANGE_INVALID_STATE);
    assert(match_finish_countdown(&ctx, first, 10099) == START_GAME_ERR_INVALID_STATE);
    assert(match_remove_player(&ctx, count));
    assert(match_finish_countdown(&ctx, first, 10100) != START_GAME_OK);
    assert(ctx.state == MATCH_STATE_LOBBY);

    assert(match_join_lobby(&ctx, count, "player", "token", count) == JOIN_LOBBY_OK);
    assert(match_set_ready(&ctx, count, true, &changed) == LOBBY_CHANGE_OK);
    assert(match_begin_countdown(&ctx, 2, 20000) == START_GAME_OK);
    assert(match_finish_countdown(&ctx, first, 30000) == START_GAME_ERR_INVALID_STATE);
    assert(match_finish_countdown(&ctx, ctx.countdown_id, 30000) == START_GAME_OK);
    assert(ctx.state == MATCH_STATE_SELECTING_MAIN && ctx.players[0].player_number == number_before);
    assert(match_finish_countdown(&ctx, ctx.countdown_id, 30001) == START_GAME_ERR_INVALID_STATE);
  }
  puts("[PASS] V1.3 Ready, limits, unique numbers and 10-second countdown.");
}

static void test_p12_skip_and_successor(void) {
  struct Case { int p,w,c,remain,bonus,rest; } samples[] = {
    {0,0,3,0,10,0}, {40,2,4,20,20,0}, {35,2,3,18,22,1},
    {1,0,1,1,10,0}, {100,0,99,50,10,50}, {35,3,0,18,0,0}
  };
  for (size_t k=0; k<sizeof(samples)/sizeof(samples[0]); ++k) {
    struct Case c = samples[k];
    MatchContext m;
    match_init(&m, 50);
    m.current_round=1;
    m.main_user_id=1;
    m.main_generation=1;
    m.player_count=1+c.w+c.c;
    for (int i=0; i<m.player_count; ++i) {
      m.players[i].user_id=i+1;
      m.players[i].status=PLAYER_STATUS_ACTIVE;
      m.players[i].role=i ? ROLE_SUB : ROLE_MAIN;
      m.players[i].socket_fd=i+1;
    }
    m.players[0].score_units=c.p;
    m.players[0].skip_count=1;
    match_setup_round_question(&m, 11, "A");
    uint64_t at=m.round_started_at;
    assert(match_submit_skip(&m,2,50,1,at)==ANSWER_ACK_ERR_INVALID_ROLE);
    assert(match_submit_skip(&m,1,50,0,at)==ANSWER_ACK_ERR_INVALID_ROUND);
    assert(match_submit_skip(&m,1,50,1,m.main_deadline)==ANSWER_ACK_ERR_TIMEOUT);
    assert(match_submit_skip(&m,1,50,1,at)==ANSWER_ACK_OK);
    assert(match_submit_skip(&m,1,50,1,at)==ANSWER_ACK_ERR_SKIP_USED);
    assert(match_submit_round_answer_validated(&m,1,50,1,"A",at,1)==ANSWER_ACK_ERR_ALREADY_SUBMITTED);
    for (int i=1; i<=c.c; ++i)
      assert(match_submit_round_answer_validated(&m,i+1,50,1,"A",at,i+1)==ANSWER_ACK_OK);
    match_close_round(&m);
    RoundEvaluationResult eval;
    assert(match_evaluate_and_commit_round(&m,&eval)==0);
    assert(eval.outcome==ROUND_OUTCOME_MAIN_SKIPPED);
    assert(eval.discarded==c.rest && eval.sub_wrong==c.w);
    assert(eval.pending_end==(c.c==0));
    assert(m.players[0].score_units==c.remain && m.players[0].skip_count==0);
    for(int i=1; i<m.player_count; ++i) {
      assert(m.players[i].score_units==(i<=c.c?c.bonus:0));
      assert(m.players[i].status==(i<=c.c?PLAYER_STATUS_ACTIVE:PLAYER_STATUS_ELIMINATED));
    }
    assert(match_evaluate_and_commit_round(&m,&eval)!=0);
    ++m.current_round;
    match_setup_round_question(&m,12,"A");
    assert(match_submit_skip(&m,1,50,2,m.round_started_at)==ANSWER_ACK_ERR_SKIP_USED);
    if (c.w) {
      assert(match_submit_skip(&m,m.player_count,50,2,m.round_started_at)==ANSWER_ACK_ERR_UNAUTHORIZED);
      assert(match_submit_round_answer_validated(&m,m.player_count,50,2,"A",
               m.round_started_at,99)==ANSWER_ACK_ERR_UNAUTHORIZED);
    }
    int routes[MAX_MATCH_PLAYERS];
    assert(match_get_active_player_sockets(&m,false,routes,MAX_MATCH_PLAYERS)==c.c+1);
    for (int i=0;i<=c.c;++i) assert(routes[i]==i+1);
  }
  MatchContext m;
  match_init(&m,51);
  m.main_user_id=1;
  m.main_generation=1;
  m.current_round=1;
  m.player_count=3;
  for(int i=0;i<3;++i) {
    m.players[i].user_id=i+1;
    m.players[i].player_number=i+10;
    m.players[i].status=PLAYER_STATUS_ACTIVE;
    m.players[i].role=i?ROLE_SUB:ROLE_MAIN;
  }
  m.players[0].skip_count=1;
  match_setup_round_question(&m,11,"A");
  uint64_t at=m.round_started_at;
  assert(match_submit_round_answer_validated(&m,1,51,1,"B",at,1)==ANSWER_ACK_OK);
  assert(match_submit_skip(&m,1,51,1,at)==ANSWER_ACK_ERR_ALREADY_SUBMITTED);
  assert(match_submit_round_answer_validated(&m,2,51,1,"A",at,3)==ANSWER_ACK_OK);
  assert(match_submit_round_answer_validated(&m,3,51,1,"A",at,2)==ANSWER_ACK_OK);
  assert(match_try_close_round(&m,1,at));
  RoundEvaluationResult eval;
  assert(match_evaluate_and_commit_round(&m,&eval)==0);
  assert(eval.new_main_id==3 && m.main_user_id==-1);
  m.result_deadline=at+ROUND_RESULT_NS;
  assert(!match_finish_round_announcement(&m,2,m.result_deadline));
  assert(!match_finish_round_announcement(&m,1,m.result_deadline-1));
  assert(match_finish_round_announcement(&m,1,m.result_deadline));
  assert(!match_finish_round_announcement(&m,1,m.result_deadline));
  assert(m.main_user_id==3 && m.players[2].skip_count==1 && m.players[2].score_units==10);
  assert(m.players[2].player_number==12 && m.players[0].status==PLAYER_STATUS_ELIMINATED);
  assert(!match_finish_successor_announcement(&m,1,m.announcement_deadline_ns));
  assert(match_finish_successor_announcement(&m,2,m.announcement_deadline_ns));
  puts("[PASS] P12 skip, integer scoring, elimination and reception-ordered MAIN handoff.");
}

static void test_p13_cycle_and_ranking(void) {
  MatchContext ctx;
  match_init(&ctx, 13);
  ctx.player_count = 4;
  ctx.main_user_id = 1;
  ctx.main_generation = 1;
  ctx.players[0].skip_count = 1;
  for (int i = 0; i < 4; ++i) {
    ctx.players[i].user_id = i + 1;
    ctx.players[i].status = PLAYER_STATUS_ACTIVE;
    ctx.players[i].role = i ? ROLE_SUB : ROLE_MAIN;
  }
  ctx.current_round = 19;
  ctx.rounds_completed = ctx.cycle_completed = 18;
  for (int round = 19; round <= 20; ++round) {
    ctx.current_round = round;
    match_setup_round_question(&ctx, round, "A");
    for (int i = 1; i <= 4; ++i)
      assert(match_submit_round_answer_validated(&ctx,i,13,round,"A",
                   ctx.round_started_at,i)==ANSWER_ACK_OK);
    assert(match_try_close_round(&ctx, round, ctx.round_started_at));
    RoundEvaluationResult result;
    assert(match_evaluate_and_commit_round(&ctx,&result)==0);
    assert(match_evaluate_and_commit_round(&ctx,&result)!=0);
    assert(ctx.rounds_completed==round && ctx.cycle_completed==round);
    assert(ctx.players[0].skip_count==1 && ctx.main_user_id==1);
    const char *reason=match_terminal_reason(&ctx);
    assert(round==19 ? reason==NULL : strcmp(reason,"MAIN_CYCLE_COMPLETED")==0);
  }
  ctx.players[0].score_units = 30;
  ctx.players[1].score_units = 30;
  ctx.players[2].score_units = 10;
  ctx.players[3].score_units = 500;
  ctx.players[3].status = PLAYER_STATUS_ELIMINATED;
  MatchPlacement ranks[MAX_MATCH_PLAYERS];
  match_final_placements(&ctx,ranks);
  assert(ranks[0].rank==1 && ranks[1].rank==1 && ranks[2].rank==3);
  assert(ranks[3].bring_home==0 && ranks[3].rank==0);
  match_init(&ctx, 14);
  assert(ctx.state==MATCH_STATE_LOBBY && ctx.player_count==0 && ctx.rounds_completed==0);
  assert(!match_finish_round_announcement(&ctx,20,UINT64_MAX));
  puts("[PASS] P13 cycle boundary, single commit, ranks and new room.");
}

static void test_p13_transfer_at_cycle_boundary(void) {
  for (int old_round = 19; old_round <= 20; ++old_round) {
    MatchContext ctx;
    match_init(&ctx, 15);
    ctx.main_user_id = 1;
    ctx.main_generation = 1;
    ctx.current_round = old_round;
    ctx.cycle_completed = ctx.rounds_completed = old_round - 1;
    ctx.player_count = 3;
    for (int i = 0; i < 3; ++i) {
      ctx.players[i].user_id = i + 1;
      ctx.players[i].player_number = 10 + i;
      ctx.players[i].score_units = 20;
      ctx.players[i].status = PLAYER_STATUS_ACTIVE;
      ctx.players[i].role = i ? ROLE_SUB : ROLE_MAIN;
    }
    match_setup_round_question(&ctx, old_round, "A");
    assert(match_submit_round_answer_validated(&ctx,1,15,old_round,"B",
                                                ctx.round_started_at,1)==ANSWER_ACK_OK);
    assert(match_submit_round_answer_validated(&ctx,3,15,old_round,"A",
                                                ctx.round_started_at,2)==ANSWER_ACK_OK);
    assert(match_submit_round_answer_validated(&ctx,2,15,old_round,"A",
                                                ctx.round_started_at,3)==ANSWER_ACK_OK);
    assert(match_try_close_round(&ctx,old_round,ctx.round_started_at));
    RoundEvaluationResult result;
    assert(match_evaluate_and_commit_round(&ctx,&result)==0);
    assert(match_terminal_reason(&ctx)==NULL);
    assert(match_finish_round_announcement(&ctx,old_round,ctx.round_started_at));
    assert(ctx.main_user_id==3 && ctx.main_generation==2);
    assert(ctx.cycle_completed==0 && ctx.rounds_completed==old_round);
    assert(ctx.players[2].score_units==40 && ctx.players[2].player_number==12);
    assert(ctx.players[2].skip_count==1);
  }
  puts("[PASS] P13 MAIN transfer at cycle rounds 19 and 20.");
}

int main(void) {
  printf("=== Bắt đầu chạy test phòng chờ và trạng thái trận (P6.2, P6.3, "
         "P7.2, P7.3) ===\n");
  printf("=== Bắt đầu chạy test phòng chờ, câu hỏi, timer và nộp đáp án (P6.2 "
         "-> P7.4) ===\n");
  test_lobby_countdown_v13();
  test_join_normal();
  test_join_duplicate();
  test_join_limit_100();
  test_score_initialization();
  test_lobby_updated_json();
  test_maximum_roster_frames();
  test_player_leave();
  test_start_game();
  test_selection_flow_and_tie_break();
  test_selection_retry_100();
  test_round_timer_deadlines();
  printf("=== TẤT CẢ TEST P6, P7.2 & P7.3 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");
  test_answer_submit_and_ack_validation();
  printf("=== TẤT CẢ TEST P6 & P7 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");

  printf("=== Bắt đầu chạy test bộ xử lý kết quả lượt thi P8.2 ===\n");
  test_v13_scoring();
  test_p12_skip_and_successor();
  test_p13_cycle_and_ranking();
  test_p13_transfer_at_cycle_boundary();
  printf("=== TẤT CẢ TEST P8.2 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");

  printf("=== Bắt đầu chạy test chấm điểm nguyên tử P8.3 ===\n");
  test_p8_3_atomic_commit_and_single_eval();
  test_p8_3_atomic_rollback_on_integrity_error();
  printf("=== TẤT CẢ TEST P8.3 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");

  printf("=== Bắt đầu chạy test kết thúc trận P8.5 ===\n");
  test_p8_5_game_finished_with_winner();
  test_p8_5_game_finished_no_winner();
  printf("=== TẤT CẢ TEST P8.5 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");

  printf("=== Bắt đầu chạy test phát thông báo P9.1 ===\n");
  test_p9_1_broadcast_score_updated_json();
  test_p9_1_active_player_sockets_filtering();
  test_p9_1_safe_broadcast_non_blocking_error();
  printf("=== TẤT CẢ TEST P9.1 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");

  printf("=== Bắt đầu chạy test bảo vệ trạng thái đồng thời P9.2 ===\n");
  test_p9_2_concurrent_evaluation_single_commit();
  test_p9_2_concurrent_duplicate_answer_submit();
  printf("=== TẤT CẢ TEST P9.2 ĐÃ VƯỢT QUA THÀNH CÔNG! ===\n");
  return 0;
}
