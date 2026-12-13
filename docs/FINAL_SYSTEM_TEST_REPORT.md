# Ma trận kiểm thử hệ thống Arena100

Kết quả 24A–24F được giữ tại các hàng bên dưới. [Ma trận tái nghiệm thu Prompt 24G](P24G_FINAL_REPORT.md) dùng tiêu chí soak Windows–Ubuntu tối thiểu 600 giây.

Bản nghiệm thu Windows–Ubuntu ngày 12/12/2026 trên `develop/arena100-v1.3`. PASS dựa trên bằng chứng chạy thực tế. BLOCKED dành cho khả năng vướng quyết định hoặc tài nguyên. NOT TESTED ghi ca chưa thực hiện. INCOMPLETE dành cho bài đang theo dõi.

| Mã | Phạm vi | Trạng thái | Bằng chứng |
| --- | --- | --- | --- |
| DEP01 | Xác nhận đúng phiên bản source triển khai | PASS | Manifest QA 114 file và SHA-256 release Ubuntu. |
| DEP02 | Đồng bộ Windows–Ubuntu | PASS | SCP từ working tree Windows, kiểm file sau khi giải nén. |
| DEP03 | Build Backend chính thức | PASS | Clean build C Server/CLI và bảy nhóm unit C. |
| DEP04 | Khởi tạo hoặc bảo toàn SQLite | PASS | SQLite tạo mới, schema 2 và hai PRAGMA hợp lệ. |
| DEP05 | Validate và import 1.000 câu hỏi | PASS | SHA nguồn khớp Prompt 18B. Dry-run 1.000, import 1.000, lần hai 0. |
| DEP06 | Cấu hình Gateway | PASS | Gateway 3001 loopback và origin tương ứng 5173. |
| DEP07 | Cấu hình Frontend | PASS | Bundle Vite dùng ws://127.0.0.1:3001/ws, HTTP 5173. |
| DEP08 | Khởi động đủ ba tầng | PASS | system.ps1 start và health chạy đủ ba lớp. |
| DEP09 | Kết nối TCP thật | PASS | Windows đọc JSON-LF từ TCP Host-Only Ubuntu. |
| DEP10 | WebSocket gửi nhận nghiệp vụ thật | PASS | JOIN_LOBBY_RESULT/UNAUTHORIZED qua WS khi chưa xác thực. |
| DEP11 | Tách runtime và QA | PASS | Runtime và private riêng, fixture dùng snapshot P24. |
| DEP12 | Không ghi đè database khi triển khai lại | PASS | Cập nhật release có backup, giữ schema và 1.000 câu đã import. |
| SYS01 | Authentication đầu cuối | PASS | Hồi quy Prompt 20 qua C thật và Auth E2E C. |
| SYS02 | Session và route guard | PASS | Prompt 20 logout, route guard, session cũ và đổi tài khoản. |
| SYS03 | Trang chủ và BXH | PASS | Hồi quy Prompt 20 Home, BXH thật, đồng hạng và phân trang. |
| SYS04 | Lobby và roster 100 người | PASS | Soak xác nhận DOM đủ 100 vị trí và 100 kết nối dạng hỗn hợp. |
| SYS05 | Ready, START và Countdown | PASS | Prompt 21 Ready/Hủy Ready, host, START và 10 giây countdown. |
| SYS06 | Chat đúng quyền | PASS | Prompt 21 chat và giới hạn, TCP Prompt 14 quyền chat theo pha. |
| SYS07 | Chọn MAIN | PASS | Selection CLI, C retry và burst, Chromium Prompt 21 handoff. |
| SYS08 | MAIN/SUB và deadline | PASS | Chromium Prompt 22 A/D/G nhận cả hai vai và kiểm thời hạn. |
| SYS09 | Skip | PASS | Chromium Prompt 22 B/C dùng quyền, nhận SKIP_RESULT và công bố điểm. |
| SYS10 | Tính điểm | PASS | Chromium Prompt 22 B/C đối chiếu điểm lượt; C lifecycle kiểm dịch chuyển điểm. |
| SYS11 | Elimination | PASS | Prompt 22 A/D/G và B/C, Browser về Home và ngừng nhận câu. |
| SYS12 | MAIN kế nhiệm | PASS | Prompt 22 B/C, hai Chromium nhận MAIN kế nhiệm sau 5,169/5,164 giây tới lượt mới. |
| SYS13 | Chu kỳ 20 lượt và nhiều chu kỳ | PASS | Chromium Prompt 22 E1 và E2 chốt lượt 20 và lượt 21 sau chuyển MAIN. |
| SYS14 | Kết thúc trận | PASS | Prompt 22 A/D/G, C commit kết quả và Home nhận không người thắng. |
| SYS15 | Hết ngân hàng câu hỏi | PASS | Chromium Prompt 22 F và Prompt 23 đồng hạng, C lifecycle exhaust/empty. |
| SYS16 | Reconnect | PASS | Chromium Prompt 23 7 ca hồi quy nhẹ, C Prompt 14 và thành công lặp trong soak. |
| SYS17 | Phục hồi snapshot và pending action | PASS | Prompt 23 đối chiếu snapshot khi mất ACK, pending action, vai, quyền, thời gian còn và C từ chối quá hạn. |
| SYS18 | Lịch sử và chi tiết trận | PASS | Prompt 23 phân trang, bốn phần chi tiết và chống truy cập trái quyền. |
| SYS19 | Restart và bảo toàn dữ liệu | PASS | Chromium P23 khởi động lại C và đọc kết quả; C migration P14 giữ dữ liệu, restart lặp và rollback. |
| SYS20 | Hai trận liên tiếp | PASS | Prompt 22 A/D/G chơi hai trận, soak kiểm nhiều trận trên cùng tiến trình. |
| LOAD01 | Tải 2 người | PASS | Trận official 2 người, exit 0, đủ 2 kết quả SQLite. |
| LOAD02 | Tải 10 người | PASS | Trận official 10 người, exit 0, đủ 10 kết quả SQLite. |
| LOAD03 | Tải 25 người | PASS | Trận official 25 người, exit 0, đủ 25 kết quả SQLite. |
| LOAD04 | Tải 50 người | PASS | Trận official 50 người, exit 0, đủ 50 kết quả SQLite. |
| LOAD05 | Tải 75 người | PASS | Trận official 75 người, exit 0, đủ 75 kết quả SQLite. |
| LOAD06 | Tải 100 người | PASS | Trận official 100 người, exit 0, đủ 100 kết quả SQLite. |
| LOAD07 | Kết nối thứ 101 | PASS | Ca Gateway capacity thấy TCP thứ 101 bị từ chối. Một lỗi được phân loại dự kiến. |
| LOAD08 | 100 người dùng ngân hàng chính thức | PASS | Trận official 100 người kết thúc hai lượt. Ca riêng transfer/reconnect với cùng ngân hàng cũng exit 0. |
| LOAD09 | Browser thật kết hợp bot | PASS | Ba ca hai Chromium và 98 bot exit 0. Có lobby, skip, chuyển MAIN và reconnect sau khi nhả slot. |
| LOAD10 | 100 browser thật | BLOCKED | Qua nấc 10 và 25. Nấc 50 dừng ở 35 context đã đăng nhập khi RAM còn 890 MiB. Nấc 75 và 100 chưa mở. |
| STAB01 | Soak Web tối thiểu 1.800 giây (30 phút) | PASS | PASS nghiệm thu 30 phút. Cận dưới 1.887,76 giây, 39 trận SQLite, 3.900 kết quả, 13 reconnect. Gateway QA Ubuntu. Dừng an toàn tại 0 ACTIVE. |
| STAB02 | CPU và RAM | PASS | Mẫu CPU/RSS thực đo mỗi phút trên Windows và Ubuntu. |
| STAB03 | Thread, FD và socket | PASS | Tiến trình C giữ 103 thread, 107 FD và 100 TCP tại các mốc có tải. |
| STAB04 | Hàng đợi và backpressure | PASS | Unit Gateway kiểm backpressure và route đối chứng. C ghi FIFO peak với client đọc chậm. C FIFO sát trần chưa chạy. |
| STAB05 | Client đọc chậm | PASS | 100 client, 3 tạm dừng đọc, 12 roster update đầy đủ. Runner exit 0. |
| STAB06 | Lỗi giao vận | FAIL | Các ca lỗi chủ đích đạt. Soak Windows Gateway qua tunnel có 1 UPSTREAM_CLOSED. Hai ca Host-Only ghi 4 và 15 lỗi JOIN ngoài dự kiến. |
| STAB07 | Reconnect và silent-slot O05 | PASS | PASS quan sát O05 và nối lại sau khi nhả slot. Khả năng phục hồi route im lặng vẫn BLOCKED. |
| STAB08 | Cleanup tài nguyên | PASS | Đóng toàn bộ route, 0 byte chờ, C về 3 thread và 7 FD. Dọn các listener QA và ba tunnel, giữ log và SQLite. |
| STAB09 | SQLite integrity và foreign key | PASS | 35 SQLite QA kiểm integrity và khóa ngoại thành công. Soak có 39 trận, 3.900 kết quả và 65 lượt. DB vận hành và restore đạt. |
| STAB10 | Sanitizer và kiểm tra leak | BLOCKED | ASan/UBSan qua auth/skip. TSan unexpected memory mapping. Valgrind còn 5.192 byte possibly lost ở SIGTERM. |
| OPS01 | Deploy script | PASS | Deploy thực trên Ubuntu tạo release có checksum và log build. |
| OPS02 | Start Backend | PASS | Backend start và kiểm TCP 8080. |
| OPS03 | Start Gateway và Frontend | PASS | Gateway và Vite preview chạy từ bundle Windows. |
| OPS04 | Start-all | PASS | system.ps1 start chạy đủ ba lớp và được gọi lặp lại trên QA. |
| OPS05 | Stop-all | PASS | system.ps1 stop đã dừng QA và chặn khi còn TCP. |
| OPS06 | Health-check | PASS | Probe TCP/WS có phản hồi nghiệp vụ, kiểm HTTP riêng. |
| OPS07 | Backup database | PASS | SQLite online backup, checksum và kiểm PRAGMA trong QA. |
| OPS08 | Restore trên DB QA | PASS | Restore có 3 trận, 300 kết quả. Checksum khớp, từ chối ghi đè và checksum sai. |
| OPS09 | Chạy script lặp lại an toàn | PASS | Deploy/start/stop chạy lặp lại trên QA, PID còn đúng và file đích được giữ. |
| OPS10 | Hướng dẫn tái triển khai | PASS | Dùng runbook để build, deploy lại release và giữ nguyên DB. |
| SEC01 | Không làm lộ token/password trong log và storage | PASS | Playwright kiểm storage. Rà soát log QA và runtime đã xuất chưa thấy token hoặc mật khẩu thực theo mẫu kiểm tra. |
| SEC02 | Phân quyền truy cập lịch sử | PASS | Chromium P23 so sánh người tham gia, tài khoản khác, trận không có và trận ACTIVE. |
| SEC03 | Không chứa ngân hàng câu hỏi trong frontend bundle | PASS | Đối chiếu 1.000 chính văn vào bundle production, không gặp dấu hiệu ngân hàng. |
| SEC04 | Không gửi đáp án trước công bố | PASS | Official load và transfer kiểm tra payload câu cùng snapshot còn hạn thiếu trường đáp án trước công bố. |
| SEC05 | Cách ly preview khỏi production | PASS | Bundle không chứa hai route dev, Playwright kiểm isolation. |
| SEC06 | Không đưa dữ liệu nhạy cảm lên Git | PASS | Kiểm git ls-files và ignore các dữ liệu riêng. |
| SEC07 | Ghi nhận TLS/WSS tạm hoãn và giới hạn triển khai | PASS | C bind Host-Only, Gateway và Web bind loopback. 18C/18D tạm hoãn. |

