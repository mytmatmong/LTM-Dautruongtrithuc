# Lộ trình triển khai

| Giai đoạn | Phạm vi và tiêu chí nghiệm thu |
| --- | --- |
| 0. Tài liệu | Đối chiếu SHA-256 hai Word, kiểm đủ điều khoản, cập nhật hướng dẫn và roadmap. |
| 1. Phòng chờ và chọn MAIN | Kiểm thử nền C. Triển khai số thứ tự, Ready, đếm ngược và chọn MAIN. Kiểm chứng 2–100 người, thứ tự nhận đáp án và các pha thời gian. Áp dụng D06 cho một phòng/một trận, D04 cho quyền chủ phòng và D05 cho Ready/đếm ngược. Các tình huống đổi thành viên hoặc Ready trong đếm ngược vẫn chờ quyết định. |
| 2. Lượt, điểm và kết quả | Triển khai đúng/sai/bỏ qua, loại, đổi MAIN, chu kỳ 20 lượt, lịch sử và BXH trận. Đối chiếu công thức và ca biên. Áp dụng D01/D02 khi cạn câu hỏi. Sau khi lưu kết quả SQLite nhất quán, triển khai D03 và kiểm tra đồng hạng, ghi trùng, khởi động lại. |
| 3. Phiên và độ bền | Triển khai nối lại, quyền sau khi loại, chat theo pha, chấm đúng một lần. Chạy hồi quy TCP và ghi bằng chứng tải 2–100 client. |
| 4. Gateway | Node.js WebSocket ↔ C TCP. Kiểm thử chuyển tiếp hai chiều, lỗi dữ liệu và vòng đời kết nối. |
| 5. Web Game 2D | React, TypeScript, Vite, Tailwind CSS. Playwright kiểm tra tài khoản, lobby, trận và kết quả. Xác minh tải 100 người đầu cuối. |

Cập nhật CLI, PROTOCOL và test theo mỗi thay đổi wire. Xem [kế hoạch kiểm thử](TEST_PLAN.md) và [các quyết định còn mở](DECISIONS.md).

## Mốc trước Prompt 09

Prompt 08B xử lý framing và broadcast trên gameplay hiện có. Dùng [báo cáo mạng](NETWORK_FIX_REPORT.md) làm mốc đối chứng trước khi triển khai Ready/Countdown ở Prompt 09. GAME_FINISHED và chốt kết quả trận vẫn thuộc Prompt 13.

## Điểm bàn giao sau Prompt 09

Prompt 09 triển khai phần phòng chờ đã chốt theo D04–D06 và chuyển giao vào câu hỏi chọn MAIN hiện có. Prompt 10 mới xử lý lựa chọn MAIN theo V1.3. Trước khi mở rộng hành vi chủ phòng hoặc thay đổi roster trong đếm ngược, chốt O01/O02 trong [DECISIONS.md](DECISIONS.md).

## Chuyển giao sau Prompt 10

Đã triển khai chọn MAIN trong 15 giây mỗi câu, thử câu kế tiếp nếu chưa có người đúng, công bố 5 giây và chuyển sang lượt thi đầu tiên. Prompt 11 xử lý điểm khởi đầu và thời lượng gameplay. Prompt 12 xử lý chấm điểm, bỏ qua và chuyển vai. Prompt 13 xử lý kết thúc trận, chốt D01/D02 và GAME_FINISHED. Prompt 14 xử lý reconnect, Prompt 15 xử lý lưu trận và BXH, Prompt 16 xử lý nghiệm thu tải và tối ưu. [Báo cáo Prompt 10](P10_MAIN_SELECTION_REPORT.md).

## Chuyển giao sau Prompt 11

Đã có điểm nguyên, deadline 30/15 giây, nhánh chấm MAIN đúng/sai và giao dịch lịch sử. Server dừng tại điểm chuyển giao sau 5 giây công bố. Prompt 12 tiếp tục với bỏ qua, loại người chơi, chuyển vai và vòng đời lượt kế tiếp. Prompt 13 tiếp tục với kết thúc trận, điểm mang về và xếp hạng. [Báo cáo Prompt 11](P11_GAME_ENGINE_REPORT.md).

## Chuyển giao sau Prompt 12

Điểm chuyển giao giữ người còn quyền thi, lượt đã chấm, MAIN hiện tại, generation MAIN và kết quả nghiệp vụ chờ kết thúc. Prompt 13 nối chu kỳ 20 lượt, đặt lại bộ đếm chu kỳ theo vai, lấy câu hợp lệ kế tiếp hoặc chốt trận và phát `GAME_FINISHED`. [Báo cáo Prompt 12](P12_SKIP_ELIMINATION_REPORT.md).

## Chuyển giao sau Prompt 13

Server tự mở lượt, kết thúc hợp lệ và chuẩn bị phòng trống cho trận tiếp theo sau commit. SQLite có kết quả theo trận và người chơi để Prompt 15 sử dụng khi bổ sung lịch sử và BXH tổng. Prompt 14 tiếp tục với phục hồi phiên thi đấu và quyền nhận sự kiện khi kết nối lại. [Báo cáo Prompt 13](P13_MATCH_LIFECYCLE_REPORT.md).

## Chuyển giao sau Prompt 14

