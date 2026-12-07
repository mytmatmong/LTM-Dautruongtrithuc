# Kiến trúc frontend Arena100

`React/Router ⇄ Zustand ⇄ ArenaSocket ⇄ WebSocket Gateway ⇄ C Server`. [Gateway](GATEWAY_INTEGRATION_GUIDE.md) · [Protocol C](../PROTOCOL.md)

| Vị trí | Trách nhiệm |
| --- | --- |
| `frontend/src/app/` | Router, layout chung, guard phiên và quyền truy cập trận theo state server. |
| `frontend/src/pages/` | Công cụ kết nối chỉ trong Vite dev. |
| `frontend/src/services/websocket/` | Singleton có acquire/release, chống route trùng khi Strict Mode mount lại, xử lý open/error/close và chuyển tiếp theo sự kiện. |
| `frontend/src/types/` | Kiểu yêu cầu và kiểu bản tin suy ra từ schema runtime. |
| `frontend/src/stores/` | Phiên, kết nối, roster, countdown, trận, chat giới hạn, lịch sử/chi tiết và BXH phân trang. |
| `frontend/src/styles/` | Tailwind 4, token navy/xanh/vàng, kiểu chữ hệ thống, spacing và focus. |

Layout tự mở một route. Cleanup rời layout hoãn một microtask để Strict Mode có thể cấp lại lease. Chờ close xong trước khi dial route mới. Callback kiểm tra danh tính socket để chặn sự kiện từ route cũ. Transport retry do thao tác rõ ràng của người dùng, không có vòng lặp hay hàng đợi replay. Phiên hết hiệu lực tại client khi mất route hoặc logout thành công.

Parser kiểm tra kích thước theo byte UTF-8, đọc token chữ số trước khi chuyển sang number và bỏ cả bản tin khi có số ngoài phạm vi an toàn. Zod kiểm tra nhóm bản tin trước khi cập nhật state; loại chưa nhận diện chỉ tăng bộ đếm bỏ qua. Cả lỗi auth `error_code`, lỗi dạng `error.code` và lỗi chung dạng `payload.code` đã được đối chiếu serializer.

Roster thay toàn bộ theo sự kiện server. Store kiểm tra match, round, phase và generation tại các đường cập nhật gameplay. Khi mất route, chỉ giữ gợi ý match để client có thể LOGIN và gửi RECONNECT rõ ràng. Store áp dụng MATCH_STATE sau xác nhận RECONNECT phù hợp. Mốc thời gian nhận event và remaining do server cấp chỉ dùng để hiển thị; reconnect giữ deadline từ snapshot. Backend quyết định kết quả, tính hợp lệ và quyền thi.

Router gồm `/login`, `/register`, `/`, `/leaderboard`, `/history`, `/history/:matchId`, `/lobby`, `/game`, `/results` và 404. Các trang là nền tảng cho UI giai đoạn sau. `/dev/connection` được loại khỏi bundle production. Token chỉ sống trong bộ nhớ; password ở trường form đến lúc gửi và được xóa sau thao tác.
