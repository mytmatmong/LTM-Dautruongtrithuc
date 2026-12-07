# Baseline Backend C — Prompt 08

## Mục tiêu và phiên bản

Kiểm thử Backend C hiện tại trước khi triển khai gameplay V1.3. Kết quả này là mốc so sánh cho Prompt 09–16. Luật đích là V1.3 với D01–D06 đã duyệt. Các kết quả PASS dưới đây chỉ áp dụng cho ca đã chạy trên bản code hiện tại.

- Thời điểm bắt đầu 02:41 ngày 02/12/2026, giờ Bangkok (UTC+7).
- Nhánh `develop/arena100-v1.2`, HEAD `44a0d94c1e25ab3ba8d6473e2b9a1716ee487746`. Build từ working tree, gồm thay đổi kiểm thử chưa commit. Các thay đổi đã có trước gồm Makefile, runner Bash/Python, hai E2E, hai stress script, tài liệu và skill. Origin fetch/push trỏ về repository của dự án.
- SCP 28 file được chọn trong `vb/` vào `/home/van/LTM-Arena100-baseline`. SHA-256 manifest `fd1e55210b7626591dade0ef36c00a1c734518780a42e19f74bc77bc255bd4c3`. Ubuntu xác minh toàn bộ manifest. Script Bash có LF, qua `bash -n`. Không có file câu hỏi riêng trong tập source đã kiểm tra. Server dùng câu hỏi dự phòng có sẵn trong mã.
- Phép đo bổ sung chạy qua Python chuẩn trên Ubuntu, dùng server thật và DB riêng. Lượt probe ban đầu dừng ở truy vấn cột ID của bộ đo; lần chạy chính dùng cột user_id đúng schema. Không thay đổi script hoặc source trong `vb/`.

## Môi trường và SSH

| Thành phần | Kết quả thực tế |
| --- | --- |
| Windows | Git 2.56.1.windows.1, Node.js 26.14.0, npm 11.21.3, Python 3.13.17 |
| SSH | `BatchMode=yes` và kiểm tra host key. Xác thực bằng key thành công; tài khoản `van`, host `ubuntu-network`, thư mục `/home/van` |
| Ubuntu | 24.04.5 LTS, x86-64, 2 CPU logic |
| Công cụ | GCC 13.3.0, Make 4.3, Python 3.12.3, Git 2.43.0, SQLite CLI 3.45.1 |
| Thư viện | libsqlite3-dev 3.45.1-1ubuntu2.11, libcrypt-dev 1:4.4.36-4build1 |
| Đĩa và FD | 14 GiB khả dụng; giới hạn mềm FD 1.024 |
| Port kiểm tra trước chạy | SSH 22, DNS cục bộ 53. Test bind loopback, dùng cổng riêng |

## Build và unit test

`make clean`, `make` (`all`) và `make test` đều thoát **0**. Không có dòng compiler warning/error trong ba log. Tạo được `bin/server`, `bin/client` và bảy binary test ELF x86-64. Link flags gồm pthread, SQLite và libcrypt. `ldd` xác nhận SQLite/libcrypt trên server, libcrypt/libc trên CLI. Mỗi binary test được chạy riêng với timeout 45 giây.

| Lệnh | Phạm vi chính | Mã thoát | Thời gian | Kết quả |
| --- | --- | ---: | ---: | --- |
| `bin/test_common` | Common và JSON protocol | 0 | 34 ms | PASS |
| `bin/test_net_send` | Gửi TCP | 0 | 33 ms | PASS |
| `bin/test_net_recv` | Nhận TCP và framing | 0 | 78 ms | PASS |
| `bin/test_net_error` | EOF, dữ liệu sai, vượt giới hạn và đồng thời | 0 | 100 ms | PASS |
| `bin/test_db` | Schema, tài khoản, session, câu hỏi và transaction lịch sử, gồm rollback | 0 | 57 ms | PASS |
| `bin/test_auth` | Hash, xác thực và session | 0 | 132 ms | PASS |
| `bin/test_lobby` | Lobby, chọn MAIN, deadline, đáp án, chấm điểm, loại, chuyển vai và kết thúc ở mức hàm | 0 | 55 ms | PASS |

