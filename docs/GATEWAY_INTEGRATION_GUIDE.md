# Tích hợp Gateway Arena100 V1.3

Gateway Prompt 17 nằm trong `gateway/`. C Server quyết định gameplay, điểm, deadline, kết quả và dữ liệu lưu trong SQLite. [Cách chạy Gateway](../gateway/README.md) · [Hợp đồng wire](../PROTOCOL.md)

1. Mở một TCP connection riêng cho từng phiên kết nối WebSocket. Giữ liên hệ giữa socket, người dùng xác thực và thế hệ kết nối để callback cũ không gửi dữ liệu sang phiên mới.
2. Gateway tích lũy TCP theo byte, tách tại LF, giới hạn 65.536 byte gồm LF và xác nhận UTF-8, JSON object có `type` cấp gốc. C Server kiểm tra tên bản tin và tính duy nhất của `type` cấp gốc. Đóng route bị lỗi framing hoặc EOF giữa frame.
3. Sau REGISTER hoặc LOGIN thành công, dùng phiên từ phản hồi của C Server trên cùng TCP. `JOIN_LOBBY` và `LOGOUT` yêu cầu phiên của chính socket đó. Nếu gửi `session_id` tường minh, nó phải khớp phiên đã gắn. Giữ bí mật credential và token khỏi log.
4. Chuyển tiếp phản hồi và event đúng thứ tự nhận trên từng socket. Xử lý `error_code` trên phản hồi Auth và `error.code` ở các sự kiện lỗi trò chơi. Mỗi route có giới hạn đợi ghi; đóng route không còn đọc theo chính sách vận hành.
5. Chuyển nguyên các định danh trận, round, generation, vai MAIN/SUB và thời gian còn lại. Gửi hành động đúng pha, gắn định danh C Server yêu cầu. Hiển thị thời gian từ snapshot và event, để C Server kiểm tra hạn chính thức.
6. Khi TCP mất kết nối, tạo socket mới và LOGIN lại trước RECONNECT. Dùng `MATCH_STATE` để thay trạng thái cục bộ. Giữ các nhánh từ chối do sai trận, không còn quyền, hết hạn hoặc hết chỗ. Trần transport khi đủ 100 socket đang chờ O05.
7. Chuyển tiếp `GAME_FINISHED` và `RETURN_HOME` theo sự kiện thực tế. Lịch sử, chi tiết và BXH dùng giới hạn, offset và `has_more` theo giao thức. Giữ nguyên đồng hạng từ server.

Biên triển khai dự kiến dùng WSS phía trình duyệt, TCP riêng giữa Gateway và C Server, giới hạn tốc độ xác thực và không công khai trực tiếp cổng C. Kiểm tra lại giới hạn số kết nối, reconnect đồng thời, UTF-8 nhiều byte, EOF, chậm gửi/chậm đọc, thứ tự sự kiện và quyền nhận chat trước khi đưa vào sử dụng.


## Prompt 16E

SET_READY_RESULT đi theo từng yêu cầu. LOBBY_UPDATED có thể gộp nhiều thay đổi Ready; thay toàn bộ roster theo snapshot mới nhất. TCP mặc định bind loopback; đối số CLI thứ ba sau port và DB cho phép bind địa chỉ host-only trong kiểm thử. [Giao thức](../PROTOCOL.md).
