# Prompt 14 — Reconnect, chat và snapshot

Kiểm thử trên Ubuntu với SSH key và BatchMode ngày 02/12/2026. SCP gửi mã vào thư mục riêng dưới `/home/van/LTM-Arena100-p14`. DB và cổng của từng ca tách riêng.

## Reconnect

Trước Prompt 14, worker đánh dấu route offline khi ngắt nhưng không có đường buộc lại route. Cleanup thu hồi các phiên của cả tài khoản. Bây giờ cleanup thu hồi token của chính worker đó. Tài khoản xác thực lại qua LOGIN trên socket mới trước khi gửi RECONNECT với match ID. Server đối chiếu phiên gắn với socket, user ID và vị trí đang thi đấu, rồi thay route trong khóa trận. Dispatcher bỏ hàng đợi của route cũ và đóng socket cũ. Một frame đã được dispatcher lấy ra để gửi trước thời điểm chuyển route có thể hoàn thành trên socket cũ.

Mất route giữ nguyên điểm, số thứ tự, vai trò, quyền bỏ qua, hành động đã nhận và deadline. MAIN mất kết nối trước lượt đầu vẫn đi theo timeout của luật. Snapshot cung cấp pha, lượt, generation, roster online/offline, thời gian còn lại, trạng thái xác nhận của chính người chơi, câu hiện tại khi đủ quyền hoặc kết quả công khai khi đang công bố. Server xếp snapshot trước các sự kiện tiếp theo trong FIFO. API từ chối người bị loại, người ngoài trận, phiên sai và trận đã kết thúc.

Server bật TCP keepalive. Trên Linux, cấu hình là idle 20 giây, chu kỳ 5 giây, 3 lần thăm dò. FIN/RST và lỗi đọc/gửi cũng dọn route. Deadline gameplay độc lập với keepalive. Ở đủ 100 socket, reconnect phải đợi có slot trống nếu socket cũ chưa được phát hiện đóng. Bài tải 100 dùng FIN/RST hoặc đóng route trước khi tạo TCP thay thế. Không mô phỏng rớt mạng im lặng tới hết keepalive.

Giữ O01–O03. WAITING và COUNTDOWN cho route hiện tại đọc snapshot, còn đổi route trả lỗi chờ chính sách. LOGIN giữ quy tắc phiên duy nhất hiện tại. Reconnect trong cửa sổ đã hết của vai trả `DEADLINE_PASSED`; qua pha sau, người còn quyền có thể xin snapshot hiện tại. Việc khôi phục trận sau server restart thuộc phạm vi sau.

## Chat và quyền nhận

Chat mở trong phòng chờ, công bố kết quả lượt và nhóm sau trận còn kết nối. Server kiểm tra pha cả lúc nhận và lúc xử lý. Chat khóa trong countdown, chọn MAIN, công bố MAIN, gameplay và công bố MAIN kế nhiệm. Tin bị khóa không lưu hoặc phát lại. Người bị loại bị chặn cả gửi và nhận. Server lấy tên/ID từ tài khoản, hỗ trợ UTF-8 và escape JSON. Giới hạn 512 byte của chuỗi JSON, một tin mỗi 750 ms. Khi hàng đợi route vượt 128 KiB, server bỏ frame chat để giữ dung lượng cho gameplay.

## File và kiểm thử

- `vb/src/server/main.c` có `sync_participant`, `build_match_snapshot`, `send_chat`, xử lý route và keepalive.
- `vb/include/auth_msg.h`, `vb/src/common/auth_msg.c`, `vb/include/match.h` có loại bản tin và giới hạn tốc độ theo thành viên. `vb/src/client/main.c` có `resume`, `sync`, `remaining` và `chat`.
- `vb/tests/test_reconnect_chat_v13.py` chạy qua TCP. `vb/tests/test_db.c` kiểm tra dọn token cũ không thu hồi phiên mới. [Giao thức](../PROTOCOL.md#7-reconnect-đồng-bộ-và-chat).

## Kết quả kiểm thử Ubuntu

- Clean build và 7 nhóm unit C trả mã 0. ASan/UBSan của `test_lobby`, Auth, Lobby, Lobby V1.3, CLI smoke, hồi quy broadcast và trận nhiều lượt trả mã 0.
- E2E kiểm tra snapshot WAITING/COUNTDOWN trên route hiện tại, reconnect khi chọn MAIN và công bố MAIN, gameplay và công bố kết quả. Ca riêng 4 người reconnect trong công bố MAIN kế nhiệm và hoàn thành trận.
- Xác nhận khóa chat lúc trả lời, chat tiếng Việt có dấu nháy và backslash, danh tính từ server, rate limit, độ dài và ký tự điều khiển. Người bị loại bị từ chối cả reconnect và chat.
- Hai lượt thử tải đầu tiên với 100 socket dùng kết nối thay thế ngay sau FIN và gặp TCP reset trước khi slot cũ được giải phóng. Đã bổ sung chờ worker trả slot trên fixture, giữ nguyên giới hạn TCP trong server.

| Người ban đầu | Reconnect thành công | Từ chối đúng quyền | Độ trễ reconnect cao nhất | RTT chat mẫu |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 6 | 2 | 56,38 ms | 48,82 ms |
| 10 | 11 | 4 | 109,23 ms | 40,32 ms |
| 50 | 11 | 4 | 107,47 ms | 42,92 ms |
| 100 | 11 | 4 | 64,77 ms | 48,93 ms |

Ca 100 hoàn thành hai lượt. 99 người còn quyền sau lượt đầu nhận và gửi chat trong pha công bố. 98 SUB được nhả cùng lúc ở lượt hai, nhận `CHAT_LOCKED` cho tin nhắn và vẫn nhận ACK đáp án. Sau lượt hai, một người nhận `GAME_FINISHED` với 10 điểm mang về và hạng 1, khớp SQLite. DB ghi đủ 100 kết quả cá nhân và đúng hai bản ghi lượt. Ca này từ chối kết nối 101, một yêu cầu từ phiên sai, một yêu cầu sau hạn, một yêu cầu của người bị loại và một yêu cầu cho trận cũ. Lần chạy lại sau khi đợi slot không ghi nhận lỗi kỹ thuật, frame lỗi hoặc thiếu LF. Frame lớn nhất 23.678 byte. Gần lúc chốt có 103 thread, 107 FD, RSS 22.616 KiB và 393 CPU ticks tích lũy. RTT là số đo loopback, chưa đo độ sâu FIFO hoặc tình huống app treo mà TCP vẫn phản hồi.

## Git

Nhánh `develop/arena100-v1.2`. `git status` có 27 mục sửa và 16 mục chưa theo dõi, gồm thay đổi các đợt trước. `git diff --stat` có 27 file theo dõi, 3.534 dòng thêm và 1.983 dòng bỏ. Tài liệu và test mới chưa theo dõi không có trong diff. `git diff --check` sạch.
