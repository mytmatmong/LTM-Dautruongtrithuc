# TÀI LIỆU GIAO THỨC TRUYỀN THÔNG (NETWORK PROTOCOL SPECIFICATION)
## Dự án: Đấu trường tri thức (Knowledge Arena) — IT4062

Đặc tả TCP gồm phòng chờ, chọn MAIN và vòng đời trận V1.3 từ lượt đầu đến GAME_FINISHED. Mục 7 mô tả reconnect, snapshot và chat.

### Trạng thái bản tin theo mã nguồn

| Trạng thái | Bản tin |
| --- | --- |
| Có đường xử lý yêu cầu trong server | `REGISTER`, `LOGIN`, `LOGOUT`, `JOIN_LOBBY`, `START_GAME`, `SELECTION_ANSWER`, `ANSWER_SUBMIT`, `SKIP_REQUEST`. |
| Có đường phát hoặc trả lời trong server | `REGISTER_RESULT`, `LOGIN_RESULT`, `LOGOUT_RESULT`, `JOIN_LOBBY_RESULT`, `LOBBY_UPDATED`, `START_GAME_RESULT`, `GAME_STARTED`, `SELECTION_QUESTION`, `SELECTION_ANSWER_RESULT`, `SELECTION_RETRY`, `SELECTION_STOPPED`, `ROLE_ASSIGNED`, `ROUND_STARTED`, `ANSWER_ACK`, `ROUND_RESULT`, `SCORE_UPDATED`, `ROUND_ANNOUNCEMENT_ENDED`, `ERROR`. |
| Đã triển khai ở mục 3.5 | `GAME_FINISHED`, `MATCH_ENDED_NO_WINNER`. |
| Dự kiến | Bỏ qua, nối lại, chat theo pha, thông báo loại cá nhân và kết quả chung cuộc V1.3. Xem mục 5. |

Trạng thái trên dựa vào đường mã hiện có. Ví dụ wire trong phần đặc tả cũ cần được xác nhận bằng kiểm thử tích hợp trước khi dùng làm hợp đồng cho Gateway.

---

## 1. CƠ CHẾ ĐÓNG GÓI VÀ GIỚI HẠN KÍCH THƯỚC (FRAMING & LIMITS)

### 1.1 Cơ chế phân tách thông điệp (Message Framing)
- **Giao thức tầng vận chuyển (Transport Layer):** TCP (Transmission Control Protocol), đảm bảo luồng byte tin cậy, theo thứ tự.
- **Quy tắc phân đoạn (Delimiter Framing):** Mỗi thông điệp trao đổi giữa Client và Server là một chuỗi JSON hợp lệ được kết thúc bằng ký tự ngắt dòng `\n` (newline character `0x0A`).
  - Hỗ trợ loại bỏ ký tự carriage return `\r` (`\r\n`) trong quá trình trích xuất.
  - Phía nhận sử dụng bộ đệm tích lũy `NetRecvBuffer` để xử lý các phân đoạn nhận dở dang (partial TCP stream) hoặc nhận nhiều gói tin cùng lúc (TCP packet coalescing).

### 1.2 Giới hạn kích thước và tham số hệ thống
| Tham số | Giá trị | Mô tả |
| :--- | :--- | :--- |
| `NET_MAX_MSG_LEN` | `65.536 byte` (64 KiB) | Kích thước tối đa của frame trên dây, gồm LF |
| `NET_BUF_CAPACITY` | `65.536 byte` (64 KiB) | Kích thước bộ đệm tích lũy nhận dữ liệu socket (`NetRecvBuffer`) |
| `MAX_MATCH_PLAYERS` | `100` | Số lượng người chơi tối đa trong một phòng đấu |
| `INITIAL_SCORE_UNITS` | 0 điểm | Tên tương thích, giá trị là điểm nguyên trên wire và trong bản ghi V1.3. |
| `TIMEOUT_SUB_SECONDS` | `15 giây` | Hạn giờ nộp đáp án cho người chơi phụ |
| `TIMEOUT_MAIN_SECONDS`| `30 giây` | Hạn giờ nộp đáp án cho người chơi chính |
| `SO_SNDTIMEO` (Broadcast) | `1,000 ms` | Timeout gửi dữ liệu tránh 1 client chậm gây nghẽn luồng phát thông báo |
| `SESSION_EXPIRY_SECONDS` | `86,400 giây` (24h) | Thời gian hiệu lực của phiên đăng nhập |

---

### Hợp đồng TCP đã kiểm thử ở Prompt 08B

- Frame tối đa **65.536 byte trên dây**, tính cả LF và CR nếu dùng CRLF. NUL chỉ dùng nội bộ. Server và CLI dùng chung giới hạn. Một frame là một JSON object UTF-8 kết thúc bằng LF. Phía nhận giữ phần dở và phần dư sau khi tách dòng.
- Server đóng kết nối vi phạm nếu vượt giới hạn hoặc chứa NUL thô. JSON sai cú pháp trong một frame hợp lệ về kích thước vẫn nhận ERROR. Client khác tiếp tục hoạt động.
- Server kiểm tra chiều dài và LF trước khi xếp hàng. JSON escape giữ tên/câu hỏi UTF-8 hợp lệ. Dispatcher ghi nguyên frame theo FIFO từng kết nối, không giữ khóa game qua I/O. Peer bị kẹt gửi hoặc vượt hàng đợi 2 MiB bị ngắt, và phần chưa gửi bị bỏ. Thời hạn gửi trên Linux là 25 ms mỗi frame. Nhánh Windows cấu hình timeout socket nhưng chưa được xác minh.
- JOIN_LOBBY_RESULT thành công đi trước LOBBY_UPDATED của chính lần JOIN. Cập nhật roster được xếp theo thứ tự sửa trạng thái. START_GAME_RESULT thành công đi trước GAME_STARTED và SELECTION_QUESTION trên socket chủ phòng. ROUND_RESULT đi trước SCORE_UPDATED. Bản tin khác vẫn có thể xuất hiện theo thứ tự được xếp trên cùng socket.
- CLI smoke gửi JSON-line JOIN_LOBBY và đọc một frame theo framing chung. Gateway về sau cần giữ UTF-8, một JSON object mỗi frame, giới hạn byte và thứ tự nhận. Khi chuyển TCP sang WebSocket, chỉ chuyển object hoàn chỉnh và giữ thông báo lỗi/EOF. Gateway thuộc giai đoạn sau.

