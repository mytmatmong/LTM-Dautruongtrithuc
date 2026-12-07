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
