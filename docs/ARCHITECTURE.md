# Kiến trúc Đấu trường 100

## Hiện tại

`CLI ⇄ C TCP Server ⇄ SQLite`

- `vb/src/server/` xử lý kết nối và dữ liệu. Giữ pthread và mutex trên Linux.
- `vb/src/common/` chứa engine, framing, giao thức và trợ giúp xác thực. `vb/include/` chứa hợp đồng C.
- TCP truyền JSON UTF-8, mỗi bản tin kết thúc bằng LF. Giữ CLI ở `vb/src/client/`, Makefile và bộ test ở `vb/tests/`.
- C server quyết định phiên, thời hạn, kết quả và điểm. SQLite lưu dữ liệu qua server.

## Gateway và tích hợp giao diện

`Web Game 2D ⇄ Node.js WebSocket Gateway ⇄ C TCP Server ⇄ SQLite`

- Gateway TypeScript ở `gateway/` chuyển tiếp WebSocket và TCP JSON-line, quản lý vòng đời kết nối và lỗi giao vận. Mỗi route có một socket TCP, dùng endpoint cấu hình phía server.
- Nền tảng Web Client ở `frontend/` dùng React, TypeScript, Vite, Tailwind CSS, React Router và Zustand. Client nhận sự kiện qua một WebSocket, xác thực schema trước khi cập nhật state. [Kiến trúc frontend](FRONTEND_ARCHITECTURE.md)
- Game Engine tiếp tục chạy trong C. Gateway và Web Client dùng kết quả do C server xác định.
- CLI tiếp tục kiểm thử TCP trực tiếp. Playwright kiểm tra luồng trình duyệt. Kiểm thử tải 100 người trên TCP và qua Gateway khi từng đường đã sẵn sàng.

Xem [đặc tả giao thức](../PROTOCOL.md) và [kết quả khảo sát](PROJECT_AUDIT.md).

## Phạm vi V1.3

Một Room, 2–100 người mỗi trận, tối đa một Match đang diễn ra và không có khán giả. Phân tách trách nhiệm Room (thành viên, chủ phòng, Ready), Player (danh tính và trạng thái cá nhân), Match (ngữ cảnh thi đấu) và Game State (pha và chuyển trạng thái) trong lõi C. Chỉ thêm cấu trúc cần cho phạm vi hiện tại.

C Server kiểm tra quyền bắt đầu và quản lý đếm ngược. SQLite lưu kết quả hợp lệ và điểm mang về, với định danh ổn định ngăn kết quả bị tính hai lần. C Server tính thứ hạng từng trận và BXH tổng từ kết quả đã lưu. Gateway chuyển tiếp, React hiển thị; cả hai dùng trạng thái chính thức từ C Server. Xem [D01–D06](DECISIONS.md).

Lịch sử và BXH tổng đọc SQLite trên C Server sau khi xác thực phiên. Lịch sử chi tiết kiểm tra tài khoản từng tham gia trận đã chốt. SQLite dùng connection hiện có được tuần tự hóa, WAL và busy timeout 1.500 ms. Worker thả mutex SQLite trước khi xếp bản tin phản hồi vào FIFO. [Schema và migration](DATABASE_SCHEMA.md).


## Biên phiên và dung lượng transport

Mỗi TCP route có phiên xác thực riêng. Router xử lý một trường `type` ở gốc. FIFO duy trì thứ tự từng kết nối. Trần transport và trần người chơi cùng là 100 trong bản hiện tại. Cách dành chỗ reconnect khi route cũ còn tồn tại chờ O05. [Rà soát bảo mật](BACKEND_SECURITY_REPORT.md) · [Tích hợp Gateway](GATEWAY_INTEGRATION_GUIDE.md).