## 2. TRÌNH TỰ TRAO ĐỔI TỔNG THỂ (PROTOCOL LIFECYCLE)

```mermaid
sequenceDiagram
    autonumber
    actor C as Client
    participant S as Server
    participant DB as SQLite DB

    Note over C,S: Giai đoạn 1: Xác thực tài khoản
    C->>S: REGISTER {"type":"REGISTER", "username", "password"}
    S->>DB: Kiểm tra & tạo user (băm password SHA-256 + salt)
    S-->>C: REGISTER_RESULT {"type":"REGISTER_RESULT", "status":"ok", "user_id"}

    C->>S: LOGIN {"type":"LOGIN", "username", "password"}
    S->>DB: Xác thực mật khẩu & tạo session token
    S-->>C: LOGIN_RESULT {"type":"LOGIN_RESULT", "status":"ok", "session_id"}

    Note over C,S: Giai đoạn 2: Phòng chờ (Lobby)
    C->>S: JOIN_LOBBY {"type":"JOIN_LOBBY", "session_id"}
    S-->>C: JOIN_LOBBY_RESULT {"type":"JOIN_LOBBY_RESULT", "status":"ok", "match_id"}
    S-->>All: LOBBY_UPDATED (Broadcast danh sách người chơi trong phòng)

    Note over C,S: Giai đoạn 3: Bắt đầu trận & Chọn người chơi chính
    C->>S: START_GAME {"type":"START_GAME", "session_id"}
    S-->>C: START_GAME_RESULT {"type":"START_GAME_RESULT", "status":"ok"}
    S-->>All: COUNTDOWN_STARTED lúc 10 giây, sau đó COUNTDOWN_TICK
    S-->>All: GAME_STARTED {"type":"GAME_STARTED", "state":"SELECTING_MAIN"}
    S-->>All: SELECTION_QUESTION {"type":"SELECTION_QUESTION", "content", "options"}
    C->>S: SELECTION_ANSWER (match_id, selection_attempt, question_id, choice)
    S-->>C: SELECTION_ANSWER_RESULT {"type":"SELECTION_ANSWER_RESULT", "status":"ok"}
    Note over S,All: Sau 15 giây, thử câu mới nếu chưa ai đúng
    S-->>All: ROLE_ASSIGNED (MAIN, roster, 5 giây công bố)

    Note over C,S: Giai đoạn 4: Lượt thi và công bố kết quả
    S-->>All: ROUND_STARTED (round_id, phase_id, question_id, deadlines)
    C->>S: ANSWER_SUBMIT (match_id, round_id, phase_id, question_id, choice)
    S-->>C: ANSWER_ACK {"type":"ANSWER_ACK", "status":"ok", "round_id"}
    Note over S: Chốt khi cả hai vai hoàn tất (SUB 15s, MAIN 30s)
    S-->>All: ROUND_RESULT {"type":"ROUND_RESULT", "outcome", "new_main_id"}
    S-->>All: SCORE_UPDATED {"type":"SCORE_UPDATED", "round_id", "scores": [...]}

    S-->>All: ROUND_ANNOUNCEMENT_ENDED sau 5 giây
    Note over C,S: Server chuyển MAIN nếu cần rồi mở lượt mới hoặc chốt trận
```

---

## 3. CHI TIẾT CÁC BẢN TIN VÀ ĐẶC TẢ TRƯỜNG DỮ LIỆU

### 3.1 Nhóm xác thực (Authentication)

#### 1. `REGISTER` (Client ➔ Server)
- **Mục đích:** Đăng ký tài khoản người dùng mới.
- **Trường bắt buộc:**
  - `type` (string): `"REGISTER"`
  - `username` (string): Độ dài từ 3 đến 32 ký tự
  - `password` (string): Độ dài tối thiểu 6 ký tự
- **Ví dụ JSON:**
```json
{"type":"REGISTER","username":"alice","password":"secret_password_123"}
```

#### 2. `REGISTER_RESULT` (Server ➔ Client)
- **Trường dữ liệu:**
  - `type`: `"REGISTER_RESULT"`
  - `status`: `"ok"` hoặc `"error"`
  - `payload`:
    - `user_id` (integer): ID tài khoản nếu thành công
    - `username` (string): Tên đăng ký
    - `error_code` (string, nếu lỗi): `"INVALID_INPUT"`, `"USER_EXISTS"`, `"INTERNAL_ERROR"`
    - `message` (string, nếu lỗi): Thông báo giải thích lỗi
- **Ví dụ thành công:**
```json
{"type":"REGISTER_RESULT","status":"ok","payload":{"user_id":1,"username":"alice"}}
```
- **Ví dụ thất bại:**
```json
{"type":"REGISTER_RESULT","status":"error","payload":{"error_code":"USER_EXISTS","message":"Tên đăng nhập đã tồn tại"}}
```

#### 3. `LOGIN` (Client ➔ Server)
- **Mục đích:** Xác thực và xin cấp thẻ phiên (`session_id`).
- **Trường bắt buộc:**
  - `type` (string): `"LOGIN"`
  - `username` (string)
  - `password` (string)
