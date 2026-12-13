# Khảo sát nền dự án

Hai thư mục có cùng cây `vb/`, `Agent_Guide/` và bộ skill. Khi bỏ qua `.git`, 174 file có cùng SHA-256, gồm 172 file skill, PDF và bảng tính đề tài. 33 file chỉ khác LF/CRLF, gồm toàn bộ 28 file trong `vb/`, hai hướng dẫn agent, README, PROTOCOL và .gitignore. Khác biệt nội dung nằm ở hai DOCX V1.2 của thư mục cũ và báo cáo lịch sử của checkout.

Mốc khảo sát là `44a0d94` trên `develop/arena100-v1.2`. `main` và tham chiếu cục bộ `origin/main` cùng commit tại thời điểm khảo sát. Proxy chặn `git ls-remote`, nên chưa xác minh được SHA phía máy chủ.

| Hạng mục | Hành vi cũ và khoảng cách với V1.3 |
| --- | --- |
| Bắt đầu | Đã có giới hạn 2–100. START_GAME đi thẳng vào trận. Cần Ready, số thứ tự duy nhất, đếm ngược 10 giây và kiểm tra lại số người. |
| Chọn MAIN | Đã có 15 giây. Code chọn dự phòng khi không ai đúng và ưu tiên user ID khi trùng timestamp. V1.2 phát câu hỏi khác, dùng thứ tự server nhận hợp lệ và công bố MAIN 5 giây. |
| Lượt | SUB/MAIN hiện dùng 30/60 giây. V1.2 dùng 15/30 giây, đóng khi cả hai phía kết thúc và công bố kết quả 5 giây trước khi chuyển pha. |
| Điểm và loại | Code khởi tạo 1.000 units, lấy điểm tích lũy của SUB sai, có nhánh chia cho SUB sai và cấp điểm dư. V1.2 bắt đầu 0, có thưởng cố định, chỉ chia cho SUB đúng và bỏ dư. SUB sai bị loại ở cả ba nhánh. |
| Bỏ qua và chu kỳ | Code có trường bỏ qua và enum. V1.2 quy định một quyền mỗi MAIN, xử lý loại trừ với gửi đáp án, chu kỳ 20 lượt theo từng MAIN và công bố MAIN mới 5 giây. |
| Kết quả | Có phần dựng GAME_FINISHED nhưng luồng trận chưa đầy đủ. Cần lý do hết câu hỏi riêng, lưu điểm mang về và lập BXH đồng hạng. Code hiện có câu hỏi dự phòng khi truy vấn thất bại. |
| Phiên và quyền | Code có đường vô hiệu hóa phiên khi ngắt kết nối. Cần nối lại trong thời gian còn lại, giữ hành động hợp lệ, khóa chat khi trả lời và thu hồi quyền theo dõi của người bị loại. |

Chưa phát hiện mâu thuẫn trực tiếp giữa luật V1.3 và yêu cầu bắt buộc của Đề 4. Kết quả đã có là tải 100 kết nối TCP. Một trận 100 người đã xác thực chưa được nghiệm thu.

## Bảy skill giữ nguyên

| Skill | Phụ thuộc và cách dùng dự kiến |
| --- | --- |
| banner-design | Python và ui-ux-pro-max có sẵn. Luồng đầy đủ tham chiếu frontend-design, ai-artist, ai-multimodal và chrome-devtools ngoài bộ bảy skill. Dùng cho banner. |
| brand | Node.js. Đồng bộ token tham chiếu design-system qua đường dẫn .claude cần kiểm tra. Dùng cho nhận diện. |
| design | Luồng Gemini khai báo google-genai, Pillow và thông tin xác thực. Luồng xuất hình còn tham chiếu công cụ ngoài bộ bảy skill. Dùng cho logo và icon. |
| design-system | Có brand và ui-styling. Script token dùng Node.js. Luồng slide dùng Python và Chart.js. Dùng cho token giao diện. |
| slides | HTML, design tokens và Chart.js cho slide bảo vệ. |
| ui-styling | Python 3.10+. Luồng shadcn/ui cần Node.js, npm và dự án tương ứng. Dùng cho giao diện và khả năng tiếp cận. |
| ui-ux-pro-max | Python 3 thư viện chuẩn và dữ liệu cục bộ. Dùng cho bố cục, trạng thái và khả năng tiếp cận. |

Phụ thuộc được ghi theo khai báo. Chưa chạy luồng tạo tài sản.

## Sai lệch theo D01–D06

- D01–D02: đường dự phòng chọn câu hỏi chưa phân biệt hết câu hợp lệ với lỗi DB, chưa có kết quả điểm mang về và BXH đúng nhánh này.
- D03: chưa có luồng BXH tổng từ các kết quả hợp lệ, chống cộng trùng và xác minh sau khởi động lại.
- D04: code hiện có kiểm tra chủ phòng trong START_GAME. Cần kiểm thử lại cùng D05 để chứng minh quyền vẫn được kiểm tra ở C Server.
- D05: luồng hiện đi thẳng từ START_GAME tới trận, chưa có Ready và đếm ngược đủ điều kiện. Lobby E2E hiện còn thiếu LOBBY_UPDATED sau khi join.
- D06: một context trận hiện có phù hợp phạm vi một phòng. Cần kiểm chứng giới hạn người chơi, từ chối phòng/trận thứ hai và quyền sau khi bị loại.

