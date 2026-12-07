# Prompt 18 — Nền tảng frontend Arena100

## Phạm vi và phiên bản

`frontend/` chứa Vite, React, các route nền, Zustand, client WebSocket, schema wire và test. CSS mở rộng theo token navy, xanh điện và vàng, font hệ thống hỗ trợ tiếng Việt, focus rõ và layout cơ bản. C Server và Gateway P17 giữ nguyên mã.

| Công cụ | Phiên bản thực tế |
| --- | --- |
| Node.js / npm Windows | 26.14.0 / 11.21.3 |
| React / React Router / Zustand | 19.3.1 / 7.18.7 / 5.1.0 |
| TypeScript / Vite / Tailwind CSS | 6.0.3 / 8.4.1 / 4.3.5 |
| Lucide React / Zod / lossless-json | 1.86.0 / 4.6.7 / 4.3.4 |
| ESLint / Vitest / Playwright | 9.39.5 / 5.1.2 / 1.65.2 |

Đã áp dụng skill arena100-frontend, arena100-multiplayer, arena100-game-rules, arena100-testing, UI/UX Pro Max, ui-styling, design-system và Security Best Practices. Smoke dùng Playwright CLI, tương ứng các kiểm tra chức năng trình duyệt của skill Playwright. [Vite](https://vite.dev/guide/) · [Tailwind Vite plugin](https://tailwindcss.com/docs/installation/using-vite) · [React Router](https://reactrouter.com/start/declarative/installation) · [Vitest](https://vitest.dev/guide/)

## Cấu trúc và giao thức

- `src/app` quản lý layout, routing và guard. Các route gồm home, đăng ký, đăng nhập, BXH, lịch sử/chi tiết, lobby, game, kết quả và 404.
- `src/services/websocket` dùng một singleton với lease, xử lý Strict Mode, trạng thái CONNECTING/CONNECTED/RECONNECTING/DISCONNECTED/ERROR, lỗi transport riêng và chống callback từ socket cũ. Không tự gửi lại auth hoặc hành động game khi đổi route.
- `src/types/protocol.ts` phân loại auth, lobby/countdown, selection/game, snapshot/reconnect, chat, phân trang và hai dạng lỗi C. JSON đọc token số trước khi chuyển đổi để loại số không an toàn. Schema kiểm tra trước khi cập nhật Zustand.
- `src/stores` giữ phiên, roster, gameplay/snapshot có guard, thời điểm nhận deadline, chat tối đa 100 tin và ba nhóm query phân trang. WebSocket mở, có phiên, và có quyền thi là ba trạng thái khác nhau. Thời gian phía client chỉ để hiển thị.
- `src/pages/ConnectionDebug.tsx` chỉ vào dev bundle. Công cụ hiển thị trạng thái, số frame và tên event. Password được xóa sau gửi; phiên không dùng Web Storage.
- `src/styles`, cấu hình package/lock, Tailwind, TypeScript, Vitest, ESLint và `tests/e2e` đi cùng nền tảng. [Kiến trúc frontend](FRONTEND_ARCHITECTURE.md)

## Kiểm thử

| Lệnh hoặc ca | Kết quả |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run build` | Mã 0. Strict TypeScript và Vite production build qua. |
| `npm test` | 8 unit qua trên 2 file. Có mock vòng đời/cleanup, Strict Mode, số lớn, dữ liệu sai, event cũ, không replay, snapshot và logout, guard. |
| `npm run dev`, `npm run preview` | Listener lên trong Playwright tại 5173 và 4173, trình duyệt tải và kiểm tra router. |
| `npm run test:e2e` | 2 ca Chromium thật. Dev kiểm tra C ↔ Gateway ↔ React; preview kiểm tra 404 debug, điều hướng và layout 360 px. |
| `npm audit` | Mã 0, 0 advisory trong lockfile tại lần chạy. |

C Server dùng binary của snapshot QA P17 và DB mới tại Ubuntu `/home/van/LTM-Arena100-p18/smoke.FhvZlOGX`, listener host-only port 58023. Playwright dựng Gateway từ code P17 trên Windows ở cổng 3001, Origin 5173 và origin preview 4173 được cho phép riêng trong bài test. Dev thực hiện route guard, đăng ký, LOGIN, JOIN, GET_LOBBY, nhận `LOBBY_UPDATED` bất đồng bộ, BXH, logout và disconnect. Xác nhận chỉ một route qua Strict Mode và khi đổi trang, cuối ca 0 WS/0 TCP, không có page error. Preview không lộ route debug. Rà bundle theo mẫu route debug, credential fixture, token và private key không tìm thấy khớp.

## Soak 16E và phạm vi nghiệm thu

Soak 16E **PASS**, xác nhận event `done`, `soak=0`, 3.622,03 giây, 85 trận FINISHED, 8.500 kết quả cá nhân và 29 reconnect. SQLite `integrity_check=ok` và `foreign_key_check` rỗng. Các chính sách chờ duyệt, TSan, kiểm tra leak sau shutdown và FIFO bão hòa vẫn thuộc [Technical Debt](TECHNICAL_DEBT.md). [Số liệu soak](P16E_BACKEND_REMEDIATION_REPORT.md#kết-quả-soak-bản-cuối)

Prompt 18 đạt phạm vi nền tảng. Các màn hình chính thức và Playwright gameplay trình duyệt thuộc giai đoạn sau. Chạy ba lớp theo [README frontend](../frontend/README.md). URL frontend `http://127.0.0.1:5173`, mặc định WebSocket `ws://127.0.0.1:3001/ws`.

## Git

Tạo `frontend/`, báo cáo này và `FRONTEND_ARCHITECTURE.md`. Cập nhật README, ARCHITECTURE, PROGRESS, IMPLEMENTATION_PLAN, TEST_PLAN, TECHNICAL_DEBT và `.gitignore`. Chỉ làm việc ở `develop/arena100-v1.2`. `git status --short` có 30 mục modified và 22 mục untracked, gồm thay đổi cả các prompt trước. `git diff --stat` ghi 30 file tracked, +4.184/−2.075 dòng. `git diff --check` trả 0, Git in cảnh báo chuyển LF/CRLF ở các file đã sửa từ trước. Source frontend, lockfile và tài liệu mới đang untracked. Giữ phạm vi Prompt 18.
