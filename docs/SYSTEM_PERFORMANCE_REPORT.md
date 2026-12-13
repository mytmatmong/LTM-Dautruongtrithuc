# Hiệu năng và độ bền Arena100

Các số liệu bên dưới là bằng chứng của Prompt 24. Prompt 24G bổ sung nghiệm thu Windows–Ubuntu Host-Only đạt 652,34 giây theo tiêu chí 600 giây và bảng đo Ready, roster, History, BXH, ACK trước/sau. [Soak 24G](P24G_SOAK_REPORT.md) · [Hiệu năng 24G](P24G_PERFORMANCE_REPORT.md)

## Môi trường và cách đọc

Ubuntu VirtualBox 2 vCPU và 3.915 MiB RAM chạy C, SQLite và runner TCP/WS. Tải qua Gateway Ubuntu dùng loopback. Các ca Chromium dùng Windows chạy frontend và Playwright. Lượt soak chốt dùng Gateway trên Ubuntu QA và tunnel ở lớp WebSocket. Smoke vận hành dùng TCP Host-Only trực tiếp từ Gateway Windows. Các mốc mục tiêu giữ theo [báo cáo Backend](BACKEND_PERFORMANCE_REPORT.md). Dữ liệu đo gồm chi phí lập lịch và đọc ở client.

## WebSocket và 100 người

Tách 6 nấc tải 2, 10, 25, 50, 75 và 100, ca thứ 101, trận với ngân hàng chính thức, tải Chromium và ca hỗn hợp. [Ma trận](FINAL_SYSTEM_TEST_REPORT.md)

Ba ca hỗn hợp Windows–Ubuntu trả exit 0. Lobby đủ 100 vị trí và DOM Ready hội tụ sau 28 ms từ mốc fixture. Ca gameplay P22 kết thúc sau ba lượt, có skip và đổi MAIN. Từ lúc fixture gửi burst đến lúc 98 bot nhận đủ ACK mất 355 ms. DOM render điểm và loại quan sát sau event trong 42 ms. Gateway ghi 602 request, 8.647 event, 44.054.707 byte event và frame lớn nhất bot đọc 13.788 byte. Đỉnh queue Gateway 92 byte, 0 lỗi giao vận. Ca P23 đến TCP thứ 101 bị từ chối như dự kiến, sau đó socket cũ trả slot và MAIN nhận RECONNECT ACK sau 40,11 ms. Thời gian fixture quan sát slot trả qua SSH là 936,14 ms và gồm polling/lấy mẫu.

### Burst đồng thời tại 100 người

| Chỉ số | TCP trực tiếp, Ubuntu loopback | Qua Gateway, Ubuntu loopback |
| --- | --- | --- |
| JOIN ACK p50 / p95 / p99 / max, 100 mẫu (ms) | 28,30 / 87,01 / 122,55 / 135,09 | 288,61 / 441,21 / 455,15 / 465,22 |
| Ready ACK p50 / p95 / p99 / max, 100 mẫu (ms) | 76,04 / 226,26 / 307,09 / 326,88 | 834,05 / 1.113,00 / 1.138,69 / 1.281,50 |
| Roster Ready hội tụ | 605,72 ms, 400 frame | 1.620,87 ms, 700 frame |
| ACK đáp án p50 / p95 / p99 / max, 97 mẫu (ms) | 32,34 / 97,34 / 110,76 / 122,22 | 93,80 / 150,93 / 179,51 / 182,85 |
| Selection ACK p95 | 145,54 ms | 169,41 ms |
| Frame lớn nhất | 13.782 byte | 13.781 byte |
| C trong burst JOIN | 50,9% một lõi, 21.644 KiB, 103 thread, 107 FD, 100 TCP | 33,5% một lõi, 21.608 KiB, cùng thread/FD/TCP |
| C sau đóng toàn bộ client | 8.316 KiB, 3 thread, 7 FD, 0 TCP | 7.868 KiB, 3 thread, 7 FD, 0 TCP |

Burst qua Gateway có p95 Ready 1.113 ms, vượt mốc kỹ thuật 500 ms. Cả hai đường vẫn nhận đủ ACK, giữ đúng countdown và kết quả, 0 JSON lỗi và 0 thiếu LF. ACK đáp án đều dưới mốc p95 200 ms. Runner burst đo cả chi phí nhận và đọc roster đứng trước ACK. Phép đo ngân hàng chính thức dùng nhịp fixture khác và được ghi riêng.

