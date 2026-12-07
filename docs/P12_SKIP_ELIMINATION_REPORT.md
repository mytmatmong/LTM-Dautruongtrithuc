# Prompt 12 — Bỏ qua, loại và chuyển MAIN

Kiểm thử ngày 02/12/2026 trên Ubuntu qua SSH key và BatchMode. SCP chuyển source sang thư mục chạy riêng dưới `/home/van/LTM-Arena100-p12`. Mỗi ca có cổng và DB thử nghiệm riêng.

## Hành vi

Prompt 11 chỉ chấm MAIN đúng hoặc sai và dừng sau công bố. Prompt 12 cấp một quyền bỏ qua khi chọn MAIN và chuyển vai. `match_submit_skip` kiểm tra người chơi, deadline, lượt và lần xác nhận. Một worker phục vụ route của mỗi thành viên. Frame đáp án và bỏ qua qua cùng điểm ghi thứ tự và xử lý theo thứ tự nhận, vì vậy chỉ thao tác hợp lệ đến trước được nhận. ACK bỏ qua giữ chỗ cho hành động và khóa đáp án. Giao dịch thành công mới trừ quyền chính thức. Lượt mới trong cùng chu kỳ giữ số quyền còn lại.

Khi bỏ qua, D = floor(P/2), Q = D + 10 × W, MAIN còn P − D. Với C > 0, mỗi SUB đúng nhận thêm 10 + floor(Q/C), phần dư Q mod C bị bỏ. Với C = 0, không chia và bàn giao MAIN là ứng viên thắng. Công thức MAIN đúng/sai tiếp tục dùng bộ tính điểm Prompt 11.

SUB sai hoặc timeout bị loại. MAIN sai hoặc timeout cũng bị loại. Người bị loại mang về 0, còn lịch sử giữ điểm trước lượt và điểm sau lượt. Kết quả và bảng điểm đến cả người vừa bị loại. Họ nhận `PLAYER_ELIMINATED`, rồi `RETURN_HOME` sau 5 giây. Server giữ phiên đăng nhập, từ chối đáp án và bỏ qua, giới hạn nhận sự kiện theo quyền thi. Pha chọn MAIN ban đầu không loại người chơi.

Khi MAIN sai, bộ tính điểm chọn SUB đúng có reception sequence nhỏ nhất. Sau pha kết quả, server trao vai cho đúng một người, giữ số thứ tự và điểm, cấp một lượt bỏ qua và tăng generation MAIN. Theo §8.3, khi có ít nhất hai SUB đúng, MAIN mới được công bố thêm 5 giây. Theo §8.4, một SUB đúng duy nhất nhận vai và đi thẳng vào điểm bàn giao ứng viên thắng sau pha công bố kết quả lượt. Khi không SUB nào đúng và MAIN sai, bàn giao nhánh không người thắng.

```text
ROUND_ACTIVE → ROUND_EVALUATING → ROUND_ANNOUNCING (5 giây)
  → ANNOUNCING_SUCCESSOR (5 giây nếu còn nhiều SUB đúng)
  → ROUND_HANDOFF
```

SQLite lưu điểm, đáp án và JSON snapshot trạng thái cùng giao dịch hiện có, bao gồm MAIN kế nhiệm dự kiến và số quyền bỏ qua. Schema và bản ghi cũ giữ nguyên. Khi rollback, không áp dụng điểm, loại, chuyển vai hay quyền bỏ qua vào trạng thái chính thức. Server phát lỗi và dừng kỹ thuật. O01–O03 vẫn chờ quyết định.

## File chính

- `vb/include/match.h`, `vb/src/common/match.c` có `match_submit_skip`, `match_evaluate_round_pure`, `match_finish_round_announcement` và `match_finish_successor_announcement`.
- `vb/src/server/main.c`, `vb/include/auth_msg.h`, `vb/src/common/auth_msg.c` xử lý request, giao dịch, danh sách nhận và thông báo. `vb/src/client/main.c` có lệnh `skip`.
- `vb/tests/test_lobby.c`, `vb/tests/test_network_broadcast.py`, `vb/tests/test_e2e_selection_cli.py` có fixture S01–S07 và kiểm tra TCP qua các nhánh.

