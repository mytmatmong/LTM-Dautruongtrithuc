# Prompt 08B — Sửa TCP, JSON-line và broadcast

## Chẩn đoán đối chứng

Lượt baseline ghi đủ 100 đáp án trong SQLite nhưng mỗi client chỉ nhận 8.190 byte thiếu LF. Trong [match.c](../vb/src/common/match.c#L1023), hai hàm dựng kết quả trả lỗi khi `snprintf` cần nhiều chỗ hơn phần còn lại. Đường cũ trong [broadcast_round_result_and_scores](../vb/src/server/main.c#L559) bỏ qua lỗi, gọi `strlen` rồi gửi phần đã bị cắt. Hai bộ đệm 4.096 byte còn tối đa 4.095 byte trước NUL, nên dấu vết 4.095 + 4.095 = 8.190 byte khớp chính xác. Giới hạn nhận 8 KiB cũ cũng không đủ cho một số bản tin hợp lệ, nhưng không gây ra hai phần bị cắt ở phía gửi.

JOIN trước đây chỉ dựng `JOIN_LOBBY_RESULT`. Hàm phát roster được gọi trên đường rời hoặc đăng xuất, vắng mặt trên đường [JOIN thành công](../vb/src/server/main.c#L750). Lượt đo đầu sau sửa còn phát hiện race: timer có thể thấy `SELECTING_MAIN` với deadline chưa khởi tạo và phát `ROLE_ASSIGNED` trước câu chọn vai. Timer giờ đợi deadline hợp lệ và câu chọn vai được xếp hàng dưới cùng khóa với việc thiết lập deadline. Thời lượng và cách chọn MAIN giữ nguyên.

## Phương án

- Chỉ xếp hàng bản tin có chiều dài hợp lệ, vừa bộ đệm và kết thúc LF. Escape tên/câu hỏi, kiểm tra UTF-8 và kiểm tra object JSON trước khi nhúng options. Với roster 100 người gồm tên 32 byte cần escape tối đa và giá trị số biên, test ghi nhận **23.887 byte** lobby, **27.801 byte** score, **10.281 byte** kết quả. Giới hạn **65.536 byte gồm LF** bao phủ các cấu trúc này.
- Mỗi kết nối có FIFO. Dispatcher duy nhất gửi nguyên frame theo thứ tự, không giữ khóa registry hoặc khóa trận trong lúc gọi socket I/O. Routing ID độc lập với descriptor. Cleanup đánh dấu ngừng nhận bản tin mới, chờ lần ghi đang thực hiện rồi giải phóng hàng đợi và socket.
- Linux dùng deadline gửi 25 ms với poll, xử lý partial write, EINTR, EAGAIN và MSG_NOSIGNAL. Hàng đợi 2 MiB mỗi kết nối. Peer không gửi tiếp được đúng hạn hoặc vượt hàng đợi bị ngắt riêng. Hàng đợi nhiều peer chậm vẫn có thể tăng độ trễ của dispatcher.
- JOIN trả kết quả trước snapshot của lần JOIN. Các snapshot roster xếp theo thứ tự cập nhật, gồm cả rời và ngắt kết nối. START trả kết quả chủ phòng trước sự kiện khởi đấu. ROUND_RESULT đi trước SCORE_UPDATED trên socket. CLI dùng framing chung.
- Receive giữ dữ liệu dở/dư, cắt theo LF, từ chối NUL thô và đóng peer vượt giới hạn. JSON sai trong frame có kích thước hợp lệ nhận ERROR. Đã bỏ ghi token phiên vào log auth/logout.

## Thực thi Ubuntu

Nhánh `develop/arena100-v1.2`, Ubuntu 24.04.5 LTS qua SSH key BatchMode. Bản sao độc lập tại `/home/van/LTM-Arena100-fix-network/arena08b-verified-lz68w23lowa`. Thư mục baseline giữ nguyên. Log thực chạy trong thư mục `evidence/` của bản sao.

- Clean build và `make test` thoát 0, không cảnh báo GCC. Chạy lại riêng 7/7 binary đều 0. Auth E2E 8/8, Lobby E2E và stress E2E thoát 0. Lobby E2E giữ nguyên assertion và qua tới nộp đáp án, từ chối đáp án trùng.
- Probe TCP thực ở bản sao trước khi thêm chốt timer kiểm chứng các frame 40, 8.192, 12.000 và 65.536 byte gửi theo đoạn 997 byte; hai frame gộp; 65.537 byte đóng riêng peer; peer chậm không chặn phản hồi hợp lệ ở socket khác; CLI nhận được JOIN_LOBBY_RESULT. Mã framing và CLI trong bản cuối không thay đổi so với probe đó. Unit mới ở bản cuối kiểm chứng lại biên, NUL, peer chậm, peer đóng và roster xấu nhất.
- Đóng 10 socket khi roster còn đang được phát: host đọc 31 snapshot JSON hoàn chỉnh, roster cuối còn đúng 11 người. Kết quả từ log `broadcast-disconnect.log`.
- Mỗi dòng dưới đây **có N/N TCP theo ss, N/N phiên, N/N JOIN, N/N roster cuối đúng thứ tự, N/N câu hỏi và đáp án, N/N ROUND_RESULT, N/N SCORE_UPDATED, 0 JSON lỗi, 0 thiếu LF**. Đối chiếu tập ID không trùng, tên tiếng Việt có dấu ngoặc kép và backslash, điểm từng người giữa hai bản tin, đáp án và giao dịch SQLite; `integrity_check` qua. Ca hai người có điểm chuyển 1.000 units, phù hợp công thức hiện hành.

| N/lượt | JOIN p50/p95/max ms | CPU trung bình | RSS KiB | Thread/FD | Frame live lớn nhất | Slot 101 ms |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| 2 | 1,12 / 1,12 / 15,25 | 3,7% | 4.504 | 5/9 | 274 | — |
| 10 | 86,01 / 154,80 / 167,10 | 11,0% | 5.976 | 13/17 | 875 | — |
| 25 | 19,81 / 158,61 / 250,45 | 13,8% | 7.952 | 28/32 | 2.090 | — |
| 50 | 43,24 / 87,70 / 185,93 | 19,9% | 10.248 | 53/57 | 4.115 | — |
| 75 | 28,48 / 69,32 / 95,88 | 21,6% | 12.888 | 78/82 | 6.140 | — |
| 100 A | 17,06 / 82,78 / 92,98 | 23,0% | 15.072 | 103/107 | 8.166 | 129,57 |
| 100 B | 27,92 / 295,49 / 338,90 | 26,5% | 15.000 | 103/107 | 8.166 | 62,92 |
| 100 C | 42,33 / 120,96 / 183,21 | 27,0% | 15.032 | 103/107 | 8.166 | 106,97 |

Cả ba lần ở mức 100, socket thứ 101 nhận EOF. Một client cũ vẫn nhận phản hồi cho yêu cầu JOIN trùng. Khi một worker rời, login/JOIN mới thành công và toàn bộ roster hồi phục đủ 100. Sau mỗi ca, server về **3 thread, 7 FD, 0 socket ESTABLISHED**. Cuối đợt không còn tiến trình test và log cuối không có mẫu token phiên. SHA-256 manifest 27 file dưới `src`, `include`, `tests` khớp Windows/Ubuntu: `33dbbde2cdc849039bc7a7cfa1995d7c347503566fa4efe11c0fdffe3f755eb6`.

## So sánh 100 người

| Chỉ số | Baseline | 08B |
| --- | --- | --- |
| Unit / Auth E2E / Lobby E2E | 7/7, 8/8, FAIL | 7/7, 8/8, PASS |
| TCP / login / JOIN / nộp đáp án | 100/100 cho mỗi mục | 100/100 cho mỗi mục, 3 lần |
| LOBBY_UPDATED / ROUND_RESULT / SCORE_UPDATED | 0/100 mỗi loại | 100/100 mỗi loại, 3 lần |
| Kích thước / lỗi | 8.190 byte ghép từ hai đoạn cắt, 100 client thiếu LF | Frame kết quả live tối đa 8.166 byte; 0 client lỗi JSON hoặc thiếu LF. Unit roster đạt 27.801 byte; TCP probe 65.536 byte. |
| JOIN p95 | 11,98 ms | 82,78–295,49 ms |
| RSS / thread / FD ở tải đỉnh | 12.084 KiB / 102 / 107 | 15.000–15.072 KiB / 103 / 107 |

Một thread mới là dispatcher. Bộ đệm nhận và roster xếp hàng làm thay đổi mức sử dụng RAM. Baseline ít công việc broadcast và một kịch bản chính chạy tại mỗi mức; bản 08B có broadcast roster thật và nhiều tiến trình kiểm thử đồng thời. Số đo cho thấy độ trễ quan sát tăng trong điều kiện đó, chưa cô lập chi phí riêng của bản sửa.

### File và Git

Mã sửa gồm `vb/include/net_framing.h`, `vb/src/common/net_framing.c`, `auth_msg.c`, `match.c`, `vb/src/server/main.c`, `vb/src/client/main.c`, bốn test C `test_lobby.c`, `test_net_error.c`, `test_net_recv.c`, `test_net_send.c`. Tạo `vb/include/json_wire.h` và `vb/tests/test_network_broadcast.py`. Tài liệu cập nhật gồm PROTOCOL, PROJECT_AUDIT, PROGRESS, TEST_PLAN, IMPLEMENTATION_PLAN và báo cáo này. Baseline được giữ làm đối chứng.

`git diff --check` qua. `git diff --stat` gồm thay đổi đã theo dõi từ các đợt trước, **22 file, 950 dòng thêm, 707 dòng xóa**. File mới và docs chưa theo dõi nằm ngoài thống kê. Không commit, push hoặc merge.

## Phạm vi còn lại

- Prompt 09 xử lý Ready và Countdown. Prompt 10–12 giữ các công việc chọn MAIN, thời lượng và tính điểm V1.3. GAME_FINISHED và chốt kết quả trận thuộc Prompt 13. SQLite trận/BXH, reconnect và nghiệm thu hoàn chỉnh đi theo Prompt 14–16.
- Các thay đổi giữ nguyên điểm khởi đầu, deadline, công thức, quy tắc loại, bỏ qua và chọn MAIN của code hiện tại. Không có migration, Frontend hoặc Gateway mới.
- Chưa chạy Windows runtime, sanitizer, soak kéo dài hoặc WAN. CLI vẫn là smoke client, không phải client thi đấu đầy đủ. Parser trường chuỗi ứng dụng giữ cơ chế cũ; đợt này bổ sung kiểm tra cú pháp frame và escaping phía phát.
- Số đo tải là loopback, mỗi mức có server/DB riêng. Các kịch bản chạy song song trên cùng VM, nên chỉ số độ trễ/RSS không so sánh trực tiếp như benchmark đơn tiến trình.
