# Prompt 24G — Ready, roster và SQLite

Các percentile lấy theo thứ hạng gần nhất. Ready ACK đo từ lúc runner gửi lệnh đến lúc runner đọc ACK. Roster hội tụ khi toàn bộ 100 client đã nhận snapshot đủ 100 người Ready. Đường WebSocket gồm thời gian qua Gateway và giải mã phía client.

## Ready trên Host-Only

| Lượt sau sửa | Ready p50 / p95 / p99 / max (ms) | Hội tụ (ms) | Frame và byte roster |
| --- | --- | ---: | --- |
| Burst 1 | 89,88 / 193,66 / 208,02 / 213,47 | 294,36 | 200 / 2.060.700 |
| Burst 2 | 276,03 / 284,00 / 295,87 / 297,13 | 377,44 | 200 / 2.068.700 |
| Burst 3 | 354,58 / 442,08 / 454,81 / 463,22 | 522,18 | 200 / 2.065.000 |
| JOIN nhóm 12, lượt 1 | 16,81 / 38,60 / 87,37 / 88,73 | 209,75 | 200 / 2.059.600 |
| JOIN nhóm 12, lượt 2 | 77,81 / 361,68 / 367,53 / 415,04 | 512,42 | 300 / 3.093.100 |
| JOIN nhóm 12, lượt 3 | 10,21 / 15,00 / 16,22 / 16,23 | 137,96 | 100 / 1.029.700 |

Ready gửi đồng thời trong cả sáu lượt. Cả sáu exit 0 và đạt mốc Ready 500 ms và roster 1.000 ms. Ba lượt burst cùng runner trên baseline có 2 exit 0 và 1 exit 1. Ba lượt JOIN nhóm 12 baseline đều thất bại khi dùng runner này. Các mẫu trước đây của Prompt 24 ghi Ready TCP p95 226,26 ms, WS p95 1.113 ms và WS hội tụ 1.620,87 ms. Xem độ khác nhau về cách phát JOIN trong [báo cáo giao vận](P24G_TRANSPORT_DIAGNOSIS.md).

Telemetry của ba trận Host-Only lấy được 299 mẫu SET_READY ở C. p95 chờ khóa DB là 7,03 ms, xác thực trong khóa 3,19 ms, chờ khóa trận 0,00055 ms và xử lý trong khóa trận 0,094 ms. Các số này tách phần đã đo trong C khỏi độ trễ đuôi đo ở client. Bản sửa giảm việc lặp các snapshot JOIN trong FIFO, giữ nhịp gộp Ready 100 ms và ACK của từng người.

## Lịch sử SQLite

Bản sửa tạo JSON theo từng dòng lịch sử bằng `json_object` trong câu SQL có tham số. Điều kiện tài khoản đã xác thực, trận FINISHED V1.3, thứ tự `match_id DESC`, limit/offset và cách lấy player_count vẫn giữ. Mã truy vấn chi tiết và BXH dùng đường cũ. Không có migration hoặc index mới.

Fixture chung đo dữ liệu 1.000, 10.000 và 100.000 kết quả cá nhân, giữ 100 client. Mỗi đường tại mốc 10.000 chạy ba lượt. Fixture còn kiểm đồng hạng, lọc trận chưa chốt và luật cũ, phân trang, transaction chưa commit, rollback và lần đọc ngay sau commit. Ngưỡng nghiệm thu History p95 200 ms và BXH p95 500 ms áp dụng cho kết quả qua giao thức.

## ACK đáp án

Ba trận Host-Only trước soak trả đủ 297 ACK phía bot, p95 **889,33 ms**. Soak 652,34 giây nhận 1.287 ACK phía bot với p95 **444,62 ms**. Cả hai mẫu Host-Only vượt mốc 200 ms. [Soak 24G](P24G_SOAK_REPORT.md)

## Đối chiếu trước và sau trên Ubuntu

Runner `burst` trong bảng là WebSocket qua Gateway Ubuntu loopback. `tcp` kết nối C trực tiếp. Các nấc 2/10/25/50/75 của cả hai snapshot và hai đường đều exit 0. Lượt candidate có telemetry nội bộ ở C. Số liệu Ready lặp qua loopback đều dưới ngưỡng của 24G, dù p95 ở một số lượt candidate tăng so với baseline.

### Ready 100 client trên Ubuntu loopback