- **Ví dụ JSON:**
```json
{"type":"LOGIN","username":"alice","password":"secret_password_123"}
```

#### 4. `LOGIN_RESULT` (Server ➔ Client)
- **Trường dữ liệu:**
  - `status`: `"ok"` hoặc `"error"`
  - `payload`:
    - `session_id` (string): Chuỗi token phiên 64 ký tự hex ngẫu nhiên
    - `user_id` (integer)
    - `username` (string)
    - `error_code` (nếu lỗi): `"INVALID_INPUT"`, `"AUTH_FAILED"`, `"INTERNAL_ERROR"`
- **Ví dụ thành công:**
```json
{"type":"LOGIN_RESULT","status":"ok","payload":{"session_id":"7c9e6679f...","user_id":1,"username":"alice"}}
```

#### 5. `LOGOUT` (Client ➔ Server)
- **Mục đích:** Hủy phiên làm việc và rời phòng nếu đang ở sảnh chờ.
- **Trường bắt buộc:**
  - `type`: `"LOGOUT"`
  - `session_id`: Token phiên làm việc
- **Ví dụ JSON:**
```json
{"type":"LOGOUT","session_id":"7c9e6679f..."}
```

---

### 3.2 Nhóm phòng chờ (Lobby Management)

#### 6. `JOIN_LOBBY` (Client ➔ Server)
- **Mục đích:** Đăng ký vào hàng đợi thi đấu.
- **Trường bắt buộc:** `type`: `"JOIN_LOBBY"`, `session_id`: Token phiên.
- **Ví dụ JSON:**
```json
{"type":"JOIN_LOBBY","session_id":"7c9e6679f..."}
```

#### 7. `JOIN_LOBBY_RESULT` (Server ➔ Client)
- **Trường dữ liệu:**
  - `status`: `"ok"` hoặc `"error"`
  - `payload`: `match_id` (int), `player_count` (int), `message` (string)
  - `error_code` (nếu lỗi): `"UNAUTHORIZED"`, `"INVALID_STATE"`, `"ALREADY_JOINED"`, `"LOBBY_FULL"`
- **Ví dụ thành công:**
```json
{"type":"JOIN_LOBBY_RESULT","status":"ok","payload":{"match_id":101,"player_count":3,"message":"Tham gia phòng chờ thành công"}}
```

#### 8. `LOBBY_UPDATED` (Server ➔ All Clients Broadcast)
- **Mục đích:** Cập nhật danh sách người chơi hiện có trong sảnh chờ thời gian thực.
- **Ví dụ JSON:**
```json
{"type":"LOBBY_UPDATED","match_id":101,"player_count":2,"players":[{"user_id":1,"username":"alice"},{"user_id":2,"username":"bob"}]}
```

#### 9. `START_GAME` (Client Host ➔ Server)
- **Mục đích:** Người dùng khởi xướng bắt đầu trận đấu (chỉ hợp lệ với chủ phòng khi 2–100 thành viên đều Ready).
- **Ví dụ JSON:**
```json
{"type":"START_GAME","session_id":"7c9e6679f..."}
```

#### 10. `START_GAME_RESULT` (Server ➔ Client Host)
- **Ví dụ phản hồi:**
```json
{"type":"START_GAME_RESULT","status":"ok","payload":{"phase":"COUNTDOWN"}}
```

---

### 3.3 Nhóm phân vai người chơi chính (Main Selection Phase)

#### 11. `GAME_STARTED` (Server ➔ All Clients Broadcast)
- **Mục đích:** Thông báo trận đấu bắt đầu, phòng chuyển sang trạng thái phân vai.
- **Ví dụ JSON:**
```json
{"type":"GAME_STARTED","match_id":101,"player_count":3,"state":"SELECTING_MAIN","initial_score":0}
```

#### 12. `SELECTION_QUESTION` (Server → người chơi trong trận)

`GAME_STARTED` mở pha chọn. `match_id` nằm cấp gốc. Payload gồm `selection_attempt`, `question_id` (số nguyên), `content` (chuỗi), `options` (map khóa A–D thành chuỗi) và `timeout_seconds` (15). Server xác lập cửa sổ monotonic chung khi đưa câu hỏi vào FIFO. Client có thể hiển thị thời gian ước tính từ sự kiện nhận được. Server giữ kín đáp án.

```json
{"type":"SELECTION_QUESTION","match_id":101,"payload":{"selection_attempt":1,"question_id":501,"content":"Thủ đô của Việt Nam là gì?","options":{"A":"Đà Nẵng","B":"Hà Nội"},"timeout_seconds":15}}
```

#### 13. `SELECTION_ANSWER` (Client → Server)

Gửi ba ID số nguyên dương và `choice` là một khóa có trong câu hỏi. Phiên phải hợp lệ và gắn với kết nối của người chơi có quyền thi. Client có thể truyền `session_id` dạng chuỗi hoặc dùng phiên đã đăng nhập trên kết nối đó. Mỗi người được xác nhận một đáp án hợp lệ mỗi đợt.

```json
{"type":"SELECTION_ANSWER","match_id":101,"selection_attempt":1,"question_id":501,"choice":"B"}
{"type":"SELECTION_ANSWER_RESULT","status":"ok","payload":{"match_id":101,"selection_attempt":1,"question_id":501,"reception_sequence":17}}
```

`SELECTION_ANSWER_RESULT` xác nhận nhận đáp án, với sequence nguyên tăng dần. Server ghi thời gian khi tách được frame có LF, trước xác thực và truy vấn SQLite. Cửa sổ nhận gồm thời điểm bắt đầu và loại trừ deadline. Timer chờ xử lý xong các frame đã đến trong hạn. Sau đủ 15 giây, người trả lời đúng có sequence nhỏ nhất trở thành MAIN. Các mã lỗi gồm `NOT_IN_MATCH`, `INVALID_STATE`, `WRONG_MATCH`, `STALE_SELECTION`, `WRONG_QUESTION`, `ALREADY_SUBMITTED`, `INVALID_CHOICE` và `TIMEOUT`.

