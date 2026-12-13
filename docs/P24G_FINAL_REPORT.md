# Prompt 24G — Tái nghiệm thu Arena100 V1.3

**Đã hoàn tất kiểm thử 24G, còn bốn ngưỡng hiệu năng chưa đạt.** Ba lượt JOIN burst 100, ba lượt JOIN nhóm 12, ba trận xác nhận và soak 652,34 giây đã đạt trên Gateway Windows – C Ubuntu Host-Only. History và ACK đáp án Host-Only còn vượt 200 ms. Ready và roster đạt ngưỡng ở runner đo riêng, còn vượt ngưỡng ở ca gameplay WebSocket 100 người của Prompt 17B.

- [Điều tra giao vận](P24G_TRANSPORT_DIAGNOSIS.md)
- [Đo hiệu năng](P24G_PERFORMANCE_REPORT.md)
- [Hồi quy](P24G_REGRESSION_REPORT.md)
- [Soak 600 giây](P24G_SOAK_REPORT.md)

## Phạm vi 24G

| Mã | Nội dung | Trạng thái | Bằng chứng |
| --- | --- | --- | --- |
| G01 | 2 người | PASS | Gateway load 2 và JOIN/Ready Host-Only exit 0. |
| G02 | 10 người | PASS | Gateway load 10 và JOIN/Ready Host-Only exit 0. |
| G03 | 25 người | PASS | Gateway load 25 và JOIN/Ready Host-Only exit 0. |
| G04 | 50 người | PASS | Gateway load 50 và JOIN/Ready Host-Only exit 0. |
| G05 | 75 người | PASS | Gateway load 75 và JOIN/Ready Host-Only exit 0. |
| G06 | 100 người | PASS | Ba trận đủ 100, 300 kết quả cá nhân. |
| G07 | Kết nối 101 | PASS | Giữ đúng 100 TCP. Một `UPSTREAM_CLOSED_OR_FULL` có chủ đích trong ca capacity. |
| G08 | JOIN burst 100 | PASS | Ba lượt Host-Only exit 0. |
| G09 | Ready burst 100 | PASS | Ba lượt Host-Only đủ 100 ACK và roster hội tụ. |
| G10 | Ba trận liên tiếp 100 người | PASS | 300 kết quả cá nhân, 5 lượt, exit 0. |
| G11 | Ngân hàng chính thức ở trần 100 | PASS | Runner đối chiếu ID, câu và phương án tại các pha chọn MAIN và trả lời, DB QA có đủ 1.000 câu. |
| G12 | Hai Chromium thật và 98 bot | PASS | Playwright Prompt 23 dùng hai tiến trình Chromium riêng, kết nối thứ 101 bị từ chối có chủ đích, MAIN vào lại sau khi slot cũ được trả. |
| G13 | Reconnect trong gameplay | PASS | MAIN đăng nhập và khôi phục trong trận đầu sau khi trả slot, bảo toàn phần deadline còn lại. |
| G14 | Chuyển MAIN và skip | PASS | Hai trận xác nhận kiểm skip và chọn MAIN kế nhiệm. |
| G15 | Client đọc chậm | PASS | 100 client, ba client tạm ngừng đọc, 12 update đầy đủ, exit 0. |
| G16 | History đồng thời 100 client | PASS | Kiểm đúng dữ liệu, phân trang và transaction tại các cỡ 1.000, 10.000 và 100.000. Độ trễ xem PERF02. |
| G17 | BXH đồng thời 100 client | PASS | Kiểm đồng hạng, tổng điểm và số liệu theo commit. Độ trễ xem PERF04. |
| G18 | Restart và bảo toàn dữ liệu | PASS | Ca Full exit 0, 100 tài khoản đăng nhập sau restart và xác nhận lịch sử cùng BXH. |
| G19 | Cleanup tài nguyên | PASS | Sáu runner JOIN, ba trận và soak về 0 route/socket/byte chờ. C sau soak về 3 thread và 7 FD. |
| G20 | SQLite integrity và khóa ngoại | PASS | Hai DB trả `ok`, khóa ngoại rỗng, đủ 300 và 1.300 kết quả, 0 ACTIVE. |
| PERF01 | Ready ACK p95 ≤ 500 ms | FAIL | Ba burst Windows p95 193,66–442,08 ms. Ca hồi quy gameplay qua WebSocket ở 100 người có p95 806,02 ms. |
| PERF02 | History p95 ≤ 200 ms | FAIL | Ở 10.000 kết quả, TCP 307,17–389,14 ms, WS 381,35–426,81 ms sau sửa. |
| PERF03 | ACK đáp án p95 ≤ 200 ms | FAIL | Ba trận Host-Only có 297 mẫu, p95 889,33 ms. Soak có 1.287 mẫu, p95 444,62 ms. |
| PERF04 | BXH p95 ≤ 500 ms | PASS | Tại 10.000 kết quả, TCP 206,14–330,76 ms, WS 282,16–320,00 ms. Ca mở rộng 100.000 qua WS vượt ngưỡng, p95 569,05 ms. |
| PERF05 | Roster hội tụ ≤ 1.000 ms | FAIL | Ba burst Windows hội tụ 294,36–522,18 ms. Ca hồi quy gameplay qua WebSocket ở 100 người hội tụ 1.809,71 ms. |
| NET01 | Gateway Windows–Ubuntu JOIN burst | PASS | Ba lượt, 0 lỗi giao vận, exit 0 cả ba. Có ba lượt JOIN nhóm 12 riêng. |
| NET02 | Gateway Windows–Ubuntu nhiều trận | PASS | Ba trận chính thức liên tiếp, 0 lỗi giao vận. |
| STAB07B | Tự phục hồi silent-slot O05 | BLOCKED | Chính sách O05 vẫn chờ duyệt. |
| STAB04B | FIFO C sát trần | PASS | Đạt 2.090.588 byte trên một route. Tràn dự kiến đúng một lần, route đối chứng vẫn hoạt động và cleanup đạt. |
| STAB11 | Soak Windows–Ubuntu 600 giây | PASS | 652,34 giây, 13 trận, 21 lượt, 1.300 kết quả, 5 reconnect, 0 lỗi giao vận. |
| STAB12 | Mất mạng tầng L3 | BLOCKED | Ubuntu từ chối dựng network namespace không đặc quyền. |