## Bằng chứng thực chạy từ Prompt 08

- Build sạch và 7/7 binary C qua. Auth E2E qua, Lobby E2E thiếu LOBBY_UPDATED sau JOIN.
- 100 kết nối đồng thời đều đăng nhập, vào phòng, nhận câu hỏi và nộp đáp án lượt đầu. Client thứ 101 bị đóng ở tầng TCP. Khi giải phóng một slot, client mới vào được.
- Không client nào ở mức 100 đọc được ROUND_RESULT hoặc SCORE_UPDATED hoàn chỉnh. Mỗi client có 8.190 byte không kèm newline sau khi chấm. Ca hai người nhận sự kiện lượt, thiếu GAME_FINISHED và DB giữ trạng thái ACTIVE.
- Source hiện có nhánh ghi session token vào log. Đã lọc log baseline; việc sửa nằm ngoài Prompt 08. Xem [báo cáo baseline](BASELINE_TEST_REPORT.md) cho số liệu và mức độ lỗi.

## Thay đổi mạng Prompt 08B

Hai bộ đệm kết quả 4.096 byte cũ được gửi dù hàm dựng báo lỗi, tạo 8.190 byte không LF. Đường JOIN trước đây thiếu lời gọi phát roster. Prompt 08B sửa serializer, kiểm tra frame, xếp hàng FIFO và điểm phát roster. Kết quả chạy, hạn chế và khoảng cách gameplay xem [báo cáo mạng](NETWORK_FIX_REPORT.md). Các phát hiện baseline ở trên được giữ làm đối chứng.

## Prompt 09 — Phòng chờ và chuyển pha

Đã bổ sung số thứ tự khi JOIN, Ready, LEAVE, roster theo phiên/route, quyền chủ phòng và đếm ngược trước pha chọn MAIN. D04–D06 áp dụng cho đường bắt đầu đã triển khai. O01/O02 vẫn mở cho các tình huống chủ phòng mất kết nối và thay đổi trong đếm ngược. O03 và gameplay từ Prompt 10 trở đi giữ nguyên phạm vi đã ghi.

## Prompt 10 — Chọn MAIN

`match.c` quản lý trạng thái và thời hạn monotonic. `server/main.c` ghi thứ tự frame đủ LF, điều phối SQLite và phát qua FIFO. `server/db.c` đọc câu theo ID tăng dần trong pha chọn. CLI hỗ trợ nhập đáp án và đọc sự kiện bất đồng bộ. Pha chọn không thêm hàng `rounds` hoặc `answers` và giữ schema hiện tại. Chốt kết quả khi hết câu và phục hồi kết nối nằm ở các giai đoạn sau. [Báo cáo Prompt 10](P10_MAIN_SELECTION_REPORT.md).

## Prompt 11 — Lượt gameplay đầu tiên

`match.c` tính điểm nguyên và kiểm tra hai deadline monotonic. Timer chờ frame đã nhận trong hạn, sau đó chốt một lần. SQLite ghi giao dịch trước khi RAM và FIFO công bố điểm. Trùng khóa lượt bị từ chối. Dữ liệu mới được nhận diện qua event `ROUND_EVALUATED_V13` và lý do điểm `V13_*`. Giữ nguyên dữ liệu và đơn vị của các bản ghi cũ. Lượt đầu cần một câu hỏi active hợp lệ chưa dùng trong pha chọn. [Báo cáo Prompt 11](P11_GAME_ENGINE_REPORT.md).

## Prompt 12 — Bỏ qua, loại và chuyển MAIN

Luồng tính điểm hiện có xử lý cả ba hành động. Cùng giao dịch lịch sử ghi dữ liệu điểm, quyền bỏ qua sau lượt, trạng thái bị loại và kế hoạch chuyển MAIN trong JSON của log `ROUND_EVALUATED_V13`. Nhánh lỗi không áp dụng snapshot vào RAM. Server phân quyền bản tin theo trạng thái và lượt bị loại. Chu kỳ nhiều lượt, phục hồi và chốt trận thuộc các giai đoạn sau. [Báo cáo Prompt 12](P12_SKIP_ELIMINATION_REPORT.md).

## Prompt 13 — Điều phối và kết thúc trận

`ROUND_HANDOFF` dẫn đến câu hỏi mới hoặc `FINISHING`. Một cursor ngân hàng theo ID chạy qua cả pha chọn MAIN lẫn gameplay. Bảng mới `match_outcomes` và `match_placements` lưu kết quả chung cuộc, cùng giao dịch cập nhật `matches.status` thành `FINISHED`. Lỗi chốt giữ trận ở trạng thái lỗi và không phát kết quả hợp lệ. [Báo cáo Prompt 13](P13_MATCH_LIFECYCLE_REPORT.md).

## Prompt 14 — Reconnect và chat