#### 14. Thử lại, công bố và dừng (Server → người chơi trong trận)

- `SELECTION_RETRY` báo hết cửa sổ mà chưa có người đúng. Nếu còn câu hợp lệ, server gửi `SELECTION_QUESTION` với đợt tăng một và ID câu mới.
- `ROLE_ASSIGNED` mở 5 giây công bố, gồm ID, tên và số thứ tự của MAIN, ID đợt và câu, số người và danh sách `players` có `user_id`, `player_number`, `role`, `score_units`. Hết công bố, server mở đúng một `ROUND_STARTED` cho lượt 1 nếu có thể tiếp tục.
- `SELECTION_STOPPED` báo dừng kỹ thuật. Lý do đã triển khai gồm `QUESTION_BANK_EXHAUSTED`, `INVALID_QUESTION_DATA`, `DATABASE_ERROR`, `SELECTION_UNAVAILABLE` và `MAIN_CONNECTION_LOST`. Khi hết câu hợp lệ, server chốt D01/D02 và phát GAME_FINISHED sau commit. Với lỗi kỹ thuật, server dừng trận và giữ trạng thái chờ xử lý. Reconnect thuộc Prompt 14.

```json
{"type":"SELECTION_RETRY","match_id":101,"selection_attempt":1,"question_id":501,"reason":"NO_CORRECT_ANSWER"}
{"type":"SELECTION_STOPPED","match_id":101,"selection_attempt":1,"question_id":501,"reason":"QUESTION_BANK_EXHAUSTED"}
{"type":"ROLE_ASSIGNED","match_id":101,"payload":{"main_user_id":7,"main_username":"alice","player_number":42,"selection_attempt":1,"question_id":501,"announcement_seconds":5,"player_count":2,"players":[{"user_id":7,"player_number":42,"role":"MAIN","score_units":0},{"user_id":8,"player_number":55,"role":"SUB","score_units":0}]}}
```

---

### 3.4 Nhóm thi đấu chính thức theo Prompt 11

- `ROUND_STARTED` (S → người đang thi) có `match_id`, payload gồm `round_id`, `phase_id`, `question_id`, `content`, `options`, `sub_timeout_seconds` (15) và `main_timeout_seconds` (30). Hai cửa sổ mở cùng lúc. Tại đúng mốc hết hạn, server từ chối đáp án. Server lấy mốc monotonic khi tách được frame đủ LF. Hết hạn SUB vẫn chờ MAIN tới khi MAIN trả lời hoặc hết hạn. Chỉ chốt khi cả hai nhóm đã xong và các frame được nhận trong hạn đã qua bước xử lý.
- `ANSWER_SUBMIT` (C → S) yêu cầu cả bốn ID là số nguyên dương và `choice` có trong `options`. Phiên hợp lệ phải gắn với kết nối đã tham gia trận. `phase_id` hiện dùng cùng giá trị với `round_id`. Mỗi người xác nhận tối đa một lần.
- `ANSWER_ACK` (S → C) với `status:"ok"` trả payload `round_id` và `accepted:true`. Lỗi trả trong `error.code` và `error.message`. Mã gồm `UNAUTHORIZED`, `INVALID_MATCH`, `INVALID_ROUND` (gồm sai định danh lượt/pha/câu), `INVALID_STATE`, `INVALID_ROLE`, `INVALID_CHOICE`, `ALREADY_SUBMITTED` và `TIMEOUT`. ACK chỉ xác nhận việc nhận, thông tin đúng sai được công bố sau khi chốt lượt.
- `ROUND_RESULT` (S → thành viên vừa tham gia lượt) có `round_id` ở cấp gốc. Payload chứa `match_id`, `question_id`, `correct_choice`, `outcome` (`MAIN_CORRECT`, `MAIN_WRONG`, `MAIN_SKIPPED`), `main_timeout`, `sub_correct`, `sub_wrong`, `pool`, `discarded`, `announcement_seconds:5`, `active_count`, `pending_end`, `successor_skip_remaining` và mảng `deltas`. Delta gồm `user_id`, `old_score`, `score_delta`, `new_score`, `timeout`, `status`, `role`, `skip_remaining` và `bring_home` (0 nếu đã bị loại, null nếu còn thi). `new_main_id` là MAIN sau chuyển giao nếu có. `winner_user_id` chỉ là dữ liệu chuyển giao cho Prompt 13 khi `pending_end` bằng true.
- `SCORE_UPDATED` sau `ROUND_RESULT` có `match_id`, payload `round_id` và `scores`, trong đó `score` là điểm nguyên. Kết quả và điểm chỉ được phát sau khi giao dịch lịch sử SQLite thành công. Nếu giao dịch lỗi, nhận `ERROR` với `error.code:"ROUND_FINALIZATION_FAILED"`.
- `SKIP_REQUEST` (C → S) dùng cùng bốn ID như `ANSWER_SUBMIT`. Chỉ MAIN còn quyền, chưa xác nhận đáp án, đúng pha và trước hạn mới dùng được. `SKIP_RESULT` trả `accepted:true` và `skip_remaining:0` khi server giữ chỗ cho hành động. Kết quả chính thức và quyền sau lượt chỉ được áp dụng sau commit. Mã lỗi dùng chung với `ANSWER_ACK`, cộng `SKIP_USED`. ACK đáp án hợp lệ có thêm `reception_sequence`. `ROLE_ASSIGNED` có `skip_remaining:1` khi cấp vai MAIN ban đầu.
- `PLAYER_ELIMINATED` (S → người vừa bị loại) theo sau kết quả và bảng điểm, có `round_id` và `bring_home:0`. `ROUND_ANNOUNCEMENT_ENDED` có `match_id` và `round_id`, đánh dấu hết 5 giây công bố. Người vừa bị loại sau đó nhận `RETURN_HOME` với `reason:"ELIMINATED"` và vẫn giữ phiên đăng nhập. Server chặn thao tác thi của họ.
- `MAIN_CHANGED` (S → người còn thi) công bố `match_id`, `round_id`, `main_user_id`, `username`, `player_number`, `score`, `skip_remaining:1`, `main_generation` và `announcement_seconds`. Nếu còn nhiều SUB đúng khi MAIN cũ sai, server công bố 5 giây rồi gửi `MAIN_ANNOUNCEMENT_ENDED`. Nếu chỉ một SUB đúng, server công bố với `announcement_seconds:0` và chuyển giao ứng viên thắng ngay sau pha kết quả lượt.