C Server đã có reconnect theo tài khoản, snapshot và chat theo pha trên TCP. Prompt 15 tiếp tục lịch sử và BXH tổng. O01–O03 giữ nguyên. [Báo cáo Prompt 14](P14_RECONNECT_CHAT_REPORT.md).

## Chuyển giao sau Prompt 15

SQLite schema v2 và hợp đồng đọc lịch sử/BXH tổng đã có. Prompt 16 tiếp tục đo tải dài hạn, độ trễ truy vấn lớn hơn và cạnh tranh đọc/ghi. Các quyết định về kết quả legacy và O01–O03 vẫn mở. [Báo cáo Prompt 15](P15_DATABASE_LEADERBOARD_REPORT.md).


## Cổng nghiệm thu trước tích hợp

Prompt 16 tổng hợp bằng chứng và chốt các mục còn thiếu trong [báo cáo nghiệm thu](P16_BACKEND_ACCEPTANCE_REPORT.md). Phạm vi reconnect đủ 100 socket xem O05. [Hợp đồng tích hợp Gateway](GATEWAY_INTEGRATION_GUIDE.md) mô tả giai đoạn kế tiếp.


## Prompt 17 — WebSocket Gateway

Prompt 17 triển khai Node.js/TypeScript Gateway. Hạng mục 16/16E được phép hoãn để tích hợp, các quyết định còn mở nằm trong [Technical Debt](TECHNICAL_DEBT.md). Xem [kết quả Gateway](P17_GATEWAY_REPORT.md).


## Prompt 18 — Nền tảng frontend

Prompt 18 cung cấp nền tảng React, router, store và WebSocket client. Prompt 19–25 tiếp tục phần thiết kế và tương tác game. [Kiến trúc frontend](FRONTEND_ARCHITECTURE.md) · [Nghiệm thu 18](P18_FRONTEND_SETUP_REPORT.md).


## Prompt 18B — Ngân hàng câu hỏi

Prompt 18B bổ sung nội dung chính thức phía server trước các màn hình game. Nạp câu vào SQLite hiện có, giữ chính sách chọn và deadlines V1.3. [Triển khai ngân hàng](QUESTION_BANK.md).

## Prompt 19 — Design System và giao diện Web Game 2D

Sáu màn hình dùng chung token, layout và component. Production đọc store và socket của Prompt 18. Preview dev độc lập trình bày các trạng thái trận và roster tới 100. [Thiết kế](SCREEN_DESIGN.md) · [Báo cáo Prompt 19](P19_UI_DESIGN_REPORT.md)

Phạm vi bàn giao cho Prompt 20–23 gồm hoàn thiện xử lý tài khoản và lỗi luồng, chi tiết lịch sử, điều phối phòng chờ, bao phủ toàn bộ vòng đời và reconnect bằng browser, đối chiếu kết quả chung cuộc và tải trình duyệt đầu cuối. Các kiểm thử giao diện bám theo hợp đồng hiện hành và quyết định đã phê duyệt trong DECISIONS.

## Prompt 20 — Authentication, Home và BXH

Prompt 20 bàn giao đăng ký/đăng nhập/đăng xuất, route guard, Home và BXH phân trang. Phòng chờ đầy đủ thuộc Prompt 21, gameplay thuộc Prompt 22, khôi phục giữa trận thuộc Prompt 23. [Luồng tài khoản và BXH](FRONTEND_AUTH_LEADERBOARD.md)

## Prompt 21 — Tích hợp phòng chờ

Mốc đã nghiệm thu từ thao tác tham gia ở Home đến màn câu hỏi chọn MAIN trên GamePage. Prompt 22 tiếp nối bằng thao tác trả lời, vai MAIN/SUB, bỏ qua, chuyển vai, kết thúc trận và kết quả. Prompt 23 tiếp nối bằng reconnect giữa trận và kiểm chứng phục hồi snapshot. O01–O03, O05 và các đợt 18C/18D tiếp tục theo quyết định hiện hành. [Báo cáo bàn giao](P21_LOBBY_INTEGRATION_REPORT.md)

## Prompt 22 — Gameplay Web

Phạm vi gồm chọn MAIN, các lượt, skip, chuyển MAIN, người bị loại và kết quả tối thiểu. Prompt 23 tiếp nhận khôi phục giữa trận và lịch sử chi tiết. Prompt 24 tiếp nhận nghiệm thu 100 trình duyệt và soak Web. [Luồng gameplay](FRONTEND_GAMEPLAY.md) · [Bằng chứng Prompt 22](P22_GAMEPLAY_INTEGRATION_REPORT.md)

## Prompt 23 — Kết quả, lịch sử và khôi phục

Web tích hợp kết quả sau commit, phân trang lịch sử và chi tiết, cùng phục hồi snapshot trên route mới cho cùng tài khoản. Prompt 24 tiếp nhận nghiệm thu 100 Chromium và soak Web. [Nghiệm thu Prompt 23](P23_RESULTS_HISTORY_RECONNECT_REPORT.md)

## Prompt 24 — Bàn giao hệ thống

Chốt triển khai Windows–Ubuntu, runtime SQLite và ngân hàng riêng. Nghiệm thu chức năng, tải, độ bền và kịch bản bảo vệ. Dùng [runbook](OPERATION_RUNBOOK.md) khi vận hành và [ma trận](FINAL_SYSTEM_TEST_REPORT.md) để kiểm tra trạng thái từng mã. Các quyết định Oxx vẫn theo [DECISIONS](DECISIONS.md).
