# Prompt 16E — Khắc phục và nghiệm thu lại

Nhánh `develop/arena100-v1.2`. Ubuntu qua SSH key. Thư mục bản build cuối `/home/van/LTM-Arena100-p16e/final.hFqflNht`. Barem tự đánh giá 7,0/8, tăng từ 6,5/8 nhờ bằng chứng giao thức và độ bền. O01, O02, O03, O05 và quy đổi điểm legacy vẫn chờ duyệt. [Đối chiếu barem](BACKEND_RUBRIC_EVALUATION.md).

## 16E-A — Soak Prompt 16

**PASS cho snapshot Prompt 16.** Đã xác minh lệnh của PID 54677, 56185 và 56196 lúc đang chạy. Runner và server dùng DB `/home/van/LTM-Arena100-p16/C.after.nP7XTtKI/soak.db`. Log chốt `done` sau **3.630,42 giây**, `soak=0`, 83 trận hoàn tất, 8.300 kết quả cá nhân, 28 reconnect và không có traceback. SQLite `integrity_check=ok`, `foreign_key_check` rỗng. Ca `cycle`, `skip`, `transfer` và `actual100` cũ đều trả 0.

| Tài nguyên | Idle đầu | Peak mẫu trong trận | Sau đóng client |
| --- | ---: | ---: | ---: |
| RSS (KiB) | 4.092 | 28.024 | 13.740 |
| CPU tích lũy (ticks, 100 Hz) | 1 | 9.827 | 9.856 |
| Thread | 3 | 103 | 3 |
| FD | 7 | 107 | 7 |
| TCP | 0 | 100 | 0 |

Snapshot này chạy trước các thay đổi Ready, FIFO và SQLite của 16E. Bản cuối cần bài soak riêng.

## 16E-B — Ready

Đường cũ tạo roster đầy đủ cho mỗi lần Ready thay đổi, serialize một lần rồi sao chép vào FIFO của mọi route. Với 100 lần đổi Ready ở roster 100 người, có thể tạo 10.000 frame broadcast, mỗi frame chứa cả 100 mục. FIFO đứng trước ACK ở các route chưa xử lý Ready, nên p95 cũ còn chứa chi phí nhận và parse snapshot. Giá trị 4.414,54 ms là kết quả trước 16E.

Bản 16E xếp ACK từng yêu cầu ngay sau cập nhật dưới mutex trận. Timer phát snapshot Ready mới nhất mỗi nhịp 100 ms nếu có thay đổi. Các sự kiện roster/pha khác vẫn phát trực tiếp; `GET_LOBBY` đọc trạng thái hiện hành. Server tiếp tục dùng điều kiện tất cả Ready để bắt đầu. Không đổi JSON schema. Fixture vẫn kiểm tra đủ mọi ACK, roster hội tụ trên mọi client, số thứ tự duy nhất, chủ phòng và bắt đầu đúng một lần.

Smoke 100 client trả 0, Ready ACK p95 128,89 ms và ACK đáp án p95 168,53 ms; mọi client nhận roster Ready cuối, không ghi nhận JSON lỗi hoặc thiếu LF. Đọc đến roster cuối mất thêm 55,15 ms sau mốc ACK cuối. Hai phép đo cô lập dùng cùng harness và đếm frame/byte roster nhận được tới hội tụ, đồng hồ bắt đầu tại lúc barrier nhả client. FIFO ghi thời gian chờ và gửi lớn nhất. Chưa tách thời gian xác thực, từng mutex và serialize.

## 16E-C — BXH

Truy vấn cũ lặp lại gom điểm và xếp hạng cho từng request dưới DB mutex. Bản 16E giữ SQL xếp hạng V1.3 và materialize một bảng TEMP theo connection. Trang dùng khóa `(rank,user_id)` để giữ đồng hạng và thứ tự; không cần đổi schema. `total_changes()` đánh dấu ghi trên connection, còn `PRAGMA main.data_version` bắt commit từ connection khác. Snapshot đọc không lấy write lock trên DB chính. Việc rebuild và thay stamp cùng transaction. Thay đổi chưa commit và rollback không xuất hiện trên BXH.

`leaderboard-plan.log` cho thấy truy vấn cũ dùng index placement theo `match_id` nhưng tạo B-tree tạm cho GROUP BY và sắp xếp. Sau rebuild, đọc trang quét theo thứ tự của khóa bảng TEMP và tránh lặp phép gom/xếp hạng. Chưa tách riêng SQLite mutex, serialize và thời gian trên socket.