```json
{"type":"ROUND_STARTED","match_id":101,"payload":{"round_id":1,"phase_id":1,"question_id":2001,"content":"Giao thức nào cung cấp luồng byte tin cậy?","options":{"A":"UDP","B":"IP","C":"TCP"},"sub_timeout_seconds":15,"main_timeout_seconds":30}}
{"type":"ANSWER_SUBMIT","match_id":101,"round_id":1,"phase_id":1,"question_id":2001,"choice":"C"}
{"type":"ANSWER_ACK","status":"ok","payload":{"round_id":1,"accepted":true}}
{"type":"ROUND_ANNOUNCEMENT_ENDED","match_id":101,"round_id":1}
```

---

### 3.5 Nhóm kết thúc trận & Báo lỗi hệ thống

#### 20. `GAME_FINISHED` (Server → người còn trong trận)

Sau công bố kết quả lượt, server kiểm tra việc loại, kết thúc hoặc chuyển MAIN. Nếu chơi tiếp, server tự phát `ROUND_STARTED` sau khi hoàn thành công bố, gồm `round_id` tăng toàn trận, `phase_id` cùng giá trị, `total_rounds` đã chốt, `cycle_round` bắt đầu từ 1 cho MAIN mới, `main_generation`, `main_user_id` và `skip_remaining`. `ROUND_RESULT` có các bộ đếm tại lúc lượt được chốt cùng generation của MAIN đã chơi lượt đó.

`GAME_FINISHED` chỉ được phát sau SQLite commit. Payload gồm `reason`, `winner_user_id` (-1 nếu điều kiện không chỉ định người thắng), `winner_username`, `total_rounds`, `cycle_rounds`, `main_generation` và `final_scores`. Mỗi hàng có `user_id`, `username`, `player_number`, `score` tích lũy, `bring_home`, `rank`, `role` và `status`. Bảng chỉ hiển thị điểm mang về dương. Hạng bằng 1 cộng số người có điểm cao hơn. SQLite vẫn lưu kết quả của toàn bộ roster.

Lý do hợp lệ gồm `MAIN_CORRECT_LAST_SUB`, `MAIN_SKIPPED_LAST_SUB`, `SOLE_CORRECT_SUB`, `ALL_WRONG`, `MAIN_CYCLE_COMPLETED`, `QUESTION_BANK_EXHAUSTED`. Trường hợp `ALL_WRONG` gửi thông báo ngắn `MATCH_ENDED_NO_WINNER` cho người vừa bị loại trước `RETURN_HOME`. Các người bị loại trước đó đã về trang chủ. Khi lưu kết quả thất bại, server gửi `ERROR` mã `MATCH_FINALIZATION_FAILED` và giữ trận ở trạng thái lỗi. Sau kết thúc hợp lệ, client có thể gửi `JOIN_LOBBY` bằng phiên hiện tại để vào trận mới.

```json
{"type":"GAME_FINISHED","match_id":101,"payload":{"reason":"MAIN_CORRECT_LAST_SUB","winner_user_id":7,"winner_username":"alice","total_rounds":1,"cycle_rounds":1,"main_generation":1,"final_scores":[{"user_id":7,"username":"alice","player_number":42,"score":20,"bring_home":20,"rank":1,"role":1,"status":1}]}}
```

#### 21. `ERROR` (Server ➔ Client)
- **Mục đích:** Phản hồi thông báo lỗi chung khi nhận phải dữ liệu rác, lỗi cú pháp hoặc bất thường mạng.
- **Ví dụ JSON:**
```json
{"type":"ERROR","status":"error","payload":{"code":"INVALID_JSON","message":"Thông điệp JSON không hợp lệ hoặc không hỗ trợ"}}
```

---

## 4. CƠ CHẾ XỬ LÝ MẤT KẾT NỐI (HÀNH VI CŨ)

1. **Client mất kết nối trong phòng chờ (Lobby Phase):**
   - Khi `net_recv_message()` trả về `NET_STATUS_EOF` hoặc lỗi socket `NET_STATUS_ERR_SOCKET`:
   - Server lập tức thu hồi và xóa player khỏi RAM (`match_remove_player()`).
   - Gọi `db_session_invalidate_all_for_user()` vô hiệu hóa phiên đăng nhập trong Database.
   - Phát thông báo `LOBBY_UPDATED` cho các client còn lại trong phòng.
2. **Client mất kết nối trong trận đấu (In-Game Phase):**
   - Trạng thái người chơi được đánh dấu `PLAYER_STATUS_DISCONNECTED`.
   - Socket `socket_fd` được gán về `-1` và đóng bằng `CLOSE_SOCKET()`.
   - Các bản tin broadcast tiếp theo tự động lọc bỏ socket âm để tránh làm nghẽn quá trình gửi thông điệp tới người chơi còn sống.
   - Khi phân chia điểm hoặc chấm giải, người chơi mất kết nối không được chia thêm điểm.