Với 100 client và 10.000 kết quả cá nhân qua Gateway, BXH p50/p95/max là 223,98/272,04/334,86 ms và History là 288,26/391,60/446,07 ms. BXH đạt mốc 500 ms. History vượt mốc 200 ms trong wrapper WebSocket đồng thời, dù dữ liệu và truy vấn trả đúng. C có 28.120 KiB RSS, 103 thread, 107 FD và 100 TCP. SQLite dùng index lịch sử. Reconnect qua Gateway ở tải 100 có 12 mẫu, p50/p95/max là 5,38/34,66/45,30 ms. Test giữ 5 lần đóng bất thường có chủ đích theo close reason, 0 lỗi ngoài dự kiến.

Đo DB trực tiếp với cùng cỡ dữ liệu và 100 client cho BXH 146,50/249,75/290,74 ms và History 215,72/381,48/435,25 ms. History cũng vượt mốc p95 200 ms ở đường này.

### Trận dùng ngân hàng chính thức

| Người | Exit | Lượt đã chốt | Kết quả cá nhân SQLite | Lỗi giao vận ngoài dự kiến |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 0 | 2 | 2 | 0 |
| 10 | 0 | 2 | 10 | 0 |
| 25 | 0 | 2 | 25 | 0 |
| 50 | 0 | 2 | 50 | 0 |
| 75 | 0 | 2 | 75 | 0 |
| 100 | 0 | 2 | 100 | 0 |

Mỗi trận dùng ba ID câu khác nhau và so nội dung/phương án với nguồn checksum đã duyệt. Trận 100 người có 702 request, 10.247 event, 74.438 byte request và 57.041.539 byte event. Trận 100 người chuyển MAIN và reconnect có generation 2, 100 kết quả, 0 lỗi bất thường. Ca skip 100 nằm trong bài hỗn hợp gameplay. Kết nối thứ 101 ở ca capacity ghi đúng một `UPSTREAM_CLOSED_OR_FULL` dự kiến. Cả 12 ca Gateway đều exit 0.

| Phép đo thêm trên trận official 100 | Kết quả |
| --- | --- |
| JOIN ACK 100 mẫu, p50/p95/p99/max | 13,54/65,06/67,60/79,17 ms |
| Ready ACK 100 mẫu, p50/p95/p99/max | 23,84/38,05/41,63/56,82 ms |
| ACK đáp án 199 mẫu, p50/p95/p99/max | 2,99/5,22/6,81/15,03 ms |
| Lệch nhận câu chọn, lượt 1, lượt 2 | 4,64/32,96/25,44 ms |
| ACK cuối đến kết quả đầu, hai lượt | 120,16/82,50 ms |
| Kết quả lượt đầu đến cuối, hai lượt | 118,93/148,31 ms |
| C CPU và tài nguyên, từ START đến lượt 1 | 0,26% một lõi, 22.264 KiB, 103 thread, 107 FD và 100 TCP |
| Gateway CPU và tài nguyên, cùng cửa sổ | 0,66% một lõi, 81.924 KiB RSS, 7 thread Linux, 222 FD |

Trong phép đo thêm, Gateway xử lý 60.733.825 byte event. Các ACK và thời điểm nhận event gồm chi phí đọc fixture. Mẫu này có nhịp gửi khác bài burst.

### Chromium độc lập

| Nấc | Exit | Kết quả | Windows |
| --- | ---: | --- | --- |
| 10 | 0 | 10 tài khoản, 10 WS/TCP, 10 ACK và trận hoàn tất. | Bắt đầu còn 2.912 MiB. Gửi thao tác UI đến đủ ACK trong 361,86 ms. Đỉnh tổng working set Chromium qua sampler 2.224 MiB. |
| 25 | 0 | 25 tài khoản, 25 WS/TCP, 25 ACK và trận hoàn tất. | Bắt đầu còn 3.059 MiB. Đủ ACK trong 692,79 ms. Đỉnh tổng working set 4.994 MiB. Mẫu RAM trống thấp nhất trong trận khoảng 525 MiB. |
| 50 | 1 | **BLOCKED**, đã xác thực 35 context. Runner dừng trước JOIN khi chạm ngưỡng RAM. | Bắt đầu còn 3.523 MiB. Sau 35 context còn 890 MiB, dưới ngưỡng 1 GiB. Đỉnh tổng working set 5.416 MiB. |
| 75, 100 | — | **BLOCKED** theo giới hạn tài nguyên ở nấc 50. | Không mở các nấc cao hơn. |

Windows có 16.077 MiB RAM và 16 logical CPU. CPU Chromium tổng theo cửa sổ lấy mẫu khoảng 5 giây từng đạt 3,26 lõi ở nấc 10, 5,89 lõi ở nấc 25 và 4,15 lõi lúc tạo context cho nấc 50. Working set tổng có thể đếm trang dùng chung ở nhiều tiến trình. Cả ba nấc trả WS/TCP/route/queue về 0. Mức cao nhất đã hoàn thành trận là 25. Các số 35 context xác thực và 100 người hỗn hợp mô tả hai bài kiểm thử riêng.

