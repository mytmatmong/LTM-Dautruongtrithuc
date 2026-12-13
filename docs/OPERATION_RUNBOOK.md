# Vận hành Arena100

## Ở Windows

| Lệnh từ thư mục gốc | Công việc |
| --- | --- |
| `./scripts/system.ps1 start` | Khởi động C Server, Gateway, Web theo thứ tự. Chạy lại xác nhận tiến trình đang dùng. |
| `./scripts/system.ps1 health` | Đọc tài nguyên VM, PID, release, schema, số câu, TCP, HTTP Gateway, WebSocket và HTTP frontend. |
| `./scripts/system.ps1 start-backend` | Khởi động C qua SSH BatchMode. |
| `./scripts/system.ps1 start-gateway` | Kiểm tra TCP nghiệp vụ, build và dependency. Khởi động Gateway rồi kiểm tra WS nghiệp vụ. |
| `./scripts/system.ps1 start-frontend` | Kiểm tra bundle chứa đúng URL WS và mở Web nội bộ. Thêm `-Development` để dùng Vite dev. |
| `./scripts/system.ps1 stop` | Xác nhận C idle rồi dừng Web, Gateway và C. Chỉ quản lý PID đã lưu cùng thời điểm khởi chạy. |

`JOIN_LOBBY_RESULT/UNAUTHORIZED` là phản hồi kỳ vọng với probe chưa đăng nhập. C Server phải đọc và xử lý bản tin để phát phản hồi này. Probe không tạo tài khoản hay trận. Nếu TCP đủ 100 người, probe có thể bị từ chối trong lúc game tiếp tục phục vụ. Xem C và Gateway theo từng lớp trước khi chẩn đoán.

## Dừng, cập nhật và xử lý lỗi

- Đóng tab Web và CLI sau khi trận chốt. `stop` kiểm tra socket đang kết nối và bản ghi `ACTIVE` trước khi dừng. Hiện chưa có API quản trị để rút nhận kết nối một cách nguyên tử. Chạy trong thời gian bảo trì đã báo cho người đang chơi.
- Nếu thấy `ACTIVE` tồn tại sau restart, đối chiếu log và backup trước khi quyết định. Script dừng sẽ từ chối. C không có luồng phục hồi trận ACTIVE.
- Nếu cổng có PID lạ, xem `ss -ltnp` trên Ubuntu và log trong `build/managed/<gateway>-<web>/` trên Windows. Chỉ dừng dịch vụ do mình quản lý.
- Nếu thiếu build frontend hoặc cấu hình WS sai, chạy lại build với đúng `VITE_WS_URL` trước khi chạy lệnh start. Nếu thiếu ngân hàng hoặc schema, chạy `prepare` khi backend đã dừng.
- Nếu SSH timeout, kiểm tra cửa sổ VM và Host-Only. Log và PID của lần chạy được giữ để kiểm tra sau khi SSH phục hồi.

Sau khi dừng và backup, chạy lại [quy trình triển khai](FINAL_DEPLOYMENT_GUIDE.md). Release cũ còn trong `releases/`. Chỉ quay lại binary sau khi kiểm tra tương thích schema. Xem [quy trình phục hồi](BACKUP_RESTORE_GUIDE.md) cho dữ liệu.

Trong Prompt 25, phép thử trên DB vận hành chỉ đọc trạng thái và thực hiện probe TCP/WS chưa xác thực. Các ca đăng ký, chơi, restart và kiểm lịch sử dùng DB QA mới từ bản ZIP. Khi còn tab Web hoặc CLI đang mở socket tới Backend, giữ phiên đó tới khi người dùng đóng và xác nhận lại `can-stop`. [Kiểm thử từ ZIP](INSTALLATION_GUIDE.md)