3. **Thu hồi tài nguyên luồng (Thread Cleanup):**
   - Mỗi kết nối client được phục vụ bởi một luồng độc lập (`handle_client_thread`).
   - Khi thoát vòng lặp nhận dữ liệu: giải phóng `NetRecvBuffer`, giải phóng `msg_buf`, giảm biến đếm `g_active_clients` dưới khóa mutex `lock_sync()`, và giải phóng bộ nhớ `ClientContext`.
   - Server vẫn tiếp tục hoạt động và phục vụ các kết nối khác bình thường.

## 5. Kế hoạch giao thức V1.3

Tên và schema bản tin mới sẽ được chốt khi triển khai cùng CLI. Giữ TCP với JSON UTF-8 kết thúc bằng LF.

| Nhóm | Hành vi và dữ liệu dự kiến |
| --- | --- |
| Lobby | Số thứ tự, Ready, phản hồi đổi Ready, đếm ngược 10 giây và xử lý thiếu người. Áp dụng quyền chủ phòng, toàn phòng Ready, 2–100 người và một trận theo D04–D06. |
| Chọn MAIN | Đã triển khai ở mục 3.3. Đã chốt D01/D02 khi hết câu. |
| Lượt | Định danh và deadline đã triển khai ở mục 3.4. Bỏ qua và sự kiện trạng thái xác nhận cho cả phòng nằm trong phần tiếp theo. |
| Kết quả | Công bố, điểm nguyên, bỏ qua, loại và chuyển vai đã triển khai ở mục 3.4. Chu kỳ và kết quả chung cuộc đã triển khai ở mục 3.5. |
| Chung cuộc | Nối bản tin kết thúc với luồng server. Lý do kết thúc, điểm mang về, BXH đồng hạng và lịch sử. Áp dụng D01/D02 cho điểm và đồng hạng khi hết câu hỏi hợp lệ. Tách lỗi kỹ thuật. BXH tổng truy vấn kết quả hợp lệ đã lưu theo D03. |
| Nối lại và chat | Đã triển khai qua TCP ở mục 7. Khôi phục vị trí thi đấu theo phiên và chỉ mở chat ở pha được phép. |

Kiểm thử giới hạn payload khi có đủ 100 người, gửi từng phần, client chậm, sự kiện trùng và mất kết nối trước khi dùng hợp đồng này cho Gateway.

### Trạng thái giao thức cho D01–D06

| Phân loại | Bản tin | Hợp đồng đích V1.3 |
| --- | --- | --- |
| Đã triển khai Prompt 09 | START_GAME / START_GAME_RESULT | C Server xác thực chủ phòng, số lượng, Ready và trạng thái. Dùng lỗi phân biệt không có quyền, thiếu người, chưa Ready hoặc đang thi đấu. Mã lỗi xem mục 6. |
| Đã triển khai Prompt 09 | JOIN_LOBBY / JOIN_LOBBY_RESULT, LOBBY_UPDATED, GAME_STARTED | Giới hạn một phòng 2–100 người khi bắt đầu; người thứ 101 bị từ chối. Thêm Ready và pha vào trạng thái phòng. GAME_STARTED phát khi hết đếm ngược và điều kiện đã được kiểm tra lại. |
| Đã triển khai Prompt 09 | SET_READY / SET_READY_RESULT | Giá trị boolean Ready/Unready đi kèm phiên hợp lệ; server xác thực và phát trạng thái phòng cập nhật. |
| Đã triển khai Prompt 09 | COUNTDOWN_STARTED / COUNTDOWN_TICK | Thông báo pha và mốc kết thúc đếm ngược 10 giây theo server; đồng bộ thời gian còn lại theo luật. Các biến động trong đếm ngược còn chờ quyết định. |
| Đã triển khai Prompt 13 | GAME_FINISHED | Chốt trận hợp lệ sau SQLite commit, gồm điểm mang về và xếp hạng theo D01/D02. |
| Đã triển khai Prompt 15 | GET_LEADERBOARD / LEADERBOARD_RESULT | Truy vấn BXH tổng từ kết quả V1.3 hợp lệ đã lưu, tổng điểm mang về và đồng hạng theo D03. |


Tên bản tin mới là tên đề xuất. Phân khung TCP vẫn dùng JSON UTF-8 kết thúc bằng LF. C Server quyết định trạng thái và kết quả.

## 6. Phòng chờ đang triển khai theo Prompt 09

Server giữ một roster tối đa 100 thành viên, một chủ phòng và tối đa một COUNTDOWN hoặc một trận. Các pha wire là `WAITING`, `COUNTDOWN`, `IN_GAME`. Dây vẫn là TCP JSON UTF-8 theo LF, tối đa 65.536 byte gồm LF.

`SET_READY_RESULT` xác nhận từng yêu cầu. `LOBBY_UPDATED` là snapshot đầy đủ. Server có thể gộp các thay đổi Ready gần nhau trong nhịp timer 100 ms rồi phát roster mới nhất. Các thao tác làm đổi roster hoặc pha vẫn phát snapshot theo luồng xử lý của chúng. Client cần cập nhật toàn bộ roster từ snapshot và dùng `GET_LOBBY` nếu cần đọc ngay trạng thái hiện hành.

Khi nhiều người JOIN gần nhau, hai snapshot JOIN liên tiếp đang chờ gửi cho một thành viên đã có trong phòng có thể được gộp thành snapshot mới nhất. ACK và snapshot của chính người vừa JOIN vẫn được giữ. FIFO giữ nguyên thứ tự của các frame đã bắt đầu gửi, phản hồi riêng và sự kiện chuyển pha.

