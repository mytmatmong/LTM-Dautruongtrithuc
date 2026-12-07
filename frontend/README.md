# Frontend Arena100

Nền tảng React cho cổng WebSocket Arena100. Sử dụng Node.js 26.14.0 trong bài nghiệm thu và npm 11.21.3. [Kiến trúc](../docs/FRONTEND_ARCHITECTURE.md) · [Báo cáo Prompt 18](../docs/P18_FRONTEND_SETUP_REPORT.md)

## Chạy ba lớp

1. **Ubuntu.** SSH bằng key, build C Server với `make -C vb`. Chạy `vb/bin/server <TCP_PORT> <DB_TEST> <IP_HOST_ONLY>`. Dùng DB và cổng thử nghiệm riêng. Cổng TCP thuộc mạng host-only, ví dụ Ubuntu VM `192.168.56.102`. Xem listener với `ss -lntp`.
2. **Windows, Gateway.** Trong `gateway/`, sao chép `.env.example` thành `.env`. Điền `TCP_HOST` và `TCP_PORT` theo listener Ubuntu, `GATEWAY_HOST=127.0.0.1`, `GATEWAY_PORT=3001` và `ALLOWED_ORIGINS=http://127.0.0.1:5173`. Chạy `npm ci`, `npm run build`, `npm start`. Kiểm tra `http://127.0.0.1:3001/health`.
3. **Windows, Frontend.** Trong `frontend/`, chạy `Copy-Item .env.example .env`, `npm ci`, `npm run dev`. Mở `http://127.0.0.1:5173`. Giữ `VITE_WS_URL=ws://127.0.0.1:3001/ws` nếu dùng Gateway mặc định. Địa chỉ Ubuntu chỉ thuộc cấu hình Gateway. Trên PowerShell có thể dùng `npm.cmd` nếu policy chặn script `npm.ps1`.

Trang `/dev/connection` ở chế độ development hỗ trợ đăng ký/đăng nhập bằng tài khoản fixture, JOIN, GET_LOBBY, BXH, logout và disconnect. Event debug chỉ hiển thị tên loại bản tin. Browser giữ token trong bộ nhớ và dùng phiên đã gắn trên route khi gửi yêu cầu. Prod cần static host phục vụ `index.html` cho các URL SPA, cùng Gateway WSS nếu trang dùng HTTPS.

## Lệnh chất lượng

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run preview
```

Để chạy smoke Chromium, build Gateway và Frontend trước, dừng các listener dev/preview/Gateway đang dùng cổng 5173, 4173, 3001 rồi chạy từ `frontend/`:

```powershell
npm.cmd exec -- playwright install chromium
$env:TCP_HOST = '<IP_HOST_ONLY>'
$env:TCP_PORT = '<TCP_PORT>'
npm.cmd run test:e2e
```

Test tự mở Vite dev, production preview và một Gateway Windows với allowlist chỉ gồm hai origin local, rồi đóng các tiến trình do bài test tạo. C Server QA cần chạy trước.