Các ca engine ở mức hàm nằm trong `test_lobby`. Kết quả trên không xác nhận các đường phát bản tin từ server.

## TCP, JSON, xác thực và SQLite

- CLI C kết nối được và thoát 0. Payload PING cũ nhận `ERROR/INVALID_JSON`. CLI smoke chỉ xác nhận kết nối hai chiều.
- JSON sai, thiếu loại và loại không hỗ trợ trả `ERROR/INVALID_JSON`. REGISTER thiếu trường hoặc dữ liệu rỗng trả `INVALID_INPUT`. Đăng ký và đọc lại username tiếng Việt thành công.
- Gửi tách một JSON-line thành hai lần ghi nhận đúng một phản hồi. Gửi ba dòng gộp nhận ba phản hồi. Ca 10.000 byte không nhận được phản hồi hợp lệ trong cửa sổ đo; unit test riêng xác nhận nhánh overflow. Client đóng giữa dòng và server vẫn phục vụ.
- Auth E2E kiểm tra đăng ký, trùng username, mật khẩu sai, đăng nhập đúng, quyền join, phiên không hợp lệ, logout và từ chối sau logout. Kiểm tra phiên hết hạn bằng cập nhật mốc thời gian trên DB thử nghiệm, sau đó JOIN_LOBBY trả `UNAUTHORIZED`. Mở socket mới và đăng nhập lại thành công. Khôi phục trạng thái trận khi reconnect chưa được nghiệm thu.
- DB khởi tạo chín bảng `users`, `login_sessions`, `questions`, `matches`, `match_players`, `rounds`, `answers`, `score_transfers`, `game_logs`. `PRAGMA integrity_check` trả `ok` ở phép kiểm tra DB thử nghiệm trước/sau restart. Tài khoản đã đăng ký đăng nhập được sau khi khởi động lại. Tính nguyên tử/rollback lịch sử có test mức hàm. Dữ liệu kết quả đầy đủ cần đối chiếu kết quả đo live bên dưới.

## Phòng chờ và E2E

| Lệnh | Exit | Kết quả |
| --- | ---: | --- |
| `bash run_e2e.sh` | 0 | Auth E2E PASS, 8/8 ca. |
| `python3 run_lobby_e2e.py` | 1 | FAIL. JOIN thành công, đọc `LOBBY_UPDATED` sau join hết hạn. Không sửa assertion. |
| `python3 run_lobby_e2e.py stress` | 0 | PASS cho tải TCP 2/10/25/50/100 phiên không hợp lệ, burst, ngắt giữa dòng và phục hồi. Mức 100 đạt 100/100 phản hồi trong 0,56 giây. |

Probe riêng xác nhận JOIN hợp lệ, từ chối JOIN trùng, từ chối bắt đầu khi chỉ một người, từ chối người không phải chủ phòng khi có hai người. Khi thành viên ngắt kết nối, người còn lại nhận `LOBBY_UPDATED` và bắt đầu lại bị từ chối vì còn một người. Tạo phòng riêng, Ready và đếm ngược chưa có luồng kiểm thử được. Server có phòng mặc định. Rời phòng qua ngắt kết nối đã đo; chưa có lệnh LEAVE_LOBBY riêng.


## Tải đã xác thực và giới hạn kết nối

Đăng ký **100 tài khoản thử nghiệm** qua TCP, dùng mật khẩu sinh trong bộ đo. Mỗi mức đo riêng sau khi `ss` về 0 kết nối và tiến trình chỉ còn 2 thread. Thời gian chờ quan sát được giữa các lô là 0,174–0,598 giây. Hai lượt thử không chờ worker thoát đúng chỗ bị từ chối sớm khi tăng tải, nên bảng dùng lượt đối chứng có kiểm tra dọn worker. Kết nối/login/join giữ cùng socket tại mỗi mức.