| Bản tin | Chiều | Dữ liệu và điều kiện |
| --- | --- | --- |
| JOIN_LOBBY / JOIN_LOBBY_RESULT | C → S / S → C | Phiên hợp lệ gắn vào chính socket, chưa là thành viên và chỉ ở WAITING. Thành công cấp số ngẫu nhiên còn trống và Ready=false. Lỗi thuộc `error.code`. |
| LEAVE_LOBBY / LEAVE_LOBBY_RESULT | C → S / S → C | Thành viên đúng phiên/route rời khi WAITING. Sau phản hồi thành công, roster mới đến các thành viên còn lại. `HOST_POLICY_PENDING` khi chủ phòng yêu cầu rời mà vẫn còn thành viên. |
| SET_READY / SET_READY_RESULT | C → S / S → C | Trường `ready` là boolean ở gốc. Phiên và connection quyết định thành viên, `user_id` do client gửi không có quyền đổi người khác. Giá trị lặp vẫn thành công nhưng không broadcast mới. |
| GET_LOBBY / GET_LOBBY_RESULT | C → S / S → C | Thành viên phòng đang chờ hoặc đếm ngược xem roster hiện tại. Server trả kết quả rồi gửi LOBBY_UPDATED riêng cho socket yêu cầu. |
| LOBBY_UPDATED | S → C | `match_id`, `player_count`, `phase`, `host_user_id` và `players`. Mỗi thành viên có `user_id`, `username`, `ready`, `is_host`, `player_number`. `host_user_id=0` biểu thị quyền chủ chưa khả dụng. Roster không mang thông tin xác thực. |
| START_GAME / START_GAME_RESULT | C → S / S → C | Chỉ chủ phòng, 2–100 người đều Ready, phiên và route còn hợp lệ, pha WAITING. Thành công trả `payload.phase=COUNTDOWN`. |
| COUNTDOWN_STARTED, COUNTDOWN_TICK | S → C | `match_id`, `countdown_id` và `remaining_seconds` nguyên. STARTED bắt đầu ở 10. TICK chỉ phát khi giá trị giây còn lại thay đổi. Không truyền mốc monotonic tuyệt đối. |
| GAME_STARTED, SELECTION_QUESTION | S → C | Sau kiểm tra lại ở mốc cuối, server chốt roster theo thứ tự LOBBY_UPDATED (IN_GAME), GAME_STARTED rồi SELECTION_QUESTION theo mục 3.3. |

Yêu cầu lobby dùng `session_id` chuỗi ở gốc hoặc phiên đã gắn trên connection nếu không gửi trường đó. Mã lỗi gồm `UNAUTHORIZED`, `NOT_IN_LOBBY`, `NOT_ENOUGH_PLAYERS`, `NOT_READY`, `INVALID_INPUT`, `INVALID_STATE`, `HOST_POLICY_PENDING`, `ALREADY_JOINED` và `LOBBY_FULL` theo từng lệnh. Sau START thành công, chủ phòng nhận START_GAME_RESULT trước LOBBY_UPDATED (COUNTDOWN) và COUNTDOWN_STARTED. Request khác có thể gặp broadcast đi trước phản hồi, tùy thứ tự FIFO đã xếp. Dùng `type` để phân loại.

```json
{"type":"SET_READY","ready":true}
{"type":"SET_READY_RESULT","status":"ok"}
{"type":"LOBBY_UPDATED","match_id":1,"player_count":1,"phase":"WAITING","host_user_id":2,"players":[{"user_id":2,"username":"van","ready":true,"is_host":true,"player_number":46}]}
{"type":"START_GAME_RESULT","status":"error","error":{"code":"NOT_READY"}}
{"type":"COUNTDOWN_STARTED","match_id":1,"countdown_id":1,"remaining_seconds":10}
{"type":"COUNTDOWN_TICK","match_id":1,"countdown_id":1,"remaining_seconds":9}
```

O01/O02 chưa có chính sách chính thức. Request sửa roster trong COUNTDOWN bị từ chối. Khi roster hoặc phiên mất tính hợp lệ, server kết thúc kiểm tra về WAITING và phát roster. Reconnect trong trận xem mục 7.

## 7. Reconnect, đồng bộ và chat

- `RECONNECT` có `match_id` nguyên dương. Trước đó client cần `LOGIN` trên chính TCP mới. Server đối chiếu tài khoản, token gắn với kết nối và vị trí của người chơi trong trận. Thành công trả `MATCH_STATE` rồi `RECONNECT_RESULT`. Khi đổi route, server vô hiệu route trước và dọn các frame còn trong hàng đợi cũ. Cleanup chỉ thu hồi token của kết nối vừa đóng.
- `GET_MATCH_STATE` có cùng `match_id`, dành cho route hiện tại. Thành công trả `MATCH_STATE` rồi `GET_MATCH_STATE_RESULT`. `MATCH_STATE` có pha, `round_id`, `phase_id`, đợt chọn, chu kỳ/generation MAIN, `you` (vai, điểm, số thứ tự, `confirmed`, `skipped`, quyền bỏ qua), roster có `online` và `remaining_ms`. `server_now_ms` và `deadline_ms` dùng cùng đồng hồ monotonic của server, giá trị 0 cho deadline khi pha không có bộ đếm. `question`/ `result` là bản tin công khai lồng trong snapshot hoặc `null` theo pha và quyền xem. Snapshot không chứa dữ liệu xác thực.
- Server giữ deadline cũ. Khi cửa sổ trả lời của người chơi đã hết hoặc đang chấm lượt, yêu cầu đổi route trả `DEADLINE_PASSED`. Nếu còn quyền thi ở pha sau, client có thể yêu cầu lại để nhận trạng thái hiện tại. Người bị loại nhận `ELIMINATED`; trận cũ hoặc lỗi nhận `MATCH_NOT_ACTIVE`. Thay route ở phòng chờ/countdown trả `LOBBY_POLICY_PENDING` theo phạm vi O01/O02. Kết nối hiện tại vẫn đọc snapshot được.
- `CHAT_SEND` có `message` dạng chuỗi. Server lấy tên và ID từ tài khoản đã xác thực. Giới hạn 512 byte UTF-8 của chuỗi JSON đã escape, không tính dấu nháy bao ngoài. Từ chối chuỗi rỗng, chuỗi chỉ có dấu cách hoặc ký tự điều khiển, cùng yêu cầu có trường `message` trùng. Mỗi thành viên được gửi tối đa một lần mỗi 750 ms. Nếu backlog của route nhận vượt 128 KiB, server bỏ frame chat cho route đó để dành chỗ cho sự kiện gameplay.
- Chat mở trong phòng chờ, công bố kết quả lượt và nhóm người còn trong phòng sau kết thúc. Nhóm sau trận giữ riêng cho những người còn quyền và đang kết nối. JOIN vào phòng mới rời nhóm cũ. Danh sách nhóm được dọn khi có countdown mới. `CHAT_EVENT` gồm `match_id`, `scope` (`LOBBY`, `ROUND_RESULT`, `POSTGAME`), `user_id`, `username`, `message`. Người gửi cũng nhận event và sau đó nhận `CHAT_RESULT`. Lỗi gồm `UNAUTHORIZED`, `NOT_IN_ROOM`, `CHAT_LOCKED`, `INVALID_MESSAGE` và `RATE_LIMITED`. Tin bị khóa không được lưu hoặc phát lại.