## Checkpoint

| Checkpoint | Kết quả |
| --- | --- |
| 24G-A | Đã tái hiện dưới Host-Only và đối chiếu errno 110, cổng peer, close code và mức FIFO. |
| 24G-B | Đã xác nhận 3 burst, 3 JOIN nhóm 12, 3 trận đủ 100 kết quả mỗi trận và 0 lỗi giao vận ngoài dự kiến. |
| 24G-C | Đã đo đủ các lượt Ready. Runner gameplay qua WebSocket vẫn vượt mốc Ready và hội tụ roster. |
| 24G-D | Đã đo đủ cỡ 1.000, 10.000 và 100.000, giữ dữ liệu và quyền. History vẫn vượt mốc 200 ms ở 10.000. |
| 24G-E | 7 nhóm unit C, 21 ca C, 8 unit Gateway, 16 unit frontend, 12 integration Gateway và 47 Playwright đã đạt. ASan/UBSan đạt ở phạm vi đã chạy, TSan và kiểm leak shutdown đầy đủ còn BLOCKED. |
| 24G-F | PASS soak 10 phút với Gateway Windows–Ubuntu Host-Only. |
| 24G-G | Đã hoàn tất báo cáo, ma trận và cleanup. Kiểm toàn vẹn và khóa ngoại cho 32 DB QA. |

## Mã nguồn và dữ liệu triển khai

- `vb/src/server/main.c` gửi TCP nonblocking luân phiên ở Ubuntu, giữ phần frame chưa gửi, giới hạn FIFO, vòng đời socket và telemetry tùy chọn. Hai snapshot JOIN chưa gửi liền nhau có thể gộp trong cùng FIFO.
- `vb/src/common/net_framing.c` ghi errno ETIMEDOUT khi net send hết hạn, giúp phân biệt timeout với lỗi socket khác. Thay đổi đường gửi giữ JSON UTF-8 phân khung LF.
- `vb/src/server/db.c` dùng JSON theo hàng riêng cho History, giữ truy vấn có tham số, điều kiện quyền, thứ tự và schema.
- Fixture bổ sung đo từng chặng Ready, kiểm FIFO C sát trần, tăng cỡ fixture History/BXH và kiểm soak với ngân hàng chính thức. Ca reconnect 100 người dùng hai Chromium riêng và 98 bot.

Đã đối chiếu 45 file mã sản xuất trong snapshot chạy thử với working tree. SHA-256 của archive candidate là `ddd3a87bc957f909e3e55bfb5c7644e6c1fe4cfd667a74df50dddc89c6b2509e`.

## Kết luận kỹ thuật

Ma trận 31 mã có **25 PASS, 4 FAIL, 2 BLOCKED, 0 NOT TESTED**. Các ngưỡng còn FAIL là Ready, hội tụ roster, History và ACK đáp án. O05 và thử L3 còn BLOCKED. Điểm kỹ thuật tự đánh giá giữ **7,3/8** theo [barem](FINAL_RUBRIC_EVALUATION.md). Điểm bảo vệ do giảng viên chấm.

Chưa đủ điều kiện chuyển Prompt 25 theo tiêu chí độ trễ. [Giới hạn 24G](KNOWN_LIMITATIONS.md)

## Cleanup và bàn giao

Đã dừng 32 listener Ubuntu trong snapshot 24G, lưu toàn bộ log và SQLite. Kiểm tra 32 DB trả `integrity_check=ok` và `foreign_key_check` rỗng. Cổng Windows đã dùng cho QA về 0 listener. Ubuntu vẫn có C Server vận hành trên `192.168.56.102:8080`, PID 1109 của bản đang chạy trước 24G. [Môi trường vận hành](P24_FINAL_ACCEPTANCE_REPORT.md)

Nhánh `develop/arena100-v1.3`. Git có 32 file tracked sửa, 3 file tracked xóa từ trước 24G và 182 đường dẫn untracked khi liệt kê đầy đủ. `git diff --stat` ghi 35 file, +1.801/−305 dòng và gồm thay đổi có sẵn trong working tree. `git diff --check` trả 0, staging trống. Log kiểm tra nằm trong `build/p24g/git-final.log`, `cleanup-ubuntu.json` và `cleanup-windows.json`.