Hai lần smoke 100 client/10.000 placement trên ứng viên cuối trả 0 trong khi soak cũ vẫn chạy. BXH p95 **155,68 / 135,96 ms**, History p95 **210,36 / 92,05 ms**. Ca thứ hai xác minh cả việc cache vô hiệu hóa khi writer bên ngoài commit một thay đổi làm đổi vị trí số 1. Ca có writer giữ transaction cũng xác minh điểm chưa commit không xuất hiện. So sánh cô lập được lên lịch sau soak cũ, xem `before-{network,db}.log` và `after-{network,db}.log` trong thư mục bản build cuối.

## 16E-D–H — Transport, FIFO, sanitizer và quyết định

- **O05 BLOCKED.** Giữ trần socket 100. Bản cuối tái hiện hai route im lặng giữ slot trong 15.392,26 ms. MAIN chỉ nối lại sau khi fixture đóng route thứ ba, còn 14.529 ms. SUB hết hạn. Ca âm trả 0 vì tái hiện đúng giới hạn. Ca reconnect thông thường trả 0, 11 lần thành công, p95 mẫu 61,44 ms và max 99,04 ms. Đề xuất tách 100 người thi khỏi admission transport có quota và hạn xác thực. Xem các phương án A–C và ảnh hưởng ở [DECISIONS](DECISIONS.md).
- **FIFO.** `ARENA_QA_METRICS=1` ghi peak frame/byte từng route và toàn server, tổng chat drop, số route quá ngưỡng, thời gian chờ và gửi lớn nhất. Chat có ngưỡng 128 KiB và hàng đợi route có ngưỡng 2 MiB. Ca ba client tạm ngừng đọc trong lobby 100 người trả 0, route đối chứng nhận đủ 12 snapshot. Peak 4 frame/36.593 byte trên một route và 324 frame/2.943.712 byte toàn server trong ca này. Smoke 100 người gameplay đạt 19 frame/123.310 byte mỗi route, 946 frame/7.859.915 byte toàn server. Hai ca đều có 0 chat drop và 0 quá tải; nhánh sát trần FIFO **NOT TESTED**. Số liệu soak cập nhật theo log các route đã đóng.
- **Sanitizer.** Bản cuối dùng GCC 13.3 x86_64 và Valgrind 3.22. Auth, lịch sử nhiều trận và ca skip qua ASan và UBSan. TSan **BLOCKED**, dừng khi startup với unexpected memory mapping. Helgrind retry Auth trả 0 và 0 lỗi báo cáo (455 suppressions). Valgrind Auth thấy 0 byte definitely/indirectly lost, 5.192 byte possibly lost và 178.643 byte reachable khi kết thúc SIGTERM. Ca 12 lần JOIN–Ready–LEAVE và đọc BXH cũng trả 0 phía client; 0 byte definitely/indirectly lost, 9.024 byte possibly lost, 274.347 byte reachable. Chưa đủ để nghiệm thu leak sau shutdown có join mọi worker. Log tại `sanitizer-final.i3mbHB4f`, `exercise-address.FEtytCgj`, `exercise-undefined.q0fz2DiF` và `mem-lifecycle.log`.
- **Windows → Ubuntu PASS.** Bản cuối bind tạm vào IP host-only `192.168.56.102:47085`. Windows gửi hai JSON-line bằng hai lần ghi chia/gộp frame và nhận hai `JOIN_LOBBY_RESULT/UNAUTHORIZED` UTF-8, mỗi frame có LF. Connect 3,91 ms, cả phép đo 12,91 ms. Listener tự hết hạn. Mặc định vẫn bind loopback. Proxy ứng dụng loopback thêm 20–40 ms mỗi chiều, xác minh 20 phản hồi và RTT p95 80,24 ms trong `app-jitter.log`. Mất gói L3 **NOT TESTED**.

## Điểm kiểm tra bản cuối

`qa.log` xác nhận clean build trên thư mục snapshot mới và bảy nhóm unit C trả 0. `db-check.status` xác nhận `db_smoke=0`, `actual100=0` và `actual=0`. Trận thật 100 người có đúng 100 placement và truy vấn sau restart khớp. Auth, Lobby V1.3, CLI, ba nhánh Selection, migration, cache invalidation, network smoke, skip và reconnect trả 0 trong `final-regression.log`. Ca `cycle=0` chạy đủ 20 lượt với 100 người, 100 placement và 100 người nhận kết quả chung cuộc. Bài đo cô lập và soak 3.600 giây bản cuối do `qa.sh` PID 59204 quản lý. Xem kết quả soak ở dưới. Người dùng đã cho phép tích hợp Prompt 17 trong khi còn các mục nghiệm thu Backend mở.

## So sánh cô lập trên Ubuntu

Baseline và ứng viên dùng cùng VM, harness TCP, 100 người, cùng cách tính p95. Hai phép đo baseline trả 0 sau khi soak cũ kết thúc. Cửa sổ đo DB dùng 10.000 placement và 100 truy vấn đồng thời.