[Báo cáo tổng hợp](P24_FINAL_ACCEPTANCE_REPORT.md) · [Hiệu năng](SYSTEM_PERFORMANCE_REPORT.md) · [Truy vết yêu cầu](FINAL_REQUIREMENTS_TRACEABILITY.md)

## Tái nghiệm thu Prompt 24G

| Mã | Tiêu chí | Trạng thái | Kết quả |
| --- | --- | --- | --- |
| PERF01 | Ready ACK p95 ≤ 500 ms | FAIL | Ba burst Windows đạt 193,66–442,08 ms. Runner hồi quy WebSocket 100 người đo 806,02 ms. |
| PERF02 | History p95 ≤ 200 ms | FAIL | Tại 10.000 kết quả, TCP 307,17–389,14 ms và WS 381,35–426,81 ms sau sửa. |
| PERF03 | ACK đáp án p95 ≤ 200 ms | FAIL | 444,62 ms ở 1.287 mẫu soak Host-Only và 889,33 ms ở ba trận xác nhận. |
| PERF04 | BXH p95 ≤ 500 ms | PASS | Ba lượt 10.000 kết quả qua WS đạt 282,16–320,00 ms. Mẫu mở rộng 100.000 qua WS đạt 569,05 ms. |
| PERF05 | Roster hội tụ ≤ 1.000 ms | FAIL | Ba burst Windows hội tụ 294,36–522,18 ms. Runner hồi quy WebSocket 100 người đo 1.809,71 ms. |
| NET01 | JOIN burst Gateway Windows–Ubuntu | PASS | Ba lượt đủ 100 và ba lượt JOIN nhóm 12. 0 lỗi giao vận. |
| NET02 | Nhiều trận Gateway Windows–Ubuntu | PASS | Ba trận liên tiếp, 300 kết quả, 0 lỗi giao vận. |
| STAB07B | Tự phục hồi silent-slot O05 | BLOCKED | Chờ duyệt O05. |
| STAB04B | FIFO C sát trần | PASS | Một route dừng đọc với 211 frame và 2.090.588 byte. Tràn có chủ đích chỉ đóng route đó. Client đối chứng vẫn đọc được và C dọn về 3 thread, 7 FD, 0 TCP. |
| STAB11 | Soak Windows–Ubuntu tối thiểu 600 giây | PASS | 652,34 giây, 13 trận, 21 lượt, 1.300 kết quả, 5 reconnect, 0 lỗi giao vận và 0 ACTIVE khi dừng. |
| STAB12 | Mất mạng tầng L3 | BLOCKED | Thiết lập namespace QA không đặc quyền bị VM từ chối. |

[Toàn bộ ma trận G01–G20](P24G_FINAL_REPORT.md) · [Số đo](P24G_PERFORMANCE_REPORT.md) · [Soak 10 phút](P24G_SOAK_REPORT.md)

## Smoke và tái lập Prompt 25

Source ZIP giải nén mới clean build được trên Ubuntu và Windows. Chromium hoàn thành một trận hai người trên DB QA, ghi hai kết quả và đọc lại lịch sử cùng BXH sau restart. Health TCP/WS/HTTP cũng đã đạt trên release đang vận hành. Chuyển release chính thức còn BLOCKED vì Gateway còn một kết nối từ trình duyệt. [RELEASE01–RELEASE15](P25_FINAL_SUBMISSION_REPORT.md#smoke-và-sqlite)
