# Frontend Arena100

Nền tảng React cho cổng WebSocket Arena100. Sử dụng Node.js 26.14.0 trong bài nghiệm thu và npm 11.21.3. [Kiến trúc](../docs/FRONTEND_ARCHITECTURE.md) · [Báo cáo Prompt 18](../docs/P18_FRONTEND_SETUP_REPORT.md)

## Chạy ba lớp

Bản demo nội bộ mặc định ở `http://127.0.0.1:5173`, nối `ws://127.0.0.1:3001/ws`. Từ thư mục gốc có thể dùng `./scripts/system.ps1 start` sau khi build. [Hướng dẫn triển khai](../docs/FINAL_DEPLOYMENT_GUIDE.md)

1. **Ubuntu.** SSH bằng key, build C Server với `make -C vb`. Chạy `vb/bin/server <TCP_PORT> <DB_TEST> <IP_HOST_ONLY>`. Dùng DB và cổng thử nghiệm riêng. Cổng TCP thuộc mạng host-only, ví dụ Ubuntu VM `192.168.56.102`. Xem listener với `ss -lntp`.
2. **Windows, Gateway.** Trong `gateway/`, sao chép `.env.example` thành `.env`. Điền `TCP_HOST` và `TCP_PORT` theo listener Ubuntu, `GATEWAY_HOST=127.0.0.1`, `GATEWAY_PORT=3001` và `ALLOWED_ORIGINS=http://127.0.0.1:5173`. Chạy `npm ci`, `npm run build`, `npm start`. Kiểm tra `http://127.0.0.1:3001/health`.
3. **Windows, Frontend.** Trong `frontend/`, chạy `Copy-Item .env.example .env`, `npm ci`, `npm run dev`. Mở `http://127.0.0.1:5173`. Giữ `VITE_WS_URL=ws://127.0.0.1:3001/ws` nếu dùng Gateway mặc định. Địa chỉ Ubuntu chỉ thuộc cấu hình Gateway. Trên PowerShell có thể dùng `npm.cmd` nếu policy chặn script `npm.ps1`.

Trang `/dev/connection` ở chế độ development hỗ trợ đăng ký/đăng nhập bằng tài khoản fixture, JOIN, GET_LOBBY, BXH, logout và disconnect. Event debug chỉ hiển thị tên loại bản tin. Browser giữ token trong bộ nhớ và dùng phiên đã gắn trên route khi gửi yêu cầu. Prod cần static host phục vụ `index.html` cho các URL SPA, cùng Gateway WSS nếu trang dùng HTTPS.

`/dev/ui-preview` mở giao diện mẫu và không cần C Server hoặc Gateway. Dùng danh sách trạng thái để xem mẫu phòng 2, 50 và 100 người, các pha MAIN/SUB và kết thúc trận. [Ảnh và điều hướng](../docs/SCREEN_DESIGN.md)

Các route thật `/register`, `/login`, `/` và `/leaderboard` dùng C Server qua Gateway. Reload trình duyệt mất phiên cục bộ. Xem quy tắc phiên, lỗi 1011, phân trang, fixture và cách chạy riêng lượt nghiệm thu. [Authentication và BXH](../docs/FRONTEND_AUTH_LEADERBOARD.md)

Sau khi đăng nhập, nút **Tham gia đấu trường** ở Home gửi JOIN và mở `/lobby` khi có xác nhận lẫn roster. Menu **Phòng chờ** mở tuyến này mà không gửi JOIN. Ready, rời phòng, chat và START dùng WebSocket hiện tại. Khi C Server phát `GAME_STARTED`, người chơi chuyển sang `/game` và nhận câu hỏi chọn MAIN từ cùng phiên. [Luồng Lobby và ca tái hiện với C Server QA](../docs/P21_LOBBY_INTEGRATION_REPORT.md)

Trên `/game`, trình duyệt dùng deadline theo vai, xác nhận đáp án và bỏ qua bằng ACK từ C. Sau công bố, người bị loại trở về Home khi nhận `RETURN_HOME`. Người còn quyền nhận kết quả trận qua `/results`. [Gameplay và kiểm thử](../docs/FRONTEND_GAMEPLAY.md)

Mở `/history` hoặc `/history/:matchId` sau khi đăng nhập để truy cập dữ liệu C Server cho phép. Khi rớt kết nối giữa trận, giữ tab, kết nối lại và đăng nhập cùng tài khoản để mở `/reconnect`. [Lịch sử thi đấu](../docs/FRONTEND_MATCH_HISTORY.md) · [Khôi phục giữa trận](../docs/FRONTEND_RECONNECT.md)

## Lệnh chất lượng

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run preview
```

Để chạy smoke Chromium, build Gateway và Frontend trước. Dùng các cổng QA riêng ở ví dụ tiếp theo nếu cổng mặc định 5173, 4173 hoặc 3001 đang được sử dụng. Chạy từ `frontend/`:

```powershell
npm.cmd exec -- playwright install chromium
$env:TCP_HOST = '<IP_HOST_ONLY>'
$env:TCP_PORT = '<TCP_PORT>'
npm.cmd run test:e2e
```

Test tự mở Vite dev, production preview và một Gateway Windows với allowlist chỉ gồm hai origin local, rồi đóng các tiến trình do bài test tạo. C Server QA cần chạy trước.

Có thể chọn cổng Gateway QA khác nếu cổng mặc định đang dùng.

```powershell
$env:ARENA_E2E_GATEWAY_PORT = '33019'
$env:VITE_WS_URL = 'ws://127.0.0.1:33019/ws'
npm.cmd run build
npm.cmd run test:e2e -- --workers=1
```

Chạy riêng `npm.cmd run test:e2e -- ui-preview.spec.ts` sau build để kiểm thử preview và chụp ảnh vào `docs/screenshots/p19/`. Nhóm này không cần kết nối Backend.
