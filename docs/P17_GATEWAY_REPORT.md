# Prompt 17 — WebSocket Gateway Arena100

## Phạm vi và cấu trúc

`WebSocket client ⇄ Node.js Gateway ⇄ C TCP Server ⇄ SQLite`. Mỗi route WebSocket sở hữu đúng một TCP socket. C Server giữ xác thực, session, quyền thi, luật, deadline và điểm. User cho phép tích hợp khi nghiệm thu toàn bộ 16/16E còn mở. [Technical Debt](TECHNICAL_DEBT.md)

- `gateway/src/index.ts` khởi động HTTP/WS và xử lý tín hiệu shutdown.
- `config.ts` kiểm tra biến môi trường và Origin. `framing.ts` kiểm tra UTF-8 strict và phân khung TCP theo byte. `server.ts` quản lý route, buffer, health và số liệu.
- `gateway/tests/` có unit/mock, fixture dùng C Server thật và smoke Windows–Ubuntu. `package-lock.json`, `tsconfig.json`, `.env.example` và [hướng dẫn Gateway](../gateway/README.md) đi cùng mã.
- Node.js Windows 26.14.0, npm 11.21.3; Node.js Linux 22.23.5 dùng riêng trong thư mục QA. TypeScript 5.9.3 strict, `ws` 8.23.1. Audit npm báo 0 mục, mã thoát 0. [Node net](https://nodejs.org/api/net.html) · [ws](https://github.com/websockets/ws)

## Hợp đồng và vòng đời

Gateway đọc TCP theo byte đến LF, giới hạn 65.536 byte gồm LF. Mỗi WebSocket text message chứa một object JSON, giữ byte gốc để bảo toàn số, trường, enum và thứ tự. Các event bất đồng bộ đi qua cùng route. Bản tin sai hoặc EOF giữa frame đóng route. Lỗi nghiệp vụ C vẫn ở JSON. Lỗi transport dùng close code/reason; `UPSTREAM_CLOSED_OR_FULL` chỉ là nhận biết upstream đóng trước event đầu tiên.

TCP write false tạm dừng đọc WS đến drain. TCP→WS đọc chậm dùng ngưỡng `bufferedAmount` và callback gửi để tiếp tục. Trần queue gồm byte ghi chờ trên cả hai hướng; khi không còn ghi an toàn, đóng route với 1013. Metric không gồm byte đã chuyển vào kernel socket buffer. Heartbeat dùng ping/pong. Shutdown chờ cả hai đầu thực sự đóng. LOGIN và RECONNECT phải đi trên cùng route mới, client tự dùng MATCH_STATE; Gateway không cấp phiên hoặc gửi lại hành động.

Origin exact allowlist, WS text payload tối đa 65.535 byte, quota route và token bucket theo WebSocket. TCP đích lấy từ cấu hình. Health chỉ kiểm tra tiến trình, không dò cổng TCP. Gateway mặc định bind loopback, WS dành cho phát triển nội bộ; triển khai bên ngoài cần WSS qua biên TLS. Log chỉ có trạng thái và số liệu, không in nội dung frame.

## Bằng chứng

- Windows và Ubuntu qua 7 nhóm unit trên bản cuối. Bao gồm max frame, UTF-8 chia chunk, TCP gộp frame, thứ tự event, close giữa frame, payload giới hạn, Origin, timeout, refused, shutdown, heartbeat và client đọc chậm.
- Windows Node → Ubuntu C qua IP host-only trả 0. Ca này đăng ký, đăng nhập, lấy BXH và đăng xuất. Quan sát 4 request/4 response, RSS 53.702.656 byte, cả luồng 112,38 ms, cleanup có 0 WS/0 TCP. Dữ liệu và listener dành riêng cho QA.
- C clean build và 7 nhóm unit trả 0 tại `/home/van/LTM-Arena100-p17/qa.dMkriZ0q/build.log`. Snapshot C không thay đổi trong Prompt 17. Bài Gateway cuối tại `/home/van/LTM-Arena100-p17/verified.TI8Fm7kq/`.
- RTT request cùng Ubuntu với 20 mẫu mỗi đường ở `rtt-quick.log`: TCP trực tiếp p50/p95 0,14/2,11 ms, WS p50/p95 3,29/6,74 ms. Chênh p95 4,63 ms bao gồm WebSocket, gateway và client test; phép đo không đại diện Windows–Ubuntu.
- Fixture Python chạy heartbeat 120 giây vì nhận WS đồng bộ. Xác thực UTF-8 vẫn thực hiện bằng decoder native cho từng message. Lần chạy ban đầu ghi nhận client không phản hồi pong kịp khi tuần tự đọc nhiều roster và hết deadline chọn MAIN; fixture đã sửa tốc độ giải mã mà không đổi luật, deadline hoặc mã C.

## Soak 16E

Tiến trình 66056 xác minh là runner đúng DB và log của P16E. Vẫn **INCOMPLETE** tại mốc đọc 1.964,77 giây, 46 trận và 16 reconnect. Không tác động tiến trình. [Checkpoint 16E](P16E_BACKEND_REMEDIATION_REPORT.md)

## Kiểm thử tải và nghiệm thu

**PASS trong phạm vi tích hợp Gateway.** Các nấc tải 2, 10, 25, 50, 75 và 100 đã có mã thoát 0. Trận hoàn chỉnh 100 người và số đo 100 người cuối lấy từ lần chạy lại fixture sau khi sửa cách đọc WebSocket.

`full-retry.status` trả 0. Trận có 100 WebSocket ban đầu, 2 lượt, loại người chơi, kết thúc `MAIN_CORRECT_LAST_SUB`. SQLite có đúng 100 placement và truy vấn History/Detail/BXH qua Gateway; History và BXH khớp sau restart. Gateway xử lý 913 request và 9.858 event, 97.053 byte lên C và 51.539.315 byte xuống WebSocket (quy đổi theo chiều dài TCP frame có LF). Cleanup 0 WS/0 TCP, 0 transport error và 0 overload. RSS cuối 89.812.992 byte, CPU user/system khoảng 2,13/1,87 giây.

`reconnect=0` với 4 người, 8 lần khôi phục hợp lệ, max 7,99 ms sau TCP mới, kiểm tra snapshot, chat theo pha, bỏ qua và chuyển MAIN. `capacity=0` với 100 TCP đăng nhập và JOIN. QA đặt admission Gateway 101 để thử hành vi upstream, kết nối thứ 101 nhận close 1011 `UPSTREAM_CLOSED_OR_FULL`. O05 vẫn mở. Gateway mặc định từ chối upgrade thứ 101 với HTTP 503 nếu đã đủ route.

`database=0` trên 10.000 placement và 100 client đồng thời. History p95 216,56 ms, BXH p95 204,70 ms, kết quả và phân trang đúng. Mẫu này chạy khi soak 16E còn hoạt động.

| WebSocket client | JOIN p50 / p95 / max (ms) | Ready p95 (ms) | Roster hội tụ (ms) | ACK đáp án p95 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 3,39 / 3,39 / 4,07 | 1,47 | 19,95 | 6,41 |
| 10 | 13,80 / 21,64 / 25,77 | 19,61 | 35,51 | 4,10 |
| 25 | 35,36 / 49,91 / 52,31 | 21,56 | 92,09 | 3,86 |
| 50 | 81,12 / 156,78 / 189,85 | 57,26 | 127,04 | 6,83 |
| 75 | 137,70 / 217,83 / 233,68 | 106,12 | 301,84 | 8,69 |
| 100 | 157,10 / 373,46 / 459,02 | 168,68 | 320,97 | 117,07 |

Mẫu 100 có 100 đăng nhập/JOIN/Ready, 100 kết quả lượt, 0 JSON lỗi, 0 lỗi giao vận, 0 overload và cleanup 0 WS/0 TCP. Gateway RSS cuối 91.750.400 byte, CPU user/system 2,02/1,63 giây, 614/8.163 frame hai chiều, 71.054/42.161.050 byte. Peak buffer người dùng quan sát được là 0 trong mẫu này; bài unit backpressure xác nhận giới hạn bằng ca riêng. Log `load100-repeat.log` và `load100-repeat.status`.

Đối chứng TCP trực tiếp 100 người cùng Ubuntu trả 0 ở `qa.dMkriZ0q/direct100.log`. Đây là cửa sổ tải khác, nên phép RTT 20 mẫu ở trên là so sánh phù hợp hơn khi định lượng chênh lệch giao vận. Mức soak 16E đang chạy và khác biệt test client ảnh hưởng các số tải.

O01–O03, O05, legacy, TSan, kiểm tra leak sau shutdown đầy đủ và FIFO C bão hòa vẫn thuộc Technical Debt.

## Chạy và kiểm tra Git

Từ `gateway/`, dùng `npm ci`, `npm run build`, `npm start`. Cấu hình `TCP_HOST` và `TCP_PORT` qua `.env`. URL React kế tiếp `ws://127.0.0.1:3001/ws`. [Các bước chi tiết](../gateway/README.md)

Chỉ thay đổi trong nhánh `develop/arena100-v1.2`. Tạo `gateway/` và hai tài liệu P17, cập nhật README, giao thức, kiến trúc, hướng dẫn tích hợp, lộ trình, tiến độ, kế hoạch test và `.gitignore`. Giữ nguyên C Server và Engine. Không dùng commit, push hoặc merge. `git diff --check` trả 0. Stat tracked có 30 file, +4.181/−2.075 dòng, gồm thay đổi tích lũy từ các prompt trước. Status gọn có 30 mục modified và 21 mục untracked, gồm source Gateway và tài liệu mới.