| Chỉ số | Baseline 16 | Bản 16E |
| --- | ---: | ---: |
| Ready ACK p95 | 4.118,69 ms | **114,61 ms** |
| Roster hội tụ từ lúc kích burst | 5.899,01 ms | **368,39 ms** |
| Roster nhận đến hội tụ | 10.000 frame / 97.365.000 byte | **300 frame / 2.910.700 byte** |
| ACK đáp án p95 | 15,96 ms | **50,66 ms** |
| History p95 | 219,10 ms | **168,44 ms** |
| BXH p95 | 1.149,31 ms | **128,40 ms** |

Cả bốn lượt benchmark trả 0 trong `qa.log`. ACK đáp án chậm hơn ở mẫu sau nhưng vẫn dưới 200 ms. Ready và BXH dưới 500 ms, History dưới 200 ms. Đợt sau gửi đủ 100 ACK Ready, mọi route hội tụ, 0 JSON lỗi, 0 thiếu LF. FIFO peak 42 frame/327.523 byte trên một route và 2.873 frame/23.534.097 byte toàn server, không thấy quá tải hay chat drop trong bài này. Xem `before-network.log`, `before-db.log`, `after-network.log` và `after-db.log`.

| Số người | Ready ACK p95 (ms) | Roster hội tụ (ms) |
| ---: | ---: | ---: |
| 2 | 8,06 | 62,80 |
| 10 | 2,14 | 60,95 |
| 25 | 28,05 | 72,74 |
| 50 | 48,58 | 113,14 |
| 75 | 88,98 | 289,45 |
| 100 | 114,61 | 368,39 |

Các nấc 2–75 đều trả 0 và chạy song song với soak cuối. Nấc 100 lấy từ benchmark cô lập.

Tại checkpoint ban đầu, soak bản cuối còn chạy với runner PID 66056, C Server PID 66058. Checkpoint 173,87 giây có 4 trận, 400 placement và 2 reconnect. SQLite kiểm tra giữa chừng thấy toàn vẹn và không có lỗi khóa ngoại. Server có RSS 23.796 KiB, CPU tích lũy 570 ticks, 103 thread, 107 FD và 100 TCP. Đọc `soak.server.log` ghi nhận peak 8 frame/58.472 byte theo route và 600 frame/4.395.060 byte toàn server. Một số dòng chẩn đoán xen stdout; khi tổng hợp cuối, đọc file server bằng `queue_stats` bản đã sửa. Log `soak.log`, `soak.server.log` và `qa.log` nằm ngay trong thư mục snapshot cuối. Chốt lại sau event `done`, tối thiểu 3.600 giây và `soak=0`.

## File và Git

- Sửa `vb/src/server/{main,db}.c`. Hai file có SHA-256 trùng giữa Windows và bản build Ubuntu.
- Sửa `vb/tests/{test_network_broadcast,test_history_leaderboard_v13,test_reconnect_chat_v13,soak_backend_v13}.py`, thêm `vb/tests/test_slow_roster_v13.py`. Cập nhật `PROTOCOL.md`, báo cáo 16, các tài liệu Security/Performance/Traceability/Rubric/Gateway, cùng `DECISIONS.md`, `PROGRESS.md` và `TEST_PLAN.md`.
- Git ở `develop/arena100-v1.2` với 30 mục tracked đã sửa và 20 mục untracked theo status gọn. `git diff --stat` cho file tracked là 30 file, +4.173/−2.075 dòng, gồm công việc từ các prompt trước. `git diff --check` trả 0; có cảnh báo chuyển LF sang CRLF ở ba file. Hai thư mục cache Python đã ignore. Rà soát mẫu secret trong tài liệu/source chỉ khớp mô tả audit trong báo cáo cũ. Log, database và bản build QA nằm ngoài Git.


### Kết quả soak bản cuối

**PASS bài soak 16E.** Đã xác minh PID 66056 trong lúc chạy và đọc event `done` sau **3.622,03 giây**, `soak=0`, 85 trận FINISHED, 8.500 kết quả cá nhân, 29 reconnect và 0 traceback. SQLite `integrity_check=ok`, `foreign_key_check` rỗng. Log nằm tại `/home/van/LTM-Arena100-p16e/final.hFqflNht/{soak.log,soak.server.log,qa.log}`.

Peak quan sát trong trận gồm RSS 28.284 KiB, 103 thread, 107 FD và 100 TCP. Khi ngắt client, server về 3 thread, 7 FD, 0 TCP, RSS 12.436 KiB từ idle đầu 4.100 KiB, CPU 7.034 ticks tích lũy. FIFO peak 18 frame/137.559 byte theo route, 1.337 frame/11.545.261 byte toàn server, 0 chat drop và 0 quá tải. Phạm vi FIFO bão hòa và các quyết định kỹ thuật vẫn theo [Technical Debt](TECHNICAL_DEBT.md).