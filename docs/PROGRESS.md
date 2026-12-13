# Tiến độ

- **Hoàn tất khảo sát.** Đã đối chiếu hai thư mục và ghi phát hiện trong [PROJECT_AUDIT.md](PROJECT_AUDIT.md).
- **Hoàn tất chuẩn hóa tài liệu.** Đã đồng bộ hai Word, đối chiếu SHA-256 và nội dung luật, cập nhật hướng dẫn, giao thức và roadmap.
- **Đã kiểm tra môi trường và chạy bộ test nền.** Kết quả và lỗi còn mở được ghi bên dưới.
- **Giai đoạn sau.** Lõi C theo V1.3, Gateway, Web Game 2D, Playwright và tải đầu cuối.

Xem [lộ trình](IMPLEMENTATION_PLAN.md) và [quyết định còn mở](DECISIONS.md).

## Kiểm tra môi trường phát triển

Chạy trên Ubuntu 24.04.5 LTS qua SSH từ Windows, với GCC 13.3.0, Make 4.3 và thư viện phát triển SQLite/libcrypt. Source được chuyển qua SCP vào thư mục tạm. Runner dùng database tạm cho từng bộ test.

| Lệnh trên bản sao của vb/ | Kết quả |
| --- | --- |
| make server client | Build cả hai thành công. |
| make test | Bảy binary C trả mã 0. Makefile dừng nếu test lỗi. |
| bash run_e2e.sh | Auth E2E qua cả tám ca, gồm đăng nhập sai, phiên sai và kiểm tra sau đăng xuất. |
| python3 run_lobby_e2e.py | Mã 1. JOIN_LOBBY_RESULT thành công, sau đó client hết hạn chờ LOBBY_UPDATED. Giữ assertion của lobby. Các ca START_GAME, chọn MAIN và gửi đáp án phía sau chưa chạy trong lần này. |
| python3 run_lobby_e2e.py stress | 2/2, 10/10, 25/25, 50/50 và 100/100 kết nối TCP nhận phản hồi JSON đúng cho phiên không hợp lệ. Ca nhiều bản tin, ngắt kết nối giữa bản tin và phục hồi đều qua. |

Stress test đo khả năng phục vụ TCP đồng thời. Nghiệm thu trận có 100 người chơi đã xác thực vẫn còn mở.

Đã gỡ mật khẩu SSH khỏi README. Rà soát theo mẫu trên 5 commit cục bộ có thể truy cập từ refs/reflog không phát hiện bản ghi mật khẩu SSH. Lịch sử Git được giữ nguyên.

## Skill riêng của Arena100

