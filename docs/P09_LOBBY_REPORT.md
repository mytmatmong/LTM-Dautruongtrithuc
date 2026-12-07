# Prompt 09 — Phòng chờ, Ready, số thứ tự và đếm ngược

## Phạm vi đã thực hiện

Trước Prompt 09, `MatchContext` chứa roster 100 chỗ và suy ra chủ phòng từ phần tử đầu. START_GAME chuyển thẳng vào SELECTING_MAIN. Sau Prompt 09, cùng context giữ chủ phòng rõ ràng, Ready, số thứ tự, countdown ID và deadline monotonic. `MatchPlayer` vẫn dùng user ID, session và routing ID riêng của Prompt 08B. Số thứ tự được lấy ngẫu nhiên từ nhóm 1–100 còn trống ngay khi JOIN, vì §3 yêu cầu roster phòng chờ hiển thị số. Số đã cấp không đổi khi Ready hoặc chuyển sang trận.

State machine ở wire là **WAITING → COUNTDOWN → IN_GAME**. Server chỉ chấp nhận START_GAME khi chủ phòng gửi từ đúng phiên/route, có 2–100 người và toàn bộ Ready. Một vòng đo monotonic 10.000 ms và một countdown ID được ghi dưới khóa trận. Timer phát giây còn lại khi thay đổi; ở mốc cuối kiểm tra lại phiên, route, Ready, số và roster. ID cũ không chốt được trận. Nếu điều kiện không hợp lệ, quay về WAITING và phát roster. Đường hợp lệ chốt một lần rồi phát LOBBY_UPDATED (IN_GAME), GAME_STARTED và SELECTION_QUESTION. Vòng kiểm tra timer là 100 ms. Mọi sự kiện đi qua FIFO của 08B, không ghi socket dưới khóa trạng thái.

## Wire, CLI và phân quyền