## Kiểm thử Ubuntu

- Clean build và 7 nhóm unit C trả mã 0. ASan/UBSan cho `test_lobby` trả mã 0.
- Auth, Lobby, Lobby V1.3 và chọn MAIN qua. CLI xác nhận quyền ban đầu bằng 1, gửi lệnh `skip` và nhận ACK quyền còn 0.
- Timeout vai chính/phụ, bỏ qua khi tất cả SUB sai, chỉ còn một SUB đúng và tranh chấp đáp án/bỏ qua được kiểm tra qua TCP hoặc fixture. Test unit cho cả P lẻ và P chẵn, phần dư, không chia cho 0, không tái cấp quyền cùng chu kỳ và callback generation cũ.
- Ba ca lỗi SQLite làm lỗi ghi log sau khi giao dịch đã thử ghi lượt, đáp án và điểm. Cả ba nhận `ROUND_FINALIZATION_FAILED` và không còn bản ghi lượt hoặc đáp án sau rollback.

Tại các mức 2, 10, 25, 50 và 75 người, mọi client nhận đủ kết quả và bảng điểm. Các ca hai và ba người kiểm tra riêng thắng chờ chốt, không có người thắng, cơ chế kế nhiệm một SUB, và không cho người bị loại tiếp tục gửi hành động. Fixture lượt kế tiếp kiểm tra danh sách route nhận câu mới.

| Ca 100 người | Đáp án hợp lệ | Bị loại | Còn thi | Kết quả điểm và vai |
| --- | ---: | ---: | ---: | --- |
| MAIN đúng | 100 | 2 | 98 | MAIN có 30 điểm và giữ quyền bỏ qua. 97 SUB đúng nhận 10 điểm. |
| MAIN sai | 100 | 3 | 97 | Quỹ 20, dư 20 bỏ. SUB đúng sớm nhất nhận vai MAIN với 10 điểm và một quyền bỏ qua. |
| MAIN bỏ qua | 99 và một skip | 2 | 98 | Quỹ 20, dư 20 bỏ. MAIN giữ vai, 0 điểm và 0 quyền bỏ qua. 97 SUB đúng nhận 10 điểm. |

Ba ca đều nhận `ROUND_RESULT` và `SCORE_UPDATED` đủ 100/100. Số đáp án và điểm khớp SQLite, JSON kết quả trùng snapshot trong log, đúng một lượt đã ghi. Người bị loại nhận thông báo riêng và server từ chối yêu cầu thi sau đó, phiên vẫn hợp lệ. Không quan sát JSON lỗi, thiếu LF, crash hoặc deadlock. Công bố lượt đo được 5.054,50–5.100,06 ms. Kích thước frame lớn nhất 13.737 byte. CPU trung bình đến mốc JOIN 42,8–50,2%, RSS 21.500–22.120 KiB. Thread và FD từ 103/107 về 3/7 sau đóng kết nối. Chưa đo độ sâu FIFO. Các ca 100 người trong bộ nghiệm thu chạy tuần tự với nhau, có suite độc lập dùng cùng VM.

## Ranh giới nghiệm thu

Server chạy một lượt thật và bàn giao trạng thái. Fixture C mở lượt kế tiếp có kiểm soát để kiểm tra quyền bỏ qua cùng chu kỳ và người đã bị loại. Điều phối nhiều lượt, reset bộ đếm chu kỳ, `GAME_FINISHED`, xếp hạng và chốt điểm mang về chung cuộc thuộc Prompt 13. Reconnect và lưu trữ vòng đời đầy đủ thuộc Prompt 14–15.

## Git

Nhánh `develop/arena100-v1.2`, HEAD `44a0d94`. `git status` có 27 mục sửa và 14 mục chưa theo dõi. `git diff --stat` ghi 27 file đã theo dõi, thêm 2.854 dòng và bỏ 1.925 dòng, gồm cả thay đổi chưa commit từ các giai đoạn trước. Tài liệu mới nằm trong `docs/` chưa theo dõi. `git diff --check` sạch.