Đã thêm sáu skill cho luật, backend, database, multiplayer, frontend và kiểm thử. Xem [bảng chọn skill](../AGENTS.md#chọn-skill-theo-nhiệm-vụ). Đợt này cập nhật hướng dẫn, chưa chạy lại kiểm thử ứng dụng.

## Chốt luật V1.3

D01–D06 đã được người dùng duyệt và đưa vào Word V1.3, bản Markdown và báo cáo thiết kế V1.3. Đã cập nhật tài liệu kỹ thuật, hướng dẫn agent, skill dự án và đặc tả kiểm thử. Các ca V1.3 chưa chạy trong đợt tài liệu. Lỗi Lobby E2E và nghiệm thu một trận 100 người đã xác thực vẫn còn mở.

## Prompt 08 — Baseline Backend C

Đã chạy thật trên Ubuntu ngày 02/12/2026. Build sạch, 7/7 binary test C, Auth E2E và tải TCP đều qua. Lobby E2E vẫn thiếu LOBBY_UPDATED. Đối chứng xác nhận 100 TCP/100 phiên/100 join và 100 đáp án lượt đầu, nhưng 0/100 bản tin kết quả hoàn chỉnh. Ca hai người thiếu GAME_FINISHED, trạng thái SQLite vẫn ACTIVE. Backend V1.3 chưa triển khai. Xem [báo cáo baseline](BASELINE_TEST_REPORT.md).

## Prompt 08B — Hạ tầng TCP và broadcast

Đã triển khai giới hạn frame 64 KiB, kiểm tra serializer, FIFO theo kết nối, CLI JSON-line và phát LOBBY_UPDATED sau JOIN. Đối chiếu số liệu, ca đã chạy và điểm còn mở tại [báo cáo mạng](NETWORK_FIX_REPORT.md). Phạm vi giữ gameplay hiện tại.

## Prompt 09 — Phòng chờ chạy thực tế

Đã chạy trên Ubuntu. Build sạch, 7 nhóm C, Auth E2E, Lobby E2E, Lobby V1.3 E2E, CLI và hồi quy mạng đều qua. Ba lượt 100 người đều nhận roster, Ready, countdown, số thứ tự duy nhất và chuyển đúng một lần sang pha chọn MAIN. Các bản tin kết quả lượt đầu của 08B tiếp tục qua. O01/O02 giữ trạng thái chờ duyệt. [Báo cáo Prompt 09](P09_LOBBY_REPORT.md).

## Prompt 10 — Lựa chọn MAIN

Đã chạy trên Ubuntu qua SSH key. Build sạch, 7/7 nhóm C, Auth, Lobby, Lobby V1.3, CLI, stress TCP, hồi quy broadcast và các ca chọn MAIN đều qua trong phạm vi kiểm thử. Ba lượt 100 người đều phân vai 1 MAIN và 99 SUB. ASan/UBSan cho `test_lobby` trả mã 0. Ca hết câu và lỗi SQLite đã xác nhận dừng kỹ thuật. Chốt kết quả D01/D02, `GAME_FINISHED` và reconnect thuộc các giai đoạn sau. Prompt 11 là mốc kế tiếp. [Báo cáo Prompt 10](P10_MAIN_SELECTION_REPORT.md).

## Prompt 11 — Deadline và điểm V1.3

Đã triển khai lượt gameplay đầu tiên từ 0 điểm, hai deadline monotonic MAIN/SUB 30/15 giây, công thức điểm nguyên và công bố kết quả 5 giây. Giao dịch SQLite phải thành công trước khi cập nhật điểm và công bố. Ubuntu đã chạy build, unit, sanitizer, E2E, rollback khi lỗi ghi và ba kịch bản tải 100 người. Mỗi kịch bản nhận kết quả và bảng điểm đủ 100/100. Sau công bố server dừng ở điểm chuyển giao. Prompt 12 xử lý bỏ qua, loại và chuyển vai. Prompt 13 xử lý kết thúc và xếp hạng. [Báo cáo Prompt 11](P11_GAME_ENGINE_REPORT.md).

## Prompt 12 — Bỏ qua, loại và chuyển MAIN

Đã triển khai quyền bỏ qua một lần, loại và thu hồi quyền thi, chọn MAIN kế nhiệm theo sequence nhận đáp án. Ubuntu đã chạy 7 nhóm C, ASan/UBSan, Auth, Lobby, chọn MAIN, CLI, rollback ba nhánh và tải 2–100 người. Cả ba ca 100 người nhận đủ kết quả và bảng điểm, nhất quán với SQLite. Đã kiểm tra route lượt kế tiếp bằng fixture C. Điều phối nhiều lượt, `GAME_FINISHED` và xếp hạng thuộc Prompt 13. [Báo cáo Prompt 12](P12_SKIP_ELIMINATION_REPORT.md).

## Prompt 13 — Vòng đời trận và xếp hạng

Đã chạy trọn vòng đời qua TCP trên Ubuntu ở các mức 2–100 người. Một trận 100 người đủ 20 lượt và cả 100 nhận `GAME_FINISHED`. Trận 21 lượt chuyển MAIN sau lượt 20. Ba trận liên tiếp giữ nguyên kết nối và phiên với ba match ID riêng. Đã kiểm tra SQLite chốt một lần, rollback và đồng hạng. Reconnect và các hợp đồng cho lịch sử/BXH tổng thuộc giai đoạn tiếp theo. [Báo cáo Prompt 13](P13_MATCH_LIFECYCLE_REPORT.md).

## Prompt 14 — Reconnect, snapshot và chat

Đã kiểm thử TCP trên Ubuntu ở các mức 2, 10, 50 và 100 người. Ca 100 hoàn thành hai lượt, với 11 reconnect hợp lệ và 4 lần từ chối đúng quyền. Ca riêng 4 người xác nhận reconnect trong công bố MAIN kế nhiệm. Phòng chờ và countdown giữ quyết định O01/O02. Hạn chế ở đủ 100 socket được ghi trong báo cáo. [Báo cáo Prompt 14](P14_RECONNECT_CHAT_REPORT.md).

## Prompt 15 — SQLite, lịch sử và BXH tổng

Đã chạy migration v2 trên bản sao DB và thử rollback. Token phiên dùng RNG hệ điều hành, với transaction bảo toàn phiên đang dùng nếu lần tạo mới lỗi. Lịch sử, chi tiết và BXH tổng đã kiểm tra qua trận TCP 100 người, ba trận liên tiếp, trận ép lỗi và restart. Bài tải 10.000 kết quả đo BXH và lịch sử với 100 client đồng thời. [Báo cáo Prompt 15](P15_DATABASE_LEADERBOARD_REPORT.md).

## Prompt 16A — Hồi quy chức năng

Clean build, bảy nhóm C và 15 mục hồi quy chạy mã 0 trên Ubuntu. Log tại `/home/van/LTM-Arena100-p16/A.dxugXgdg/qa.log`. Đã đối chiếu Word V1.3 và PDF barem. [Ma trận](BACKEND_REQUIREMENTS_TRACEABILITY.md) · [Báo cáo nghiệm thu](P16_BACKEND_ACCEPTANCE_REPORT.md).

## Prompt 16B — Bảo mật và reconnect

Router kiểm tra `type` ở gốc; JOIN và LOGOUT xác thực phiên của chính route. Build, Auth, proxy im lặng và reconnect 100 trả mã 0. Proxy xác nhận tự reconnect ở trần socket chưa đạt, đã ghi O05. ASan và UBSan qua các ca server đã chạy. TSan bị runtime chặn. [Các kết quả và log](BACKEND_SECURITY_REPORT.md).

## Prompt 16C–D — Đo tải và nghiệm thu

Build trên Ubuntu sau tối ưu TCP và SQL trả mã 0, cùng hai ca benchmark 100 client. Ready và BXH chưa đạt mục tiêu p95. Soak 3.600 giây đang chạy, checkpoint nằm trong báo cáo nghiệm thu. Backend chưa đủ điều kiện chuyển Prompt 17. [Số đo](BACKEND_PERFORMANCE_REPORT.md) · [Nghiệm thu](P16_BACKEND_ACCEPTANCE_REPORT.md).


## Prompt 16E

Ứng viên 16E gộp roster Ready theo nhịp timer, cache BXH TEMP, thêm thống kê FIFO và qua ca TCP Windows–Ubuntu. Soak bản cuối PASS sau 3.622,03 giây với 85 trận. Ready ACK p95 114,61 ms và BXH p95 128,40 ms trong đo cô lập 100 người. O05 vẫn chờ quyết định. [Checkpoint 16E](P16E_BACKEND_REMEDIATION_REPORT.md).


## Prompt 17 — WebSocket Gateway

Gateway PASS trong phạm vi tích hợp, mỗi WebSocket có TCP riêng. Đã qua trận 100 người, các nấc tải, reconnect thường và Windows–Ubuntu. Người dùng đồng ý hoãn phần nghiệm thu Backend còn thiếu. [Báo cáo P17](P17_GATEWAY_REPORT.md) · [Technical Debt](TECHNICAL_DEBT.md).


## Prompt 18 — Nền tảng frontend

Nền tảng React ở frontend/, đã chạy Chromium qua Gateway Windows và C Server Ubuntu. Có router, runtime wire validation, Zustand, trang debug dev-only và các lệnh kiểm tra. [Báo cáo Prompt 18](P18_FRONTEND_SETUP_REPORT.md).

## Prompt 17B — Transport Gateway

Gateway ghi nguyên nhân đóng theo pha và mã WS. Fixture đóng WS có bắt tay và đợi TCP drain trước khi C Server dừng. Ubuntu qua 8 unit và 12 integration sau một lần chạy lại ca 10 người do timeout countdown. Các ca đạt có 0 lỗi transport ngoài dự kiến. Đã kiểm toán 29 shutdown về idle. [Báo cáo và mã thoát](P17B_GATEWAY_TRANSPORT_REPORT.md)


## Prompt 18B — Ngân hàng câu hỏi

Đã tạo ngân hàng riêng 1.000 câu, validator và importer. Bản bàn giao qua QB01–QB25 và đủ sáu nấc WebSocket, gồm trận 100 người, chuyển MAIN và reconnect. C Server dùng schema/protocol hiện có. [Kết quả Prompt 18B](P18B_QUESTION_BANK_REPORT.md).

## Prompt 19 — Design System và giao diện

Hoàn thành sáu màn hình, component chung và preview riêng. Chromium qua 10/10 ca, gồm hồi quy qua Gateway Windows và C Server Ubuntu. Kiểm tra 36 tổ hợp màn hình/viewport và chụp 11 ảnh. Roster 100 vị trí và các trạng thái gameplay được kiểm tra bằng preview. Bằng chứng tải trận thật 100 người vẫn ở Prompt 18B. [Báo cáo và ma trận UI01–UI27](P19_UI_DESIGN_REPORT.md) · [Ảnh chụp](SCREEN_DESIGN.md)

## Prompt 20 — Authentication, Home và BXH

Prompt 20 hoàn thiện xác thực, phiên, Home và BXH trên C Server. Lượt kiểm thử có SQLite QA rỗng, một người, 23 người, đồng hạng qua ranh giới trang và restart C Server. [Nghiệm thu Prompt 20](P20_AUTH_HOME_LEADERBOARD_REPORT.md)

## Prompt 21 — Lobby, Ready, chat và START

Hoàn thiện tham gia, đồng bộ roster, rời phòng, Ready, chat, countdown và bàn giao sang GamePage. Tải 2–100 qua Gateway, kết nối thứ 101 và ca hai Chromium với 98 bot đã chạy trên C Server thật. Nghiệm thu trình duyệt dùng Ubuntu QA container khi VM mất SSH. Prompt 22 tiếp nhận câu hỏi chọn MAIN đầu tiên. Prompt 23 tiếp nhận khôi phục giữa trận. [Nghiệm thu Prompt 21](P21_LOBBY_INTEGRATION_REPORT.md)

## Prompt 22 — Gameplay Web

GamePage nhận câu, vai, điểm và kết quả qua cùng store và WebSocket. C kiểm tra deadline, ACK, tính điểm, chuyển MAIN và commit SQLite. Đã chạy các trận WebSocket với ngân hàng chính thức trên VM Ubuntu, gồm trận đủ 100 người. [Kết quả, giới hạn và bằng chứng](P22_GAMEPLAY_INTEGRATION_REPORT.md)

## Prompt 23 — Kết quả, lịch sử và reconnect

Web đọc kết quả sau commit và dữ liệu lịch sử theo phiên. Reconnect khôi phục vai, điểm, roster, quyền và phần deadline còn lại dựa trên C Server. Đã đạt 68 mã, tải 2–100 và ca hai Chromium với 98 bot. O05 vẫn mở khi route im lặng giữ slot. [Báo cáo Prompt 23](P23_RESULTS_HISTORY_RECONNECT_REPORT.md)

## Prompt 24 — Nghiệm thu và vận hành

Đã dựng môi trường Windows–Ubuntu nội bộ và nạp 1.000 câu hỏi. Soak 30 phút đạt trên Gateway Ubuntu QA với 100 người và 39 trận. Kiểm thử Gateway Windows ở trần 100 còn ghi `UPSTREAM_CLOSED`. Windows hoàn thành trận với 25 Chromium. [Báo cáo cuối](P24_FINAL_ACCEPTANCE_REPORT.md) · [Ma trận](FINAL_SYSTEM_TEST_REPORT.md) · [Hướng dẫn chạy](FINAL_DEPLOYMENT_GUIDE.md)

## Prompt 24G — Khắc phục giao vận và tái nghiệm thu

Đã xác minh dispatcher C hết hạn gửi ở Host-Only khi FIFO còn dưới giới hạn. Bản QA chuyển gửi TCP Ubuntu sang nonblocking và gộp các snapshot JOIN chưa gửi. Đã đạt ba lượt burst, ba lượt theo nhóm 12, ba trận liên tiếp 100 người, soak 652,34 giây, 12 ca tích hợp Gateway và 47 Playwright. Đã dọn listener QA và xác nhận 32 DB toàn vẹn. Bốn ngưỡng hiệu năng vẫn FAIL. O05, L3, TSan và xác minh leak khi shutdown đầy đủ còn mở. Bản đang vận hành trên Ubuntu tiếp tục phục vụ ở cổng 8080. [Báo cáo 24G](P24G_FINAL_REPORT.md)

## Prompt 25 — Đóng gói và smoke

Đã chuẩn hóa README, tạo hai ZIP và manifest, build từ bản giải nén mới và chạy một trận Chromium hai người trên DB QA. Sau restart vẫn đọc được điểm và lịch sử. Đã diễn tập script deploy và xác minh backup online của DB vận hành. Chuyển release chính thức còn BLOCKED vì một kết nối Chrome qua Gateway. [Báo cáo bàn giao](P25_FINAL_SUBMISSION_REPORT.md)