| Snapshot | Đường | Lượt | ACK p50 / p95 / p99 / max (ms) | Hội tụ (ms) | Frame / byte | Exit |
| --- | --- | ---: | --- | ---: | --- | ---: |
| baseline | tcp | 1 | 52.03 / 81.09 / 81.96 / 84.00 | 163.72 | 200 / 2067500 | 0 |
| baseline | tcp | 2 | 62.41 / 81.30 / 89.30 / 91.63 | 227.39 | 200 / 2060200 | 0 |
| baseline | tcp | 3 | 70.98 / 96.96 / 102.40 / 104.48 | 270.62 | 200 / 2064100 | 0 |
| baseline | burst | 1 | 99.80 / 117.66 / 145.32 / 145.85 | 289.36 | 200 / 2059900 | 0 |
| baseline | burst | 2 | 186.70 / 200.03 / 200.47 / 200.61 | 271.84 | 200 / 2066000 | 0 |
| baseline | burst | 3 | 217.83 / 233.01 / 235.82 / 236.00 | 274.61 | 200 / 2064100 | 0 |
| candidate | tcp | 1 | 78.39 / 87.60 / 91.64 / 106.60 | 185.53 | 200 / 2067100 | 0 |
| candidate | tcp | 2 | 130.80 / 167.56 / 168.91 / 171.04 | 196.31 | 200 / 2069100 | 0 |
| candidate | tcp | 3 | 78.55 / 125.84 / 133.82 / 134.52 | 210.45 | 200 / 2063700 | 0 |
| candidate | burst | 1 | 309.72 / 329.29 / 330.50 / 334.50 | 467.88 | 300 / 3094500 | 0 |
| candidate | burst | 2 | 156.68 / 160.57 / 160.80 / 160.83 | 296.86 | 200 / 2062000 | 0 |
| candidate | burst | 3 | 183.65 / 187.97 / 188.24 / 188.39 | 282.94 | 200 / 2063400 | 0 |

### 100 client đồng thời truy vấn History và BXH

| Snapshot | Đường | Bản ghi | Lượt | History p50 / p95 / p99 / max (ms) | BXH p50 / p95 / p99 / max (ms) | SQLite p95 (ms) | Exit |
| --- | --- | ---: | ---: | --- | --- | ---: | ---: |
| baseline | tcp | 10000 | 1 | 161.80 / 355.73 / 404.85 / 425.88 | 142.02 / 208.46 / 219.23 / 219.96 | 1.195 | 0 |
| baseline | ws | 10000 | 1 | 394.77 / 635.43 / 743.51 / 766.09 | 407.50 / 518.38 / 621.77 / 660.72 | 1.117 | 0 |
| baseline | tcp | 10000 | 2 | 56.96 / 119.66 / 148.53 / 154.25 | 97.79 / 215.43 / 258.04 / 268.05 | 0.703 | 0 |
| baseline | ws | 10000 | 2 | 356.37 / 550.61 / 604.16 / 710.55 | 465.99 / 546.73 / 589.08 / 606.02 | 0.653 | 0 |
| baseline | tcp | 10000 | 3 | 346.98 / 733.97 / 803.97 / 829.92 | 28.96 / 199.08 / 221.75 / 225.53 | 2.780 | 0 |
| baseline | ws | 10000 | 3 | 431.28 / 599.33 / 607.79 / 618.04 | 331.37 / 459.05 / 471.66 / 473.27 | 0.617 | 0 |
| candidate | tcp | 10000 | 1 | 124.60 / 307.17 / 351.68 / 378.89 | 243.69 / 330.76 / 354.46 / 386.61 | 0.913 | 0 |
| candidate | ws | 10000 | 1 | 306.93 / 416.08 / 524.96 / 526.41 | 295.55 / 320.00 / 379.09 / 404.13 | 0.697 | 0 |
| candidate | tcp | 10000 | 2 | 187.17 / 341.88 / 383.23 / 406.42 | 143.63 / 206.14 / 257.59 / 260.74 | 0.404 | 0 |
| candidate | ws | 10000 | 2 | 322.99 / 426.81 / 456.24 / 478.93 | 237.68 / 282.16 / 301.16 / 307.03 | 0.923 | 0 |
| candidate | tcp | 10000 | 3 | 153.15 / 389.14 / 430.28 / 440.03 | 155.89 / 214.17 / 223.90 / 231.16 | 0.309 | 0 |
| candidate | ws | 10000 | 3 | 275.39 / 381.35 / 403.74 / 465.59 | 244.50 / 282.74 / 330.74 / 373.05 | 0.425 | 0 |
| candidate | tcp | 1000 | 1 | 111.68 / 277.76 / 301.26 / 302.25 | 73.68 / 189.18 / 242.82 / 250.16 | 0.222 | 0 |
| candidate | ws | 1000 | 1 | 247.72 / 375.66 / 432.18 / 459.67 | 213.95 / 268.31 / 271.04 / 296.92 | 0.304 | 0 |
| candidate | tcp | 100000 | 1 | 216.76 / 323.33 / 335.77 / 349.64 | 314.74 / 382.31 / 398.88 / 408.66 | 1.572 | 0 |
| candidate | ws | 100000 | 1 | 314.22 / 451.20 / 515.53 / 577.15 | 483.97 / 569.05 / 607.74 / 641.91 | 2.505 | 0 |