## Soak Web

Runner giữ một Chromium thật và 99 bot WS trên một C Server và Gateway xuyên suốt ca. Mỗi trận đi qua JOIN, Ready, START, chọn MAIN, giao diện trả lời, chấm/loại và kết quả. Các trận xoay vòng ca nối lại MAIN, bỏ qua và chuyển MAIN. Browser mở BXH và lịch sử định kỳ. Mỗi mẫu ghi socket, CPU/RSS, FD, thread, queue và kết quả SQLite. Mã thoát và event kết thúc xác nhận thời lượng thực đo.

Lượt với Gateway trên Windows và TCP qua tunnel **FAIL**, exit 1. Checkpoint ở 2.600,68 giây tính từ lúc runner khởi động ghi 54 trận. Sau checkpoint, một route nhận WS 1011 `UPSTREAM_CLOSED` trong lúc vào phòng trận tiếp theo. Gateway giữ bộ đếm 1 và sau shutdown trả 0 route, socket và byte chờ. SQLite có 5.400 kết quả cá nhân, integrity đạt và khóa ngoại rỗng. C vẫn chạy, quay về 3 thread, 7 FD và 0 TCP.

Hai lượt Gateway Windows nối C qua Host-Only cũng **FAIL** ở pha JOIN, trước trận đầu. Lượt gửi đồng loạt có 4 `UPSTREAM_CLOSED`, lượt gửi theo nhóm 12 có 15. Mọi route được dọn. Điều này tái hiện lỗi ngoài đường tunnel và ngoài chế độ gửi JOIN đồng loạt. Gateway ghi 0 overload, còn log C không gắn nguyên nhân socket cụ thể vào từng lần đóng. Nguyên nhân cần điều tra tiếp.

Lượt đối chứng chuyển Gateway sang Ubuntu QA để đường C↔Gateway dùng TCP loopback. Chromium trên Windows và 99 bot gửi WS qua tunnel tới Gateway. JOIN và Ready theo nhóm 12, còn đáp án vẫn gửi đồng thời. Đây là bố trí kiểm thử riêng. Lỗi JOIN burst và độ bền với Gateway Windows tại trần 100 vẫn được ghi FAIL.

**PASS soak 30 phút theo tiêu chí đã cập nhật.** Runner khởi chạy 14:22:13 ngày 12/12/2026 và dùng cùng PID 26366 (C), 26469 (Gateway) suốt ca. Từ mẫu đầu xác nhận đủ 100 TCP đến thời điểm dừng ở 14:54:56 là **1.887,76 giây**, tương đương **31 phút 27,76 giây** theo cận dưới thực đo. SQLite chốt 39 trận và 3.900 kết quả cá nhân. Trình duyệt hoàn tất 38 vòng kịch bản và runner ghi nhận 13 lần reconnect. Trận cuối đã commit trước khi đóng Gateway. Kịch bản trình duyệt đang chờ công bố của trận cuối khi route đóng.

| Lớp | Số liệu khi chạy | Khi dừng |
| --- | --- | --- |
| C trên Ubuntu | 31 mẫu đủ tải. CPU trung bình 1,29% một lõi, RSS 31.600–35.076 KiB, 103 thread, 107 FD và 100 TCP. | RSS 17.500 KiB, 3 thread, 7 FD và 0 TCP. |
| Gateway trên Ubuntu | 38 mẫu trận. CPU trung bình 4,60% một lõi, RSS 74,24–83,20 MiB. Mẫu hệ điều hành lúc đầy tải xác nhận 7 thread và 222 FD. | 0 WS, 0 TCP, 0 route, 0 byte chờ, 0 overload và 0 Transport Errors. |
| Chromium Windows | 32 mẫu, 1 context và tối đa 4 tiến trình Chromium. Tổng working set đỉnh 352,94 MiB, CPU trung bình 13,51% một lõi. RAM khả dụng thấp nhất khoảng 2.143 MiB. | Context đã đóng. |
| FIFO C | Đỉnh một route 12 frame/103.291 byte, toàn server 1.023 frame/9.503.109 byte. Chờ FIFO tối đa 303,80 ms. 0 chat drop, 0 overload. | C hết kết nối sau khi Gateway gửi shutdown. |
| Gateway | Đỉnh 760 byte tổng, 95 byte một route. 12.273 request, 341.857 event, 623.606 byte request, 2.023.253.016 byte event. | 13 lần đóng 1000 có kiểm soát và 100 lần đóng 1001 `GATEWAY_SHUTDOWN` theo lệnh dừng. |