## 8. Lịch sử thi đấu và bảng xếp hạng tổng

Ba yêu cầu dùng phiên LOGIN trên chính kết nối TCP. Server lấy tài khoản từ phiên. Nếu có `session_id` trong request, giá trị phải trùng token đã gắn với kết nối. Token phát ở dạng `sess_` và 32 ký tự hex.

| Client → Server | Server → Client | Các hàng trong `payload.rows` |
| --- | --- | --- |
| `GET_MATCH_HISTORY` | `MATCH_HISTORY_RESULT` | Lịch sử cá nhân theo match ID giảm dần, ngày bắt đầu/kết thúc, số người, số lượt, winner, lý do, vai/trạng thái, điểm tích lũy, điểm mang về và hạng. |
| `GET_MATCH_DETAIL` | `MATCH_DETAIL_RESULT` | Trận V1.3 đã chốt mà tài khoản từng tham gia, gồm cả người bị loại. Gửi `match_id` nguyên dương và `section` theo mục dưới. |
| `GET_LEADERBOARD` | `LEADERBOARD_RESULT` | `user_id`, `username`, `total_points`, `rank` của người có tổng điểm dương. |

`section` mặc định là `SUMMARY`. `MY_RESULT` trả vai, số thứ tự, trạng thái, điểm và hạng của người yêu cầu. `PLAYERS` trả kết quả của roster chung cuộc theo hạng rồi ID. `ROUNDS` trả lượt theo ID tăng dần, outcome, generation, MAIN kế nhiệm và diễn biến điểm, timeout, quyền bỏ qua, trạng thái và kết quả xác nhận của chính tài khoản. Các câu hỏi, phương án, đáp án và dữ liệu xác thực nằm ngoài payload lịch sử.

`limit` và `offset` là số nguyên JSON, mặc định 20 và 0. Giới hạn là 1–50 và 0–1.000.000. `SUMMARY` và `MY_RESULT` chỉ trả một hàng nên dùng trang mặc định. Phản hồi thành công có `status:"ok"`, payload gồm `rows`, `count`, `limit`, `offset`, `has_more`. Gửi `offset + count` để lấy trang kế nếu `has_more` là true. Hạng được tính trên toàn bộ người chơi trước khi cắt trang. ID chỉ giữ thứ tự hiển thị ổn định giữa các hàng đồng hạng. Nếu có trận mới chốt giữa hai request, thứ tự trang có thể thay đổi.

Lỗi trả ở `error.code`, gồm `UNAUTHORIZED`, `INVALID_PAGE`, `INVALID_INPUT`, `MATCH_NOT_AVAILABLE`, `QUERY_FAILED` và `PAGE_TOO_LARGE`. Trận chưa chốt và chi tiết ngoài quyền dùng cùng mã `MATCH_NOT_AVAILABLE`. Kết quả nguyên vẹn trong một frame JSON-line.

```json
{"type":"GET_LEADERBOARD","limit":20,"offset":0}
{"type":"LEADERBOARD_RESULT","status":"ok","payload":{"offset":0,"limit":20,"rows":[{"user_id":7,"username":"alice","total_points":40,"rank":1}],"count":1,"has_more":false}}
{"type":"GET_MATCH_DETAIL","match_id":101,"section":"MY_RESULT"}
```


### Ràng buộc route từ Prompt 16

Server đọc đúng một trường `type` cấp gốc. REGISTER hoặc LOGIN phải thành công trên cùng socket trước JOIN_LOBBY hay LOGOUT. `session_id` có thể lược bỏ trong hai yêu cầu này. Nếu có, giá trị phải khớp phiên đã gắn vào socket. Ví dụ dùng token trần ở mục cũ cần được hiểu theo ràng buộc này. Xem [hướng dẫn tích hợp](docs/GATEWAY_INTEGRATION_GUIDE.md).


## Prompt 17 — WebSocket Gateway

Gateway dùng path /ws. Mỗi WS text message mang một JSON object, không có LF literal, tối đa 65.535 byte. Cùng JSON được gửi TCP với một LF ở cuối. Gateway giữ thứ tự phản hồi/event trên route, và thông báo lỗi giao vận qua WebSocket close code và reason. Lỗi nghiệp vụ C Server vẫn nằm trong JSON. GET /health kiểm tra tiến trình và không cấp thêm route TCP. Xem [cấu hình Gateway](gateway/README.md).