EXPLAIN QUERY PLAN dùng index `idx_placements_user_match` để lấy lịch sử theo user và đi thứ tự match ID, dùng khóa chính để join outcomes/matches và covering index `sqlite_autoindex_match_placements_1` để đếm người. Không thấy full table scan hoặc temporary sort trong plan này. Câu SQLite trực tiếp có p95 từ 0,309 đến 0,923 ms ở 10.000 kết quả sau sửa, riêng phép đo này còn dựng row Python và dùng kết nối chỉ đọc.

Ở 10.000 kết quả, sau sửa History p95 trên TCP là 307,17–389,14 ms, trên WebSocket là 381,35–426,81 ms. Cả sáu lượt vẫn vượt mốc 200 ms. BXH p95 ở ba lượt WebSocket là 282,16–320,00 ms, dưới ngưỡng 500 ms. Mẫu mở rộng 100.000 qua WebSocket có BXH p95 569,05 ms, vượt mốc 500 ms ở quy mô mở rộng.

100 mẫu mỗi lượt History ghi p95 chờ khóa DB 105,94–173,66 ms qua TCP và 11,83–34,52 ms qua WebSocket. Phần trong khóa, gồm xác thực phiên, truy vấn và JSON, có p95 11,65–18,89 ms qua TCP và 9,98–10,13 ms qua WebSocket. Thời gian từ nhả khóa đến dựng và enqueue frame có p95 2,77–11,59 ms qua TCP và 7,10–14,36 ms qua WebSocket. Độ trễ đầu cuối còn gồm lịch lập lịch của runner, hai đường socket, Gateway và thời gian đọc. Giá trị p95 của các pha được tính riêng theo mẫu, vì vậy phép cộng các p95 không cho p95 đầu cuối.

Bằng chứng toàn bộ lượt nằm ở `build/p24g/perf-complete/` và `qa-performance.log`.

### Đối chứng bằng runner gameplay nhiều luồng

Runner Prompt 17B ở mức 100 cũng giữ ACK và trạng thái chính xác, với countdown khoảng 10 giây, 0 JSON lỗi và 0 thiếu LF. Qua Gateway Ubuntu, Ready p95 **806,02 ms** và roster hội tụ **1.809,71 ms** với 1.100 frame/10.694.400 byte trong pha này. Cùng runner qua TCP trực tiếp đo p95 Ready 255,97 ms, hội tụ 733,94 ms và 500 frame/4.857.000 byte. Vì ca WebSocket vượt cả hai mốc, PERF01 và PERF05 vẫn **FAIL** dù ca đo độc lập đạt. Các cách runner gửi/đọc và vai trò tải gameplay được giữ trong [hồi quy 24G](P24G_REGRESSION_REPORT.md).

ACK đáp án ở cùng hai ca hồi quy Ubuntu có p95 120,60 ms qua Gateway và 87,19 ms qua TCP trực tiếp. Kết quả Host-Only kéo dài vẫn vượt ngưỡng PERF03.

### Đo tách Ready trên Gateway Windows

Một ca bổ sung 100 client có Ready p95 35,41 ms và roster hội tụ 127,34 ms. Đo trên cùng đồng hồ runner/Gateway, p95 từ lệnh gửi ở client tới lúc Gateway ghi TCP là 5,85 ms, từ lúc ghi tới khi Gateway nhận đủ frame TCP là 31,39 ms và từ Gateway nhận frame TCP tới khi client đọc ACK là 0,16 ms. Đo này bao gồm chi phí tap của fixture, dùng runner liên tục đọc socket và nằm ngoài các lượt so sánh chính. Log `build/p24g/ready-stage-timing.log`.