| Mức | TCP mở/duy trì theo ss | Login qua/lỗi | Phiên active | Join qua | LOBBY_UPDATED sau join | p95 join ms | CPU TB | RSS KiB | Thread | FD |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 2/2 | 2/0 | 2 | 2 | 0 | 1,04 | 4,6% | 4.328 | 4 | 9 |
| 10 | 10/10 | 10/0 | 10 | 10 | 0 | 9,01 | 25,2% | 5.520 | 12 | 17 |
| 25 | 25/25 | 25/0 | 25 | 25 | 0 | 10,67 | 32,2% | 7.020 | 27 | 32 |
| 50 | 50/50 | 50/0 | 50 | 50 | 0 | 9,39 | 41,6% | 8.808 | 52 | 57 |
| 75 | 75/75 | 75/0 | 75 | 75 | 0 | 11,32 | 51,1% | 10.564 | 77 | 82 |
| 100 | 100/100 | 100/0 | 100 | 100 | 0 | 11,98 | 58,9% | 12.084 | 102 | 107 |

Không có kết nối bị ngắt hoặc từ chối tại sáu mức ổn định. Bộ đếm trong JOIN_LOBBY_RESULT bao phủ lần lượt 1..N. Tính nhất quán danh sách người chơi ở client chưa đạt do 0/N nhận LOBBY_UPDATED sau join. CPU là tỷ lệ thời gian CPU tiến trình trên thời gian đo login + join + chờ sự kiện, quy đổi 100% một lõi. RSS/thread/FD/ss là snapshot. p95 là mẫu đã sắp xếp tại chỉ số floor(0,95 × (N−1)) cho phản hồi join loopback. Lượt đo 100 mất 1,82 giây cho cửa sổ này. Số liệu không đại diện cho WAN hoặc tải kéo dài.

**Client thứ 101:** handshake TCP xảy ra, sau đó server đóng socket (EOF, không có phản hồi JSON). `ss` vẫn có 100 kết nối. Một client cũ vẫn nhận được phản hồi JOIN trùng. Sau khi một client rời, client mới đăng nhập và join thành công. Đây là giới hạn kết nối đang phục vụ của tiến trình. Sức chứa phòng được quan sát đến 100 ở tầng JOIN; không thể thử người thứ 101 qua JOIN khi lớp TCP đã từ chối.

## Game Engine qua TCP và lưu lịch sử

| Ca | Kết quả quan sát |
| --- | --- |
| 2 người, MAIN đúng, SUB không gửi đáp án | Chọn MAIN đúng, hai client nhận câu chọn vai và câu chính thức. MAIN nhận ANSWER_ACK. Sau 61,31 giây chờ, cả hai nhận ROUND_RESULT có outcome MAIN_CORRECT và SCORE_UPDATED. Không thấy GAME_FINISHED trong cửa sổ đo, START_GAME lại trả INVALID_STATE. |
| 100 người đã xác thực | 100/100 nhận GAME_STARTED và SELECTION_QUESTION, 100/100 đáp án chọn vai được xác nhận, 100/100 nhận ROLE_ASSIGNED và ROUND_STARTED, 100/100 đáp án chính thức nhận ANSWER_ACK. Gửi lặp trả ALREADY_SUBMITTED. |
| Kết quả lượt 100 người | **0/100** nhận được ROUND_RESULT hoặc SCORE_UPDATED hoàn chỉnh. Mỗi client còn **8.190 byte không có newline**. Hai bộ đệm 4.096 byte trong đường phát và mã trả về bị bỏ qua là nguyên nhân phù hợp với dấu vết. Không nhận lượt kế tiếp trong cửa sổ đo. |
| Lưu lượt ở mức 100 người | SQLite có 1 câu hỏi, 1 trận, 1 lượt, 100 bản ghi đáp án và 1 game log. 0 match_players và 0 score_transfers ở ca này. Lượt đã được chấm/lưu dù client không đọc được sự kiện. |
| Lưu lượt ở mức 2 người | SQLite có 1 trận, 1 lượt, 1 đáp án, 2 score_transfers và 1 game log; `matches.status` vẫn là `ACTIVE`, 0 match_players. |
| So sánh ở mức trung gian | Lượt tăng tải nhanh trước đó khởi đấu với 56 client thực sự vào trận. Cả 56 nhận ROUND_RESULT nhưng không nhận SCORE_UPDATED hợp lệ. |

