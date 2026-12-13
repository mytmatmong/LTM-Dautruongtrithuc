# Prompt 24G — Hồi quy

Thực hiện trên snapshot QA Windows và Ubuntu với bộ test hiện có. Bài browser thật kết nối C Server và Gateway QA. Các test giao diện preview hoặc mô phỏng transport được ghi theo phạm vi của từng fixture.

| Hạng mục đã chạy | Kết quả | Bằng chứng |
| --- | --- | --- |
| Ubuntu C clean build và 7 nhóm unit | PASS, exit 0 | `build/p24g/ubuntu-logs/candidate-build.log`. Bảy nhóm common, send, recv, DB, auth, lobby và network error. |
| Windows Gateway npm ci, build và unit | PASS, 8 unit, exit 0 mỗi lệnh | `build/p24g/ui.status` và `gateway-{ci,build,unit}.log` |
| Windows Frontend npm ci, lint, typecheck, unit và build | PASS, 16 unit, exit 0 mỗi lệnh | `build/p24g/ui.status` và `frontend-*.log` |
| Ba trận Host-Only, ngân hàng chính thức | PASS, exit 0 | `official-three.log`, `official-three-sqlite.json` |
| JOIN burst và JOIN theo nhóm 12 | PASS, sáu lượt exit 0 | `build/p24g/host.status` và log từng lượt |
| Đo lặp Ready và History/BXH | PASS về đúng dữ liệu và exit 0 | 48 lượt đo trong `qa-performance.log`. Ngưỡng độ trễ đánh giá riêng trong [PERF01–05](P24G_PERFORMANCE_REPORT.md). |
| Soak Host-Only 600 giây | PASS, runner và SQLite exit 0 | 652,34 giây, 0 transport error. [Báo cáo soak](P24G_SOAK_REPORT.md) |
| L3 bằng namespace riêng | BLOCKED | `unshare -Urn` báo `Operation not permitted` khi thiết lập UID map. Giữ nguyên mạng VM. |

## Gateway 12 ca

| Ca | Exit |
| --- | ---: |
| Load 2 / 10 / 25 / 50 / 75 / 100 | 0 / 0 / 0 / 0 / 0 / 0 |
| Full | 0 |
| Capacity | 0 |
| Database | 0 |
| Reconnect 100 | 0 |
| RTT | 0 |
| TCP trực tiếp 100 | 0 |

Tất cả 12 sự kiện shutdown được đối chiếu. Mỗi lần về 0 WS, TCP, route, byte chờ và overload. Bộ đếm giữ 1 `UPSTREAM_CLOSED_OR_FULL` dự kiến khi thử TCP thứ 101 và 5 `CLIENT_ABNORMAL_CLOSE` có chủ đích trong test reconnect. Các lỗi ngoài dự kiến là 0. [Ma trận kiểm thử](P24G_FINAL_REPORT.md)

## Client đọc chậm

Ca 100 client có ba reader tạm dừng, vẫn nhận đủ 12 cập nhật. Ca ép FIFO riêng đóng đúng route dừng đọc ở 211 frame/2.090.588 byte, ngay sát trần 2 MiB. Route đối chứng đọc tiếp được History. C dọn về 3 thread, 7 FD và 0 TCP. Cả hai ca exit 0. Log trong `build/p24g/gateway-evidence/`.

Ca quan sát O05 exit 0. Trần 100 socket giữ 15.372,26 ms khi route cũ im lặng. Sau khi fixture trả slot, route mới vào trong 56,08 ms và MAIN còn 14.546 ms. Khả năng tự nhả slot vẫn BLOCKED. Log `build/p24g/ubuntu-logs/silent-slot-observation.log`.

## Backend C

| Nhóm | Kết quả |
| --- | --- |
| Auth, lobby và Ready, chọn MAIN, chọn MAIN CLI, burst chọn MAIN và thử lại | Cả 6 exit 0. |
| Reconnect/chat, lịch sử chi tiết và BXH sau restart | Cả 2 exit 0. |
| Skip, MAIN còn một mình, sai hết, chuyển MAIN | Cả 4 exit 0. |
| Hết ngân hàng, ngân hàng rỗng, lỗi chốt DB, nhiều trận và xác minh ngân hàng chính thức | Cả 5 exit 0. |
| Chu kỳ 20 lượt và chơi tiếp đến lượt 21 | Cả 2 exit 0. |
| Migration P14, tương thích dữ liệu và rollback | Exit 0 khi chạy riêng với đúng binary `run.YjVk64hN/bin/server`. Lượt gom nhóm ban đầu ghi `missing-legacy` vì tìm sai thư mục con. |
| TCP framing và broadcast ở 100 client | Exit 0. Log `build/p24g/qa-c.log`. |

Bằng chứng tại `build/p24g/ubuntu-logs/qa-c-light/`, `qa-cycles/` và `build/p24g/migration-retest.log`. Giữ nguyên kiểm tra phân quyền mới và cũ trong các runner, bao gồm tài khoản khác khi đọc chi tiết.

## Playwright Windows

| Nhóm | PASS | Exit |
| --- | ---: | ---: |
| 18–19, trình duyệt thật và preview | 16 | 0 |
| 20, Auth, Home và BXH | 7 | 0 |
| 21, Lobby, Chat, Ready, countdown và tải hỗn hợp | 7 | 0 |
| 22, gameplay, deadline, 20/21 lượt và SQLite | 9 | 0 |
| 23, reconnect, kết quả, lịch sử và hai Chromium + 98 bot | 8 | 0 |
| **Tổng** | **47** | |

Ca 100 người của Prompt 23 dùng hai tiến trình Chromium riêng. Test xác nhận route thứ 101 bị từ chối theo trần C, nhả socket cũ theo kịch bản, xác nhận snapshot và tiếp tục tới kết quả. Các ca trình duyệt thực dùng C QA Ubuntu và Gateway Windows. Các test preview và unit transport trong 47 ca giữ đúng fixture tương ứng. Lint và typecheck với fixture cuối đều exit 0.

Log nằm ở `build/p24g/browser-18-19.log`, `browser-20.log` đến `browser-23.log` và `browser.status`. Audit bundle dò cả 1.000 chính văn và tên trường đáp án, ghi 0 kết quả trùng trong production JS. [Ma trận](P24G_FINAL_REPORT.md)

## Sanitizer và kiểm leak

| Công cụ | Exit | Kết quả |
| --- | --- | --- |
| ASan | Build 0, auth 0, skip 0, History 0 | PASS trong ba ca đã chạy. Fixture dừng C bằng tín hiệu và tắt LeakSanitizer. |
| UBSan | Build 0, auth 0, skip 0, History 0 | PASS trong ba ca đã chạy với `halt_on_error=1`. |
| TSan | Build 0, fixture auth 1 | BLOCKED vì runtime dừng trước auth với `unexpected memory mapping`, mã tiến trình 66. |
| Valgrind | Auth fixture 0 | Kiểm leak sau shutdown đầy đủ còn BLOCKED. Valgrind ghi lúc SIGTERM có 0 definitely/indirectly lost, 5.192 byte possibly lost, 178.531 byte still reachable và 4 context báo lỗi. |

Log từng lượt lưu tại `build/p24g/ubuntu-logs/qa-sanitizers/`. Cleanup QA dừng 32 listener, giữ 32 DB có integrity đạt và khóa ngoại rỗng. [Báo cáo 24G](P24G_FINAL_REPORT.md)
