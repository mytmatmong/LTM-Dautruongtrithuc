# Kế hoạch kiểm thử

Ghi môi trường, commit, lệnh, dữ liệu đầu vào, kết quả và log cho từng lần chạy. Các ca V1.3 dưới đây ở mức đặc tả, chưa chạy trong đợt cập nhật tài liệu. Xem PROGRESS.md để biết các kết quả nền đã đo.

| Nhóm | Ca nghiệm thu |
| --- | --- |
| Nền C | Build bằng Makefile trên Linux. Chạy test C về common, gửi/nhận mạng, lỗi mạng, DB, auth và lobby. Chạy E2E auth/lobby và kiểm tra CLI. |
| TCP và đồng thời | JSON-line bị chia nhỏ, nhiều dòng trong một lần nhận, EOF, JSON sai và bản tin quá giới hạn. Nhiều hành động đồng thời vẫn chấm mỗi lượt đúng một lần. |
| Phòng và chọn MAIN | 1/2/100 người, từ chối người thứ 101 và tài khoản trùng, số duy nhất, đếm ngược 10 giây, kiểm tra số người khi có người rời. Chọn MAIN trong 15 giây, hỏi lại nếu không ai đúng và công bố 5 giây. |
| Trả lời | SUB/MAIN 15/30 giây. Ca sớm, muộn, trùng, sai lượt, đóng khi hai bên xong và giữ kín đáp án cho đến công bố. |
| Điểm và kết thúc | Ví dụ §7–9. Ba nhánh với 0/1/nhiều SUB đúng, bỏ phần dư, bỏ qua một lần, loại, lượt 20, chuyển vai, lý do hết câu hỏi. D01/D02 quy định điểm mang về và BXH khi hết câu hỏi hợp lệ. |
| Phiên và BXH | Rớt trước/sau xác nhận, khôi phục trong hạn, từ chối phiên trùng và người bị loại, chat theo pha, lịch sử, BXH điểm dương và đồng hạng. |
| Tải | Chạy 2, 10 rồi 100 kết nối trên cùng trận. Ghi độ trễ, phát sự kiện, kích thước bản tin so với 8 KiB, tài nguyên và số client thành công. |
| Gateway và Web | Kiểm tra chuyển tiếp, lỗi phiên, Playwright cho tài khoản, lobby, trận và kết quả. Lặp tải 100 người đầu cuối khi có triển khai. |

Bằng chứng theo barem gồm mã nguồn, Makefile, đặc tả wire, script tải, log kiểm tra rò rỉ và dữ liệu vận hành như `ss` hoặc `tcpdump`.

## Ca nghiệm thu D01–D06

Toàn bộ bảng này có trạng thái **chưa chạy**.

| ID | Ca cần thực thi | Kết quả mong đợi |
| --- | --- | --- |
| D01-01–03 | Hết câu hỏi khi MAIN/SUB còn quyền, chỉ còn MAIN, hoặc có người đã bị loại có điểm tích lũy khác 0 | Người còn quyền giữ toàn bộ điểm; người bị loại nhận 0. Dừng phát câu hỏi, không phát lại câu đã dùng. |
| D01-04 | Không còn câu hợp lệ và truy vấn DB lỗi trong hai lần chạy riêng | Phân biệt lý do. Lỗi DB không dùng quy tắc điểm của nhánh hết câu hỏi. |
| D02-01–02 | Điểm khác nhau và nhiều người còn quyền cùng điểm | Giảm dần, đồng hạng theo mục 17, bỏ điểm mang về 0 khỏi BXH trận, không phá hòa bằng thời gian hoặc ID. |
| D03-01–03 | Một người nhiều trận, nhiều người cùng tổng, có người bị loại | Tổng bằng điểm mang về từ trận hợp lệ; đồng hạng đúng ví dụ §17.6; người bị loại cộng 0. |
| D03-04–05 | Trận đang diễn ra và trận đã biết không hợp lệ | Điểm từ hai loại trận không được cộng. Các tiêu chí phân loại lỗi/hủy chưa chốt cần fixture riêng sau khi duyệt. |
| D03-06–07 | Ghi cùng kết quả hai lần, khởi động lại server | Mỗi trận đóng góp một lần; điểm và thứ hạng được bảo toàn sau restart. |
| D04-01–02 | Chủ phòng gửi hợp lệ; người chơi thường gửi | Chỉ yêu cầu chủ phòng được chấp nhận khi đủ D05; C Server từ chối người không có quyền. |
| D05-01–04 | Dưới 2 người; một thành viên chưa Ready; chủ phòng chưa Ready; tất cả Ready | Ba ca đầu không đếm ngược. Ca cuối bắt đầu đúng một đếm ngược 10 giây khi chủ phòng gửi hợp lệ. |
| D05-05–07 | Gửi bắt đầu lặp; yêu cầu trong trận; kiểm tra lại cuối đếm ngược | Không tạo đếm ngược hoặc trận trùng. Kiểm tra điều kiện theo luật trước khi chốt danh sách. |
| D06-01–07 | 1, 2, 10, 99, 100 người; người thứ 101; thử yêu cầu phòng hoặc trận thứ hai | 1 người không khởi đấu; 2–100 hợp lệ nếu đủ điều kiện; từ chối vượt giới hạn và phòng/trận thứ hai. Không cấp quyền khán giả. |