Chấm điểm, loại và đổi vai theo các nhánh cũ có kiểm thử mức hàm. Các kết quả live dừng ở lượt chính thức đầu tiên. Ca hai người đi tới nhánh kết quả dự kiến kết thúc, nhưng kết quả cuối cùng chưa được công bố và trạng thái DB chưa chốt. Ca 100 người không đạt nghiệm thu trận hoàn chỉnh.

Sau đợt 100, server về 2 thread, 7 FD và 0 kết nối, RSS snapshot 7.248 KiB. Kiểm tra sau khi dừng xác nhận không còn tiến trình trỏ đến binary test, không còn cổng test lắng nghe. `PRAGMA integrity_check` trả `ok` cho DB probe, trận hai người và tải 100; manifest vẫn khớp. Kết thúc kiểm tra lúc 02:49 ngày 02/12/2026 (UTC+7).

## Lỗi, khoảng cách luật và kế hoạch 09–16

| Mức | Phát hiện baseline | Bằng chứng / nơi xử lý |
| --- | --- | --- |
| P1 | JOIN thành công nhưng không phát LOBBY_UPDATED sau join | E2E tái hiện, 0/N ở mọi mức tải. [main.c](../vb/src/server/main.c#L578), Prompt 09. |
| P1 | Thiếu sự kiện kết thúc và trạng thái kết quả SQLite chưa chốt ở trận hai người | Hai client nhận ROUND_RESULT và SCORE_UPDATED, nhưng không thấy GAME_FINISHED; bảng matches còn ACTIVE. [main.c](../vb/src/server/main.c#L267) và [match.c](../vb/src/common/match.c#L1075), đề xuất Prompt 13–14. |
| P1 | Không nhận được SCORE_UPDATED hợp lệ ở 56 người; ở 100 người mất cả hai bản tin kết quả | Đường broadcast dùng bộ đệm 4.096 byte và bỏ qua mã trả về hàm dựng. [main.c](../vb/src/server/main.c#L408), đề xuất Prompt 12 và 16. |
| P1 | Server có đường ghi session token vào log đăng nhập/đăng xuất | Phát hiện qua đọc source, [main.c](../vb/src/server/main.c#L532). Đã lọc 650 lượt xuất hiện theo mẫu session trong log chứng cứ và xác minh không còn mẫu này. Đề xuất xử lý cùng đợt phiên. |
| P2 | Phiên bản giao thức CLI cũ và thiếu bước sau lượt | CLI gửi PING, server phản hồi JSON lỗi. Các runner Python nói đúng JSON-line. Đề xuất cập nhật theo công việc CLI/protocol. |
| P3 | Tăng tải ngay sau khi đóng cả lô có thể gặp worker chưa thoát | Lượt đối chứng đợi thread/FD trở về nền và đạt đủ 100. Giữ kiểm tra drain khi so sánh tải và đo riêng churn. |
| P0 | Không phát hiện lỗi không build được, crash hoặc mất dữ liệu nghiêm trọng trong các ca đã chạy | Không ngoại suy ngoài môi trường và thời lượng đã đo. |

| Điều khoản | Hành vi cũ / bằng chứng | Hành vi V1.3 | Ảnh hưởng / đề xuất |
| --- | --- | --- | --- |
| §2–3, D04–D06 | Giới hạn một trận và quyền host có nền; START_GAME trực tiếp, chưa Ready | Một phòng 2–100, toàn phòng Ready, đếm ngược 10 giây và kiểm tra lại | Cao, Prompt 09. [main.c](../vb/src/server/main.c#L616) |
| §4 | Chọn MAIN và broadcast có hoạt động. Đọc code thấy fallback khi không ai đúng | Hỏi câu hợp lệ tiếp theo; lựa chọn theo thứ tự hợp lệ tại server | Cao, đề xuất Prompt 10. [match.c](../vb/src/common/match.c#L352) |
| §5, §11 | Server chấm ~61 giây ở ca hai người; SUB/MAIN 30/60 giây và 10 điểm ban đầu trong code | SUB/MAIN 15/30 giây, điểm ban đầu 0 và quy trình chốt theo luật | Cao, đề xuất Prompt 11–12. [match.h](../vb/include/match.h#L8) |
| §6–10 | Test mức hàm bao phủ các nhánh đúng/sai cũ; vòng live không chứng minh chuyển lượt/MAIN hoặc bỏ qua | Thưởng/phân phối theo luật, bỏ qua, loại và chu kỳ 20 lượt theo MAIN | Cao, đề xuất Prompt 12–13. [match.c](../vb/src/common/match.c#L711) |
| §15–17, D01–D03 | Câu hỏi dự phòng, lưu lịch sử lượt nhưng thiếu chốt kết quả quan sát được và BXH tổng | Phân biệt hết câu hỏi với lỗi kỹ thuật; ghi điểm mang về, BXH trận và BXH tổng đơn nhất | Cao, đề xuất Prompt 13–14. [main.c](../vb/src/server/main.c#L367) |
| §12–14, §18 | Probe xác nhận socket mới có thể đăng nhập lại; ngắt kết nối vô hiệu hóa session theo code cũ | Khôi phục đúng phiên/trạng thái khi đủ điều kiện, kiểm tra quyền nhận trong mỗi pha | Cao, đề xuất Prompt 15. [main.c](../vb/src/server/main.c#L826) |

Prompt 16 đề xuất xác minh hồi quy C/CLI/TCP/SQLite, tải 2–100 người, client 101, broadcast tối đa và một trận hoàn chỉnh; đây là thứ tự đề xuất sau Prompt 09, không phải kết quả triển khai. Các quyết định còn mở về chủ phòng rời, biến động lúc đếm ngược và trận hủy/lỗi vẫn theo [DECISIONS.md](DECISIONS.md).

**Chưa nghiệm thu:** trạng thái reconnect trong trận, Ready và đếm ngược V1.3, quyền bỏ qua live, đổi MAIN và chuyển nhiều lượt live, xử lý hết ngân hàng câu hỏi, BXH trận/tổng V1.3, trận 100 người hoàn chỉnh, soak test, race/leak sanitizer và hiệu năng ngoài loopback. Không có bài test Frontend/Gateway ở giai đoạn baseline.

## Bằng chứng và phạm vi thay đổi

Bằng chứng lưu trên Ubuntu tại `/home/van/LTM-Arena100-baseline/evidence/`, gồm log build, từng binary, Auth/Lobby/Stress E2E, probe, tải và ca kết thúc. Không chuyển DB thử nghiệm, token, private key hoặc log thô vào Git. File `manifest.sha256` nằm ở gốc thư mục baseline. Bản sao được giữ riêng để đối chiếu. Các tiến trình test được dừng theo PID do runner tạo. Không sửa gameplay, engine, schema chính thức, cấu hình Ubuntu, môi trường SSH, Frontend hoặc Gateway.

Git trước test có các thay đổi chưa commit đã nêu ở đầu báo cáo. Đợt này chỉ cập nhật báo cáo, tiến độ, audit và kế hoạch. Không commit hoặc push.