Khoảng giữa 37 cặp checkpoint kết thúc trận có p50 49,22 giây, p95 58,67 giây và max 63,30 giây, gồm countdown, các deadline thật, công bố và thao tác ứng dụng. Latency JOIN, Ready, trả lời, truy vấn lịch sử và reconnect được đo riêng ở các bảng trên.

Điều khiển dừng ghi 0 trận ACTIVE, mã thoát 0 và báo cáo Gateway độc lập. Playwright đang chạy theo cấu hình 3.600 giây cũ nên trả exit 1 khi nhận lệnh dừng và không có event kết thúc tự nhiên. Cả 100 bản tin đóng là mã 1001 theo yêu cầu, được đối chiếu với log điều khiển và không tăng bộ đếm lỗi giao vận của Gateway. SQLite sau dừng trả `integrity_check=ok` và `foreign_key_check` rỗng. Các log hiện hành và thất bại trước đó được giữ trong `build/p24/` và snapshot Ubuntu.

## Thời gian phục hồi và truy vấn ở trình duyệt

Số đo từ hồi quy Prompt 23 qua Windows và tunnel tới VM. Một phần phép đo trùng thời gian với soak. Không dùng các mẫu browser này để suy ra tốc độ truy vấn SQLite riêng. Các percentile dùng vị trí xếp hạng gần nhất, nên p95/p99 có thể bằng max ở mẫu nhỏ.

| Điểm đo | Số mẫu | p50 / p95 / p99 / max (ms) |
| --- | ---: | --- |
| WebSocket handshake | 26 | 39,90 / 132,50 / 133,60 / 133,60 |
| LOGIN ACK | 26 | 81,82 / 149,35 / 156,49 / 156,49 |
| Phát hiện mất kết nối và về Login | 10 | 40,62 / 53,29 / 53,29 / 53,29 |
| RECONNECT ACK | 8 | 44,82 / 87,15 / 87,15 / 87,15 |
| RECONNECT đến nhận snapshot | 8 | 40,18 / 87,08 / 87,08 / 87,08 |
| LOGIN đã xác nhận đến phục hồi UI | 8 | 179,31 / 342,82 / 342,82 / 342,82 |
| Các thao tác Login fixture đến phục hồi UI | 8 | 749,19 / 824,76 / 824,76 / 824,76 |
| Đọc lịch sử | 9 | 57,03 / 95,03 / 95,03 / 95,03 |
| Đọc chi tiết | 11 | 33,22 / 64,49 / 64,49 / 64,49 |
| Đọc BXH | 3 | 52,55 / 66,59 / 66,59 / 66,59 |

Mẫu Login qua thao tác fixture gồm điền form và đổi route tự động. Thời gian người dùng gõ mật khẩu nằm ngoài các số đo giao thức.

## Lỗi giao vận và sanitizer

Test đóng có kiểm soát được ghi trong close reasons. Giới hạn O05 có ca quan sát riêng. TSan, Valgrind và các giới hạn mạng được đánh giá theo từng công cụ. [Giới hạn](KNOWN_LIMITATIONS.md)

Ca 100 client với ba client đọc chậm nhận đủ 12 roster update. FIFO đỉnh 9 frame/76.942 byte một route, 288 frame/2.586.268 byte toàn C, 0 chat drop, 0 overload. Unit Gateway đóng route khi trên ngưỡng queue và giữ route đối chứng. FIFO C sát trần và thử mất gói hoặc mất route ở L3 vẫn **NOT TESTED**. O05 quan sát thấy 100 socket vẫn đầy sau 15.368,98 ms. Chủ động trả socket QA thì route mới vào được sau 66,41 ms và MAIN còn 14.538 ms. Khả năng tự phục hồi silent-slot tiếp tục **BLOCKED**.

ASan và UBSan build thành công và chạy qua auth và skip với exit 0. LeakSanitizer bị tắt trong hai harness chạy C bằng tiến trình con vì fixture dừng bằng tín hiệu. TSan build được. Lượt auth đầu trả 0, còn ba lần đối chứng chạy trực tiếp với log riêng đều bị chặn ở lúc khởi động vì `unexpected memory mapping`.

Valgrind auth chạy xong phía client. Ở đường dừng SIGTERM, Valgrind ghi 0 byte definitely/indirectly lost, 5.192 byte possibly lost, 178.531 byte still reachable và bốn context được báo. Nghiệm thu leak sau shutdown có join đầy đủ worker vẫn **BLOCKED**. Log trong `build/p24/ubuntu-logs/`.