Route là định danh kết nối, user ID giữ danh tính người thi. Reconnect đổi route dưới khóa trận và kiểm tra phiên của kết nối mới. Snapshot và sự kiện gameplay được xếp FIFO, chat có kiểm tra pha và giới hạn riêng. Cleanup chỉ thu hồi phiên của worker đóng. Schema SQLite giữ nguyên. [Báo cáo Prompt 14](P14_RECONNECT_CHAT_REPORT.md).

## Prompt 15 — Dữ liệu và phiên SQLite

Nâng schema bằng `user_version`, giữ dữ liệu cũ. Lịch sử và BXH dùng kết quả V1.3 đã commit, lấy hạng trên tập tổng trước phân trang. Token từ RNG hệ điều hành và việc thay phiên trong transaction xử lý trùng token sau restart nhanh. [Schema](DATABASE_SCHEMA.md) · [Báo cáo Prompt 15](P15_DATABASE_LEADERBOARD_REPORT.md).


## Nghiệm thu Prompt 16

Các ca core chạy trên Ubuntu với bản sao nguồn, cổng và data fixture riêng ngoài Git. Kiểm tra trạng thái theo [báo cáo nghiệm thu](P16_BACKEND_ACCEPTANCE_REPORT.md), gồm ca tải 100 người và giới hạn reconnect khi đủ slot. Giữ lại C Engine, CLI và SQLite khi chuyển sang giai đoạn tích hợp.


## Prompt 18B — Ngân hàng câu hỏi

SQLite đã có bảng questions và C Server đã dùng chung truy vấn lựa chọn active theo ID cho cả selection và gameplay. Nguồn câu chính thức ở vb/data/questions.json thuộc ignore; không sao chép vào Web. [Audit và CA kiểm thử 18B](P18B_QUESTION_BANK_REPORT.md).

## Prompt 19 — Frontend

Nền tảng Prompt 18 gồm router, WebSocket client, schema, store và debug. Nhiều route trước đây chỉ có panel giữ chỗ. Prompt 19 thay lớp trình bày trên sáu route, giữ socket/store/parser và thêm preview development với dữ liệu mẫu cục bộ. C Server giữ quyền quyết định. Nghiệm thu trận và tải 100 người bằng browser thuộc các mốc sau. [Báo cáo Prompt 19](P19_UI_DESIGN_REPORT.md)

## Prompt 20 — Authentication, Home và BXH

Frontend sử dụng phiên trên route WebSocket chung, chuyển tiếp C Server và đối chiếu trang BXH theo `offset`/`limit`. SQLite xác định kết quả hợp lệ và thứ hạng. [Audit và bằng chứng Prompt 20](P20_AUTH_HOME_LEADERBOARD_REPORT.md)

## Prompt 21 — Phòng chờ

C Server đã có toàn bộ nghiệp vụ phòng liên quan. Khoảng trống Web gồm điều hướng trước khi JOIN được xác nhận, gửi lặp khi đang chờ, nhãn hủy countdown, định lượng chat và bàn giao câu hỏi đầu tiên. Frontend đã đồng bộ các điểm này qua giao thức hiện hành. Bài 101 nhánh 17B xác nhận giới hạn TCP, unit Gateway kiểm tra quota riêng, lớp Lobby có giới hạn thành viên riêng. [Audit, ma trận và bằng chứng](P21_LOBBY_INTEGRATION_REPORT.md)

## Prompt 22 — Gameplay Web

Tiếp tục dùng V1.3 và SQLite hiện hành. Web xử lý ACK có mã lượt, lưu câu qua công bố, hiển thị điểm tuyệt đối và đọc các bản tin kết thúc đúng quyền. Luồng SQLite lỗi có thông báo riêng. [Audit trước và sau tích hợp](P22_GAMEPLAY_INTEGRATION_REPORT.md)

## Prompt 23 — Lịch sử và khôi phục Web

Web đọc bốn mục của API chi tiết hiện hành và hiển thị trạng thái lỗi theo quyền C Server. Phục hồi gắn dấu vết trận với tài khoản và chờ snapshot cùng ACK trên route mới. [Audit Prompt 23](P23_RESULTS_HISTORY_RECONNECT_REPORT.md)

## Prompt 24 — Triển khai và nghiệm thu

Đối chiếu Đề 4, barem, luật và các lớp runtime theo một ma trận. C chạy ở Ubuntu Host-Only, dữ liệu vận hành tách khỏi release và QA. [Truy vết chính thức](FINAL_REQUIREMENTS_TRACEABILITY.md) · [Báo cáo cuối](P24_FINAL_ACCEPTANCE_REPORT.md)

## Prompt 24G — Giao vận và hiệu năng

Đã tái hiện timeout gửi ở C qua Host-Only, với Gateway ghi upstream đóng và FIFO chưa sát trần. Thay đổi cục bộ nằm ở dispatcher C, gộp snapshot JOIN và tuần tự hóa trang History. Bản chính thức và DB vận hành nằm ngoài snapshot QA. [Chẩn đoán](P24G_TRANSPORT_DIAGNOSIS.md) · [Báo cáo 24G](P24G_FINAL_REPORT.md)