Các kịch bản chủ phòng rời/mất kết nối hoặc thay đổi thành viên/Ready trong đếm ngược chưa có oracle đầy đủ. Ghi chúng theo [DECISIONS.md](DECISIONS.md).

## Ca hồi quy từ baseline Prompt 08

- Kiểm tra LOBBY_UPDATED sau JOIN trên tất cả socket có quyền nhận, gồm phòng một người, hai người và phòng ở giới hạn.
- Kiểm tra ROUND_RESULT, SCORE_UPDATED và newline đầy đủ với roster 100 người, gồm username dài hợp lệ. So sánh dữ liệu đã lưu và dữ liệu client nhận được.
- Kiểm tra một nhánh kết thúc hợp lệ phát GAME_FINISHED, lưu trạng thái kết thúc và cho phép dùng lại vòng đời phòng đúng đặc tả.
- Đo churn riêng khi đóng hàng loạt socket. Với phép đo sức chứa tĩnh, đợi số worker/FD về nền trước khi tăng mức, và thử socket thứ 101 ở cả tầng TCP lẫn hành vi ứng dụng còn lại.
- Kiểm tra log auth/logout không chứa thông tin xác thực. Các ca hồi quy này chưa được đánh dấu PASS. Xem [báo cáo baseline](BASELINE_TEST_REPORT.md).

## Hồi quy truyền thông Prompt 08B

Chạy bảy binary C và Auth/Lobby E2E hiện có, sau đó chạy `python3 vb/tests/test_network_broadcast.py 2 10 25 50 75 100` từ thư mục gốc sau khi build. Test mạng bao phủ frame nhỏ, 8 KiB, trên 8 KiB, 64 KiB và vượt giới hạn, partial/coalesced, NUL, peer chậm, ngắt kết nối và UTF-8. Test broadcast đối chiếu roster theo thứ tự, nội dung điểm, SQLite, client thứ 101 và slot tái sử dụng. Đo tải lặp 100 trong các tiến trình riêng. Xem [báo cáo 08B](NETWORK_FIX_REPORT.md) cho kết quả chạy.

## Prompt 09 — Phòng chờ, Ready và đếm ngược

- Chạy 7 nhóm C, `bash vb/run_e2e.sh`, Lobby E2E và `python3 vb/run_lobby_e2e.py lobby_v13`. Kiểm tra phiên thiếu/sai, sai kiểu boolean, giả quyền, idempotency, LEAVE và giả lập mất kết nối khi đang đếm ngược.
- Chạy `python3 vb/tests/test_network_broadcast.py 2 10 25 50 75 100`. Đối chiếu roster từng socket, toàn bộ Ready, một countdown ID, thời lượng 10 giây, bộ số 1–100, một lần GAME_STARTED và SELECTION_QUESTION. Đồng thời kiểm tra hai frame kết quả lượt đầu và SQLite theo luật engine cũ để bảo toàn 08B.
- O01/O02 chỉ xác minh fail-closed và không tự khởi trận từ roster cũ. Chưa có ca nghiệm thu cho chính sách kế nhiệm hoặc thay đổi roster khi đang countdown.

