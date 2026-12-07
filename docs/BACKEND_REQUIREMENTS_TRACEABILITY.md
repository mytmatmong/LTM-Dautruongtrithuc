# Truy vết luật V1.3 và Backend

Căn cứ [Word V1.3](../PRJ_LTM_LUAT_CHOI_DAU_TRUONG_TRI_THUC_V1.3.docx), [luật tra cứu](GAME_RULES.md) và [D01–D06](DECISIONS.md). Mã thoát và checkpoint ở báo cáo Prompt 16.

| Điều khoản | Hành vi | Module và điểm vào | Ca đối chiếu |
| --- | --- | --- | --- |
| §14 | Đăng ký, đăng nhập, đăng xuất, token 128 bit, uniqueness, thay phiên nguyên tử và cleanup route cũ | `auth_crypto.c`, `auth_generate_session_token`, `db_session_create`, worker TCP | `test_auth`, `test_db`, Auth E2E, migration/restart, reconnect |
| §2–3, D04–D06 | Một phòng, 2–100, host, Ready/Unready, số thứ tự duy nhất, 10 giây, bắt đầu đúng một lần | `match_join_lobby`, `draw_player_number`, `match_begin_countdown` và timer | `test_lobby_countdown_v13`, Lobby V1.3, broadcast/lifecycle tải |
| §4 | Đợt chọn 15 giây, đúng sớm nhất theo server, thử câu khác, điểm 0, công bố 5 giây | `receive_with_receipt`, `match_submit_selection_answer`, `match_evaluate_selection`, `match_finish_announcement` | `test_selection_flow_and_tie_break`, `test_selection_retry_100`, Lobby E2E, network broadcast |
| §5–11 | Deadline 30/15, điểm nguyên, đúng/sai/skip, phần dư, timeout, chốt một lần, giữ điểm/số khi đổi MAIN | `match_submit_round_answer_validated`, `match_submit_skip`, `match_try_close_round`, `match_evaluate_round_pure`, `match_finish_successor_announcement` | Fixture unit điểm và deadline, broadcast các chế độ correct/skip/timeout/wrong, lifecycle |
| §6, §8–10 | Quyền thi sau khi loại, công bố đúng pha, đếm 20 và reset chu kỳ khi đổi MAIN | `match_apply_evaluation`, `match_finish_round_announcement`, `round_recipient_routes` | `test_p12_skip_and_successor`, `test_p13_cycle_and_ranking`, kiểm tra chuyển ở 19/20, TCP 20 và 21 lượt |
| §12–14 | Giữ hành động đã nhận và deadline, đổi route, snapshot, chat đúng pha, không khán giả | `sync_participant`, `receive_with_receipt`, `build_match_snapshot`, `send_chat` | `test_reconnect_chat_v13.py`, trò chuyện khi công bố, phiên sai, người bị loại, TCP tối đa |
| §15, D01–D02 | Câu hỏi không lặp trong trận, hết câu và lỗi DB riêng biệt | `db_question_next_selection`, `broadcast_selection_question`, `broadcast_round_started` | `test_db`, selection exhausted/invalid/database, lifecycle exhaust |
| §16–17, D01–D03 | Các ngả kết thúc, điểm mang về, đồng hạng, `GAME_FINISHED`, `RETURN_HOME`, trận mới | `finish_match`, `match_final_placements`, `db_finish_match` | Lifecycle repeat/cycle/over20 và history actual; ca rollback |
| §17.5–17.6 | Lịch sử cá nhân, quyền chi tiết, tổng điểm, trang giữ hạng, lưu sau restart | `history_request`, `db_read_page`, `migrate` | History actual/load/migration, kiểm tra khóa chính và ngoại |

## Kết quả

| Nhóm | Kết quả quan sát |
| --- | --- |
| §2–4, D04–D06 | **PASS** các ca Lobby/Ready/Selection trong 16A và burst 100 trong 16C. O01 và O02 vẫn mở. |
| §5–11 | **PASS** unit và E2E skip, timeout, loại, chuyển MAIN trên các fixture đã chạy. Soak đã quan sát chuyển MAIN và giữ generation mới. |
| §12–14 | **PASS** Auth và reconnect/chat với route thay thế được nhận. **FAIL** tự phục hồi sớm với proxy im lặng ở trần socket. O05 đang mở. |
| §15–17, D01–D03 | **PASS** repeat, exhaust và lịch sử trận trong 16A, cùng ca rollback và migration. O03 đang mở. |
| §17.5–17.6 | **PASS** quyền truy vấn, đồng hạng, dữ liệu sau restart và bài tải 100 client trên 10.000 placement. Mục tiêu hiệu năng BXH vẫn **FAIL**. |

[Chi tiết và log đối chứng](P16_BACKEND_ACCEPTANCE_REPORT.md).


## Prompt 16E

16E kiểm tra lại ACK Ready riêng và roster hội tụ, BXH cache giữ D03, trận thật 100 người và các nhánh rollback. [Mã thoát và ca còn thiếu](P16E_BACKEND_REMEDIATION_REPORT.md).
