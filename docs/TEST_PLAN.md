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

## Prompt 17B — Transport và shutdown

Trên Ubuntu, build C Server và Gateway, chạy unit Gateway, rồi chạy tuần tự `python3 gateway/tests/arena_integration.py <args>` từ root với `load 2`, `load 10`, `load 25`, `load 50`, `load 75`, `load 100`, `full`, `reconnect 4`, `capacity`, `database`, `rtt` và `direct 100`. Dùng `NODE_BINARY` nếu Node nằm ngoài PATH. Chuẩn bị `websocket-client` trong môi trường test như Prompt 17.

Bắt buộc mọi event `shutdown` có `activeWS=0`, `activeTCP=0`, `activeRoutes=0`, `bufferedBytes=0` và `overloads=0`. `full` có hai shutdown, `direct 100` không chạy Gateway. Các ca capacity/reconnect phải khớp số lượng và reason đã xác định. Runner đọc breakdown `closes` và đối chiếu với `transportErrors` trước khi trả mã 0. Giữ các lỗi dự kiến trong số liệu để phát hiện lỗi dư. [Báo cáo Prompt 17B](P17B_GATEWAY_TRANSPORT_REPORT.md)


## Prompt 18B — Ngân hàng câu hỏi

QB01–QB25 dùng vb/tests/test_question_bank.py với nguồn riêng. Trên Ubuntu chạy --mode data, --mode exhaust, --mode empty, --mode elim --players N --ws và --mode transfer --players 100 --ws. Test đọc đáp án từ dữ liệu server-side, kiểm tra thông điệp công khai và SQLite. [Lệnh đầy đủ](QUESTION_BANK.md).

## Prompt 19 — Visual QA và hồi quy frontend

Chạy `npm ci`, lint, typecheck, unit và build trong `frontend/`. Playwright `ui-preview.spec.ts` phủ UI01–UI26 bằng dữ liệu mẫu, gồm 36 tổ hợp màn hình/viewport và ảnh chụp. `browser.spec.ts` phủ UI27 bằng Chromium, Gateway Windows và C Server QA trên Ubuntu, gồm auth, roster, Ready, BXH, logout, dọn WebSocket và route production. [Lệnh chạy](../frontend/README.md) · [Ma trận nghiệm thu](P19_UI_DESIGN_REPORT.md)

## Prompt 20 — Authentication, Home và BXH

Ma trận 52 mã chạy với Chromium, transport mô phỏng riêng và Gateway/C Server thật trên SQLite QA. Sau nhóm Prompt 20, chạy lại `browser.spec.ts` và `ui-preview.spec.ts` để kiểm tra UI01–UI27. [Báo cáo và lệnh chạy](P20_AUTH_HOME_LEADERBOARD_REPORT.md)

## Prompt 21 — Tích hợp phòng chờ

- Chạy `p21-lobby.spec.ts` qua năm C Server QA riêng để kiểm tra hai hoặc ba browser context, mất kết nối, tải hỗn hợp 2 Chromium + 98 bot và JOIN từ route chưa xác thực.
- Chạy `p21-transport.spec.ts` để chủ động đổi thứ tự ACK/roster, đóng socket đang chờ Ready và gửi tick từ lượt đếm ngược cũ. Preview tiếp tục có bộ UI01–UI27 riêng.
- Chạy tuần tự `gateway/tests/p21_lobby_load.py` ở 2, 10, 25, 50, 75, 100 và 101. Kiểm tra JOIN/Ready, roster hội tụ, một lần mở trận, câu hỏi đầu tiên, dọn route và kết nối thay thế sau khi có slot. Giữ số lỗi giao vận có chủ đích trong bộ đếm.
- Đo độ trễ, tài nguyên, kiểm SQLite QA và rà bundle production. Chạy hồi quy Prompt 18–20 trước khi ghi kết quả. [Ma trận JOIN/LOB/START/CHAT/FLOW, fixture và lệnh](P21_LOBBY_INTEGRATION_REPORT.md)

## Prompt 22 — Gameplay Web

- Chạy `p22-gameplay.spec.ts` trên SQLite QA, qua Chromium, Gateway và C thật. Bao phủ chọn lại, timeout, skip, chuyển MAIN, chu kỳ 20 lượt, lượt 21, kết thúc và ca hỗn hợp 100 người.
- Chạy `p22-transport.spec.ts` để chủ động chèn ACK trễ, đổi giờ hệ thống và trì hoãn timer. Dữ liệu Browser QA mô phỏng dành riêng cho kiểm thử.
- Chạy `test_question_bank.py --mode elim --players <mức> --ws` tuần tự qua sáu mức. Đối chiếu kết quả chốt trong SQLite, thứ hạng, quyền nhận, số kết nối và tài nguyên dọn sau ca. [Báo cáo Prompt 22](P22_GAMEPLAY_INTEGRATION_REPORT.md)

