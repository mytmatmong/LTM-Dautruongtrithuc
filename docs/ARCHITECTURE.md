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

Web dùng store ở cấp ứng dụng để giữ cùng phiên, roster và WebSocket giữa Home, Lobby và GamePage. JOIN, Ready và START chờ ACK và bằng chứng tương ứng từ roster. Event countdown và câu hỏi chọn MAIN đi qua cùng route được C Server cấp. [Luồng Lobby Prompt 21](P21_LOBBY_INTEGRATION_REPORT.md)

Trong GamePage, store giữ lượt, generation, thao tác, câu đang công bố và điểm đã commit. Gateway giữ nguyên lớp chuyển tiếp. Trình duyệt chỉ điều hướng theo sự kiện đã xác nhận từ C. [Ánh xạ gameplay](FRONTEND_GAMEPLAY.md)

Web đọc kết quả và lịch sử qua cùng phiên socket. Khi nối lại, route mới xác thực rồi chuyển snapshot chính thức vào store sau ACK. Trình duyệt giữ mã trận và ID chủ phiên trong tab để đề nghị phục hồi. [Phục hồi kết nối](FRONTEND_RECONNECT.md) · [Truy vấn lịch sử](FRONTEND_MATCH_HISTORY.md)

C Server kiểm tra quyền bắt đầu và quản lý đếm ngược. SQLite lưu kết quả hợp lệ và điểm mang về, với định danh ổn định ngăn kết quả bị tính hai lần. C Server tính thứ hạng từng trận và BXH tổng từ kết quả đã lưu. Gateway chuyển tiếp, React hiển thị; cả hai dùng trạng thái chính thức từ C Server. Xem [D01–D06](DECISIONS.md).

Lịch sử và BXH tổng đọc SQLite trên C Server sau khi xác thực phiên. Lịch sử chi tiết kiểm tra tài khoản từng tham gia trận đã chốt. SQLite dùng connection hiện có được tuần tự hóa, WAL và busy timeout 1.500 ms. Worker thả mutex SQLite trước khi xếp bản tin phản hồi vào FIFO. [Schema và migration](DATABASE_SCHEMA.md).


## Biên phiên và dung lượng transport

Mỗi TCP route có phiên xác thực riêng. Router xử lý một trường `type` ở gốc. FIFO duy trì thứ tự từng kết nối. Trần transport và trần người chơi cùng là 100 trong bản hiện tại. Cách dành chỗ reconnect khi route cũ còn tồn tại chờ O05. [Rà soát bảo mật](BACKEND_SECURITY_REPORT.md) · [Tích hợp Gateway](GATEWAY_INTEGRATION_GUIDE.md).


## Prompt 18B — Ngân hàng câu hỏi

Nguồn câu hỏi riêng vào SQLite qua validator và importer. Khi thi, C Server chọn câu active, giữ đáp án và chốt kết quả. [Cấu trúc ngân hàng và triển khai](QUESTION_BANK.md).

## Triển khai và luồng cuối Prompt 24

Windows phục vụ bundle React và Gateway trên loopback. Gateway chuyển từng route đến C trên Ubuntu Host-Only. SQLite vận hành nằm ngoài release ứng dụng. Toàn bộ fixture dùng thư mục và database riêng. [Deployment Windows–Ubuntu](FINAL_DEPLOYMENT_GUIDE.md)

```mermaid
flowchart LR
  user((Người chơi))
  user --> account["Đăng ký · đăng nhập · đăng xuất"]
  user --> lobby["Vào phòng · Ready · chat"]
  user --> game["Chọn MAIN · trả lời · bỏ qua theo vai"]
  user --> read["Kết quả · lịch sử · BXH"]
  user --> recovery["Đăng nhập lại · nối trận"]
  owner((Chủ phòng)) --> start["Gửi START"]
  start --> lobby
```

```mermaid
sequenceDiagram
    participant W as React
    participant G as Gateway
    participant C as C Server
    participant D as SQLite
    W->>G: REGISTER hoặc LOGIN
    G->>C: JSON UTF-8 + LF
    C->>D: Tra tài khoản và giao dịch thay phiên
    D-->>C: Kết quả
    C-->>G: REGISTER_RESULT hoặc LOGIN_RESULT
    G-->>W: Bản tin WS
    W->>G: JOIN_LOBBY và SET_READY
    G->>C: Yêu cầu trên cùng TCP route
    C-->>W: Qua G, ACK và LOBBY_UPDATED
    W->>G: START_GAME từ chủ phòng
    G->>C: Kiểm chủ, roster, Ready
    C-->>W: Qua G, COUNTDOWN_STARTED rồi GAME_STARTED nếu còn hợp lệ
```

```mermaid
stateDiagram-v2
    [*] --> WAITING
    WAITING --> COUNTDOWN: C chấp nhận START
    COUNTDOWN --> WAITING: Roster không hợp lệ ở mốc kiểm tra
    COUNTDOWN --> SELECTING_MAIN: Hết 10 giây và đủ điều kiện
    SELECTING_MAIN --> SELECTING_MAIN: Cấp câu khác khi không ai đúng
    SELECTING_MAIN --> ANNOUNCING_MAIN: C chọn MAIN
    ANNOUNCING_MAIN --> ROUND_ACTIVE: Hết thời gian công bố
    ROUND_ACTIVE --> ROUND_RESULT: C chốt đáp án hoặc deadline
    ROUND_RESULT --> ROUND_ACTIVE: Tiếp tục chu kỳ
    ROUND_RESULT --> ANNOUNCING_MAIN: Đổi MAIN và chu kỳ
    ROUND_RESULT --> FINISHED: Commit kết quả hợp lệ
    FINISHED --> WAITING: Về Home và vào phòng cho trận mới
```

Dữ liệu đi từ sự kiện C qua Gateway lên store của phiên. C giữ đáp án trong SQLite và gửi đúng theo pha. Các sequence chi tiết có ACK và snapshot được vẽ trong [gửi đáp án](FRONTEND_GAMEPLAY.md) và [reconnect](FRONTEND_RECONNECT.md). Xem [ERD](DATABASE_SCHEMA.md).