## Prompt 10 — Chọn MAIN

- Chạy `make -C vb`. `test_lobby` dùng đồng hồ điều khiển để xác minh biên deadline, thứ tự nhận, bảo toàn điểm và chuyển pha. `test_db` phân biệt câu hợp lệ, hết câu, dữ liệu lỗi và lỗi SQLite.
- Chạy `python3 vb/tests/test_network_broadcast.py --selection-only 2 10 25 50 75 100`. Chạy thêm các chế độ `retry 100`, `multi-retry 2` và `boundary 2` với `--selection-mode` và `--selection-only`. Chạy `--selection-mode burst 100` để kiểm tra cả kết quả gameplay cũ.
- Chạy `python3 vb/run_lobby_e2e.py selection_cli` và `python3 vb/run_lobby_e2e.py selection_v13` với `ARENA_SELECTION_CASE` lần lượt là `exhausted`, `invalid`, `database`. Dùng DB riêng cho từng ca. [Báo cáo Prompt 10](P10_MAIN_SELECTION_REPORT.md).

## Prompt 11 — Deadline và điểm nguyên

- `make -C vb` và `make -C vb test` chạy các fixture V1.3. Kiểm tra deadline cả hai vai, overflow, chia có dư, timeout, chốt và ghi trùng.
- Chạy `python3 vb/tests/test_network_broadcast.py 2 10 25 50 75 100`. Ở mức 100 chạy thêm `--gameplay wrong` và `--gameplay timeout --selection-mode burst`. Đối chiếu ACK, kết quả, điểm, sự kiện kết thúc công bố và SQLite.
- Chạy `python3 vb/tests/test_network_broadcast.py --gameplay db-error 2` để kiểm tra rollback khi không ghi được điểm. Dùng DB tạm cho từng ca. [Báo cáo Prompt 11](P11_GAME_ENGINE_REPORT.md).

## Prompt 12 — Bỏ qua, loại và chuyển MAIN

- `make -C vb test` kiểm tra fixture S01–S07, biên giờ, quyền bỏ qua cùng chu kỳ, thứ tự tiếp nhận đảo thứ tự xử lý và timer chuyển vai cũ.
- Dùng `python3 vb/tests/test_network_broadcast.py 2 10 25 50 75 100`, thêm `--gameplay wrong`, `--gameplay skip`, `--gameplay timeout` và `--gameplay skip-all-wrong` cho từng kịch bản. Đối chiếu ACK, thông báo cá nhân, ứng viên MAIN, số thứ tự, số người còn thi và SQLite.
- Chạy với `--gameplay db-error`, `db-error-wrong` và `db-error-skip` trên DB tạm để xác minh lỗi ghi sau các bước chèn lượt/đáp án. Chạy `python3 vb/run_lobby_e2e.py selection_cli` để xác minh lệnh `skip` trên C CLI. [Báo cáo Prompt 12](P12_SKIP_ELIMINATION_REPORT.md).

## Prompt 13 — Vòng đời trận

- `make -C vb test` kiểm tra biên chu kỳ, đếm một lần, hạng đồng điểm, chống lưu trùng và rollback kết quả chung cuộc.
- Chạy `python3 vb/tests/test_match_lifecycle_v13.py cycle 100`, `over20 4`, `elim 100`, `transfer 100` và các mức `elim` từ 2 đến 75. Dùng ngân hàng tạm và timer production.
- Các chế độ `empty`, `exhaust`, `sole`, `db-error` và `repeat` xác minh hết câu trong hai pha, một SUB thắng, rollback chốt trận và ba trận liên tiếp gồm bỏ qua thắng và tất cả bị loại. [Báo cáo Prompt 13](P13_MATCH_LIFECYCLE_REPORT.md).

