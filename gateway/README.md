# Arena100 WebSocket Gateway

Gateway Node.js/TypeScript nối từng WebSocket vào một TCP route của C Server. C Server xác thực, điều phối trận và lưu SQLite. [Giao thức](../PROTOCOL.md) · [Hướng dẫn tích hợp](../docs/GATEWAY_INTEGRATION_GUIDE.md)

## Chạy cục bộ

Để chạy chung với C Server vận hành Ubuntu và frontend Windows, dùng `./scripts/system.ps1 start-gateway` từ thư mục gốc. `health` kiểm cả HTTP Gateway và bản tin nghiệp vụ qua WS tới C Server. [Runbook](../docs/OPERATION_RUNBOOK.md)

Yêu cầu Node.js 22 trở lên và npm. Từ thư mục `gateway/`:

```powershell
Copy-Item .env.example .env
npm ci
npm run build
npm start
```

Backend trên cùng máy dùng mặc định `TCP_HOST=127.0.0.1`. Với Windows và Ubuntu VM, biên dịch C Server trên Ubuntu rồi chạy `vb/bin/server <port> <db-path> <host-only-ip>` bằng cổng và DB dành riêng cho phát triển. Sửa `TCP_HOST` và `TCP_PORT` trong `.env` để khớp listener. Nếu kết nối bị từ chối, kiểm tra listener bằng `ss -lntp` trên Ubuntu và `Test-NetConnection <host-only-ip> -Port <port>` trên Windows. Giữ cổng C trong mạng riêng.

- URL local cho React về sau là `ws://127.0.0.1:3001/ws`. Danh sách Origin cấu hình theo origin thật của frontend, ví dụ `http://localhost:5173`, không có dấu gạch chéo cuối. Upgrade thiếu Origin bị từ chối.
- `curl http://127.0.0.1:3001/health` kiểm tra tiến trình Gateway. Trạng thái `upstream: "not-probed"` cho biết endpoint không chiếm slot TCP để kiểm tra.
- Mỗi WS text message chứa đúng một JSON object trên một dòng, tối đa 65.535 byte. Gateway thêm LF khi gửi TCP và bỏ LF khi gửi WebSocket. Các lỗi giao vận đi qua WS close code/reason. Giữ schema và thứ tự event C Server.
- Nếu kết nối mới, client LOGIN lại rồi gửi RECONNECT trên cùng route. Client dùng MATCH_STATE để cập nhật trạng thái. Gateway không giữ token hoặc gửi lại hành động. EOF upstream trước khi nhận event có reason `UPSTREAM_CLOSED_OR_FULL`; reason này cũng có thể do server đóng sớm.
- Giới hạn mặc định gồm 100 route, 30 request/giây mỗi route, hàng đợi ghi 256 KiB mỗi route, timeout TCP connect 3 giây và heartbeat 15 giây. Khi route không còn ghi an toàn, Gateway đóng route và client có thể dùng quy trình reconnect. Các số liệu tổng hợp được in khi shutdown, gồm số frame, byte, peak buffer, lỗi, CPU và RSS.

WS không mã hóa chỉ dùng trong môi trường phát triển đáng tin cậy. Với triển khai sau này, đặt Gateway sau reverse proxy TLS/WSS, chuyển tiếp upgrade và cấu hình allowlist Origin đúng với trang đang phục vụ. Giữ C TCP trong mạng riêng; chỉ tin Origin đối với biên trình duyệt, quyền người dùng được xác thực tại C Server.

## Kiểm thử

```sh
npm test
npm audit
```

Từ thư mục gốc, sau khi build C Server trên Ubuntu và cài `websocket-client==1.9.0` vào môi trường Python dành riêng cho QA, chạy:

```sh
python3 gateway/tests/arena_integration.py full
python3 gateway/tests/arena_integration.py reconnect 4
python3 gateway/tests/arena_integration.py capacity
python3 gateway/tests/arena_integration.py database
python3 gateway/tests/arena_integration.py rtt
python3 gateway/tests/arena_integration.py load 100
python3 gateway/tests/arena_integration.py direct 100
```

Runner tạo cổng, DB và câu hỏi fixture riêng. `NODE_BINARY` cho phép chỉ định runtime Node đã provision trong QA. Fixture Python đọc đồng bộ nên dùng heartbeat 120 giây trong riêng bài integration. Unit test kiểm tra timeout heartbeat. Windows có thể dùng `node gateway/tests/windows-smoke.mjs` sau khi thiết lập biến TCP đến listener thử nghiệm.