- JOIN/LOBBY_UPDATED bổ sung pha, Ready, host và player_number. Roster không gửi token hay mật khẩu.
- LEAVE_LOBBY, SET_READY và GET_LOBBY có bản tin RESULT tương ứng. Ready phải là boolean gốc. Server xác định người bị tác động từ phiên và route, bỏ qua user_id/is_host do client gửi. Ready lặp trả thành công mà không cập nhật roster lần nữa.
- START_GAME_RESULT thành công báo COUNTDOWN. COUNTDOWN_STARTED/TICK mang ID và số giây còn lại. Giữ giới hạn frame 65.536 byte gồm LF và thứ tự JSON-line của 08B.
- CLI `--interactive` đọc event bằng thread riêng. Lệnh `join leave ready unready roster start quit`; REGISTER/LOGIN dùng JSON. Chế độ smoke cũ còn dùng được. Xem [PROTOCOL.md](../PROTOCOL.md#6-phòng-chờ-đang-triển-khai-theo-prompt-09).

## File và hàm

- `vb/include/match.h`, `vb/src/common/match.c`: dữ liệu phòng, `match_join_lobby`, `match_remove_player`, `match_set_ready`, `match_leave_lobby`, `match_begin_countdown`, `match_finish_countdown`, `match_build_lobby_updated`.
- `vb/include/auth_msg.h`, `vb/src/common/auth_msg.c`: nhận dạng yêu cầu lobby mới. `vb/src/server/main.c`: dispatch JOIN/LEAVE/READY/GET/START, phân quyền theo route/phiên, timer và phát sự kiện. Luồng logout từ chối token sai và chỉ bỏ roster của phiên gắn với route tương ứng.
- `vb/src/client/main.c`: CLI tương tác. `vb/run_lobby_e2e.py`, `vb/tests/test_e2e_lobby.py`, `vb/tests/test_lobby.c`, `vb/tests/test_network_broadcast.py`: cập nhật hồi quy và runner.
- Tạo `vb/tests/test_e2e_lobby_v13.py` và báo cáo này. Cập nhật README, PROTOCOL, DECISIONS, PROGRESS, PROJECT_AUDIT, TEST_PLAN và IMPLEMENTATION_PLAN.

## Bằng chứng Ubuntu

SSH key BatchMode trên Ubuntu 24.04.5 LTS, thư mục độc lập `/home/van/LTM-Arena100-p09/verified-2kub22iexlj`. DB và port thử riêng. Manifest 28 file dưới src/include/tests khớp Windows và Ubuntu, SHA-256 `7617e8416af8e2382931acbd8b2071ca5c223d68988fe35c9032fd8393237b17`. Log nằm trong `evidence/`. Cuối đợt không còn worker test hay token phiên dạng thô trong log.

| Ca | Exit | Thời gian |
| --- | ---: | ---: |
| make clean / make all / make test | 0 / 0 / 0 | 59 ms / 6,61 s / 4,48 s |
| Binary C độc lập: common / net_send / net_recv / net_error / db / auth / lobby | Tất cả 0 | 41 / 56 / 53 / 67 / 39 / 87 / 62 ms |
| Auth E2E | 0, 8/8 | 2,35 s |
| Lobby E2E | 0 | 29,18 s |
| Lobby V1.3 E2E | 0 | 16,89 s |
| TCP stress E2E | 0 | 11,14 s |
| CLI tương tác / host disconnect / lobby ASan+UBSan | Tất cả 0 | Log riêng |

GCC **0 cảnh báo**. Snapshot thử đầu phát hiện assertion kích thước cũ giả định SCORE_UPDATED lớn hơn roster. Sau khi thêm trường, roster tối đa lớn hơn, nên ca kiểm tra giờ xác minh độc lập hai frame trong ngưỡng 64 KiB. Build cuối kiểm tra roster biên **28.722 byte**. Lobby V1.3 E2E kiểm tra quyền, Ready kiểu sai, yêu cầu giả danh, Ready lặp, LEAVE/rejoin và roster đổi trong countdown. Probe O01 xác minh không tự chuyển chủ và phòng trống có thể dùng lại. Sanitizer chỉ chạy unit lobby, chưa có TSan hay sanitizer toàn server.

## Tải và hồi quy mạng

Ở mỗi dòng, N/N kết nối, đăng nhập, JOIN, nhận roster cuối, Ready, nhận đếm ngược, nhận GAME_STARTED và SELECTION_QUESTION. Mỗi lần có một countdown ID, một lần bắt đầu trận quan sát được và N số không trùng trong 1–100. N/N client cũng nộp đáp án và nhận đủ ROUND_RESULT/SCORE_UPDATED. Không frame JSON lỗi hoặc thiếu LF. Dữ liệu điểm và đáp án được đối chiếu với lịch sử SQLite. Engine hiện ghi bản ghi trận thông qua transaction lịch sử lượt, không thêm thao tác ghi mới lúc START.

| N | JOIN p50/p95/max ms | Ready p95 ms | Đọc hết roster Ready ms | Countdown ms | CPU TB | RSS KiB | Thread/FD |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 2 | 50,77 / 50,77 / 70,15 | 23,12 | 0,57 | 10.043,49 | 1,7% | 4.632 | 5/9 |
| 10 | 17,68 / 127,76 / 136,68 | 90,94 | 71,18 | 10.403,73 | 7,1% | 6.636 | 13/17 |
| 25 | 25,98 / 64,35 / 83,67 | 301,05 | 195,19 | 10.106,49 | 10,6% | 9.436 | 28/32 |
| 50 | 57,04 / 160,83 / 173,55 | 929,69 | 928,10 | 10.083,69 | 20,0% | 13.824 | 53/57 |
| 75 | 39,45 / 282,83 / 366,75 | 2.067,28 | 1.258,79 | 10.044,03 | 17,4% | 18.028 | 78/82 |
| 100 A | 102,94 / 455,55 / 662,93 | 2.583,82 | 2.186,98 | 10.112,95 | 25,7% | 21.388 | 103/107 |
| 100 B | 81,37 / 439,68 / 595,66 | 2.445,36 | 1.408,98 | 10.077,96 | 19,1% | 21.276 | 103/107 |
| 100 C | 39,56 / 453,71 / 620,38 | 2.455,63 | 1.847,48 | 10.079,82 | 26,8% | 21.648 | 103/107 |

Ba lượt 100 qua trong **117,68–119,05 giây**. Client thứ 101 nhận EOF, client cũ vẫn đọc phản hồi, và slot được tái sử dụng sau 150,54–251,19 ms theo phép đo harness. Unit riêng kiểm tra người thứ 101 ở tầng match/lobby trả LOBBY_FULL. Live frame lớn nhất 9.787 byte. Sau mỗi ca, server về 3 thread, 7 FD, 0 kết nối.

CPU/RSS là số liệu giai đoạn login/JOIN. Cột đọc roster đo từ lúc bộ phát Ready đã nhận ACK đến khi harness đọc hết roster cuối của mọi socket. Đây là thời gian quan sát của harness, không phải RTT từng frame. Các mức tải chạy song song trên cùng VM. Prompt 09 thêm broadcast Ready và trường roster. So với 08B, số đo JOIN/RSS quan sát cao hơn, chưa cô lập chi phí riêng hay khẳng định suy giảm trong điều kiện tương đương.

## Giới hạn và công việc còn lại

- O01/O02 chưa được phê duyệt. Chặn các thao tác cần quyết định, dọn route mất kết nối và không khởi trận nếu roster đã thay đổi. Không có chính sách chuyển chủ phòng hoặc sự kiện hủy countdown chính thức. O03 tiếp tục mở.
- Prompt 10 mới cập nhật chọn MAIN theo V1.3. Điểm khởi đầu, thời lượng các pha gameplay, công thức, quyền bỏ qua, GAME_FINISHED, schema SQLite và BXH giữ nguyên. Không triển khai reconnect trận, Gateway hoặc Frontend.
- Đã quan sát không crash/deadlock trong các ca trên. Chưa chạy Windows runtime, TSan hoặc soak dài.

## Git

Nhánh develop/arena100-v1.2, HEAD và main đều ở 44a0d94. Origin giữ nguyên. `git diff --check` qua. `git diff --stat` gồm cả thay đổi đã theo dõi của các đợt trước: **24 file, 1.540 dòng thêm, 764 dòng xóa**. Tài liệu chưa theo dõi và test mới nằm ngoài thống kê. Chưa commit, push hoặc merge.