## Prompt 23 — Kết quả, lịch sử và reconnect

- Chạy `p23-real.spec.ts` với listener QA riêng cho khôi phục trước/sau ACK, skip, đổi MAIN, quyền đọc lịch sử, restart và ca hỗn hợp 100 người.
- Chạy reconnect Gateway tuần tự 2–100, kiểm SQLite, theo dõi loại lỗi giao vận và xác minh route đã trả slot. Ca O05 quan sát giới hạn khi route cũ vẫn giữ slot.
- Rà hồi quy 18–22, snapshot và bundle production. [Ma trận 68 mã](P23_RESULTS_HISTORY_RECONNECT_REPORT.md)

## Prompt 24 — Nghiệm thu cuối hệ thống

Kiểm tra triển khai từng lớp, hồi quy C/Gateway/Chromium, 6 nấc WebSocket, tải Chromium tăng dần, soak Web thật tối thiểu 1.800 giây, SQLite và vận hành backup/restore. Người dùng cập nhật tiêu chí Prompt 24 xuống 30 phút ngày 12/12/2026. Soak chốt trận đang diễn ra trước khi dừng. Tất cả fixture và đo tải dùng DB QA. Xem [ma trận 69 mã](FINAL_SYSTEM_TEST_REPORT.md) và [hiệu năng](SYSTEM_PERFORMANCE_REPORT.md).

Để tái hiện soak hoặc tải Chromium, dùng bản sao source và SQLite QA mới. Trên Ubuntu, chạy binary C với cổng loopback riêng và file `p22-qa-<port>.db`. Khi schema đã có, chạy `python3 vb/tests/p22_seed_gameplay.py <đường-dẫn-DB-QA>`. Mở tunnel SSH cho cổng tương ứng. Windows dùng các cổng Web/Gateway QA, build frontend theo `VITE_WS_URL` của Gateway QA, build Gateway và đặt `TCP_HOST=127.0.0.1`.

```powershell
$env:ARENA_E2E_GATEWAY_PORT = '33724'
$env:ARENA_E2E_PREVIEW_PORT = '34724'
$env:ARENA_E2E_DEV_PORT = '35724'
$env:VITE_WS_URL = 'ws://127.0.0.1:33724/ws'
$env:TCP_HOST = '127.0.0.1'
$env:P24_SOAK_TCP = '43531'
$env:P24_SOAK_SECONDS = '1800'
$env:P24_SOAK_PLAYERS = '100'
npm.cmd run build
npm.cmd run test:e2e -- p24-soak.spec.ts --workers=1
```

Đặt `P24_BROWSER_TCP` tới database QA khác và `P24_CHROMIUM_COUNT` theo nấc khi chạy `p24-browser-load.spec.ts`. Mỗi nấc dùng context độc lập, đăng ký, đăng nhập, JOIN, Ready và gửi đáp án từ UI. Các ca 100 chạy tuần tự. Sau khi chạy, giữ log exit và đối chiếu SQLite trước khi dọn QA.

Ca đối chứng Gateway Ubuntu đặt thêm `P24_SOAK_GATEWAY_SNAPSHOT=/home/van/LTM-Arena100-p24/run.<id>`. Chuẩn bị C và `gateway/dist` trong snapshot, với dependency theo lockfile, Node QA ở đường dẫn đã nêu trong runner và cổng TCP loopback tại Ubuntu. Tunnel forward riêng cổng WS của Gateway Ubuntu về Windows. Runner gọi Gateway QA qua SSH BatchMode và trao đổi lệnh kiểm metrics/shutdown bằng stdin/stdout.

### Prompt 24G

Kiểm tra ba lượt JOIN burst đủ 100 và ba lượt JOIN theo nhóm 12 trên Gateway Windows–Ubuntu Host-Only. Chạy ba trận 100 người liên tiếp và xác nhận SQLite trước khi bắt đầu soak. So sánh Ready và History trước/sau tối thiểu ba lần với từng đường TCP và WebSocket, dùng cùng runner và cùng cỡ dữ liệu.

Soak 24G dùng `P24_SOAK_SECONDS=600`, `P24_SOAK_PLAYERS=100`, `TCP_HOST=192.168.56.102` và `P24_SOAK_TCP` đặt tới cổng C QA Host-Only. Đặt `P24G_OFFICIAL_BANK` tới bản ngân hàng riêng có checksum đã duyệt và import vào DB QA tương ứng. Runner Windows xuất checkpoint khi đủ tải, ghi các trận và dừng sau khi chốt trận đang diễn ra ở mốc đủ 600 giây. Lấy mẫu tài nguyên mỗi phút, ghi thông báo ở đầu, phút 5 và phút 10. Đối chiếu `integrity_check`, `foreign_key_check`, 0 trận ACTIVE và 0 route, socket, byte chờ sau dừng. [Báo cáo soak](P24G_SOAK_REPORT.md)