## Prompt 14 — Reconnect, snapshot và chat

- Chạy `python3 vb/tests/test_reconnect_chat_v13.py 2 10 50 100` và `python3 vb/tests/test_reconnect_chat_v13.py --successor 4` trên Ubuntu. Các ca tự mở cổng và DB tạm.
- Kiểm tra route cũ, TCP reset, thời hạn MAIN/SUB, giữ xác nhận đáp án và bỏ qua, lỗi quyền, chat UTF-8 và chat khóa, kết quả chung cuộc và SQLite. Chạy thêm unit C, Auth, Lobby V1.3, broadcast và vòng đời nhiều trận. [Báo cáo Prompt 14](P14_RECONNECT_CHAT_REPORT.md).

## Prompt 15 — SQLite, lịch sử và BXH tổng

- Chạy `python3 vb/tests/test_history_leaderboard_v13.py actual` và `actual100` với DB tạm. Kiểm tra quyền truy cập, phân trang, trận commit, rollback và restart. `load` dùng 100 client và 10.000 hàng kết quả mẫu, truy vấn trên WAL khi writer chưa commit.
- Chạy `python3 vb/tests/test_history_leaderboard_v13.py migration --legacy-server /path/to/p14/bin/server` để tạo DB bằng binary giai đoạn trước, sao chép, chạy nâng cấp hai lần và xác minh bản sao lỗi rollback. Unit C kiểm tra khóa token, phiên còn hiệu lực khi insert lỗi, đọc page và không chốt trận trùng. [Báo cáo Prompt 15](P15_DATABASE_LEADERBOARD_REPORT.md).


## Chạy lại các ca Prompt 16 trên Ubuntu

Từ `vb/`, sau khi build server, chạy `python3 tests/test_network_broadcast.py --ready-burst --selection-mode burst --gameplay timeout 100`, `python3 tests/test_history_leaderboard_v13.py load` và `python3 tests/test_silent_capacity_v13.py` theo hướng dẫn của runner. Soak dùng `python3 tests/soak_backend_v13.py --players 100 --seconds 3600 --db DUONG_DAN_DB_MOI`. Runner yêu cầu DB chưa tồn tại. Đối chiếu log, exit code và mốc done trước khi kết luận. [Số đo](BACKEND_PERFORMANCE_REPORT.md) · [Bảo mật](BACKEND_SECURITY_REPORT.md).


## Prompt 16E

Trên Ubuntu, chạy ARENA_QA_METRICS=1 python3 tests/test_slow_roster_v13.py để quan sát roster khi 3 trong 100 client tạm ngừng đọc. Dùng biến đó với chạy burst và soak để lấy FIFO. Runner soak ghi file server.log cạnh DB. Dùng hai cửa sổ đo cô lập cho so sánh p95. [Checkpoint 16E](P16E_BACKEND_REMEDIATION_REPORT.md).


## Prompt 17 — WebSocket Gateway

Chạy npm test trong gateway/ để kiểm tra config, framing UTF-8, thứ tự, Origin, timeout, close và backpressure bằng mock riêng. Chạy gateway/tests/arena_integration.py để đối chiếu cùng bộ luật V1.3 với C Server thật ở các nấc 2, 10, 25, 50, 75, 100. Mode full kiểm tra GAME_FINISHED, dữ liệu và restart, mode capacity kiểm tra WebSocket thứ 101 ở C Server, mode rtt so sánh cùng VM. Xem [cách chạy](../gateway/README.md).


## Prompt 18 — Nền tảng frontend

Chạy npm run lint, npm run typecheck, npm test, npm run build và npm run test:e2e trong frontend/. Unit dùng mock WebSocket cho lifecycle, Strict Mode, event cũ, số lớn, snapshot và logout. Chromium kiểm tra route guard, một WebSocket cho Strict Mode, auth/JOIN/GET_LOBBY/BXH/logout với C Server thật và production preview. [Quy trình test](../frontend/README.md).
