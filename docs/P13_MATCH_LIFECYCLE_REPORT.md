# Prompt 13 — Chu kỳ MAIN và vòng đời trận V1.3

Kiểm thử trên Ubuntu qua SSH key và BatchMode ngày 02/12/2026. Source được chuyển bằng SCP vào thư mục chạy riêng dưới `/home/van/LTM-Arena100-p13`. Các ca dùng SQLite tạm, cổng riêng và thời lượng production.

## State machine và điểm chung cuộc

Prompt 12 dừng ở `ROUND_HANDOFF`. Prompt 13 dùng timer hiện có để chuyển từ handoff sang `STARTING_ROUND` hoặc `FINISHING`. Công bố kết quả lượt kéo dài 5 giây. Nếu cần công bố MAIN kế nhiệm cho chu kỳ tiếp, server đợi thêm 5 giây. Mỗi lần mở lượt tạo ID mới và deadline MAIN/SUB 30/15 giây. Bộ đếm tổng và bộ đếm chu kỳ chỉ tăng khi áp dụng kết quả đã commit. MAIN mới reset chu kỳ về 0, giữ tổng lượt, điểm, số thứ tự và nhận một quyền bỏ qua.

Cursor ngân hàng tăng theo ID câu hợp lệ đã dùng, dùng chung cho pha chọn và gameplay. Hết câu hợp lệ kết thúc theo D01/D02 với điểm hiện có của người còn thi và 0 cho người bị loại. Lỗi SQLite hoặc câu không hợp lệ không làm phát sinh kết quả hợp lệ.

| Lý do | Quyết định |
| --- | --- |
| `MAIN_CORRECT_LAST_SUB`, `MAIN_SKIPPED_LAST_SUB` | MAIN thắng và mang về điểm sau lượt. |
| `SOLE_CORRECT_SUB` | SUB duy nhất trả lời đúng nhận vai MAIN và thắng, nhận điểm sau phân phối. |
| `ALL_WRONG` | Không có người thắng, tất cả mang về 0. Người vừa bị loại nhận thông báo ngắn trước khi về trang chủ. |
| `MAIN_CYCLE_COMPLETED` | MAIN còn quyền sau 20 lượt và còn SUB đúng. Người còn thi mang về điểm hiện có. Luật xếp hạng theo điểm mang về, không chỉ định người thắng gameplay riêng. |
| `QUESTION_BANK_EXHAUSTED` | Áp dụng D01/D02. Không đặt người thắng gameplay. |

Điểm mang về, điểm tích lũy và điểm thay đổi theo lượt là ba giá trị riêng. Xếp hạng bằng 1 cộng số người có điểm mang về cao hơn. Điểm 0 không xuất hiện trên bảng, nhưng được lưu trong kết quả từng người. MAIN sai tại lượt 20 vẫn bị loại. Nếu còn nhiều SUB đúng, người kế nhiệm mở chu kỳ mới và tổng toàn trận có thể vượt 20.

## SQLite, giao thức và phòng mới

Giao dịch kết thúc ghi `match_outcomes`, `match_placements` và cập nhật `matches` với trạng thái `FINISHED`, winner nếu có và thời điểm kết thúc. Khóa chính từ chối kết quả lặp. Hai bảng mới được tạo khi mở DB, giữ nguyên schema và dữ liệu lịch sử cũ. Kết quả từng người gồm cả người đã rời socket và người bị loại.

Server phát `GAME_FINISHED` sau commit cho người còn quyền nhận. Người đã về trang chủ không nhận bảng kết quả chung cuộc qua đường phát trực tiếp. Server đặt phòng về trạng thái trống với match ID tiếp theo và giữ phiên đăng nhập. Khi chốt lỗi, server gửi `MATCH_FINALIZATION_FAILED`, dừng tại trạng thái lỗi và giữ dữ liệu chưa chốt để xử lý theo O03. O01–O03 tiếp tục chờ quyết định. Chính sách khôi phục sau crash/restart chưa thuộc phạm vi.

## Các file chính

- `vb/include/match.h` và `vb/src/common/match.c` giữ trạng thái `FINISHING`, đếm chu kỳ trong `match_apply_evaluation`, đặt lại chu kỳ khi chuyển MAIN và xếp hạng trong `match_final_placements`.
- `vb/src/server/main.c` nối handoff, quản lý cursor câu và dùng `finish_match` để chốt rồi mở lại phòng. `vb/src/server/db.c` và `vb/include/db.h` có `db_finish_match` và hai bảng kết quả.
- `vb/tests/test_match_lifecycle_v13.py` chạy qua TCP thật. `test_lobby.c`, `test_db.c`, `test_network_broadcast.py` kiểm tra logic và hồi quy. CLI hiển thị bản tin JSON qua luồng có sẵn. [Giao thức](../PROTOCOL.md#35-nhóm-kết-thúc-trận--báo-lỗi-hệ-thống).

## Kiểm thử thực tế

- Clean build, 7 nhóm C và ASan/UBSan cho `test_lobby` trả mã 0. Fixture kiểm tra chuyển MAIN ở lượt 19 và 20, chống đếm và ghi trùng, hạng đồng điểm, rollback, trạng thái phòng mới và callback cũ.
- Auth, Lobby, Lobby V1.3, CLI, chọn MAIN và hồi quy mạng/bỏ qua/loại đều đã chạy. Hết câu trong pha chọn chốt 0 lượt. Hết câu sau lượt gameplay giữ điểm và đồng hạng. Lỗi dữ liệu/ngân hàng bị thiếu bảng được báo khác với hết câu hợp lệ.
- Ca lỗi chốt trận ghi thành công một lượt gameplay rồi làm lỗi ghi bảng chung cuộc. Cả giao dịch kết thúc được rollback, không phát `GAME_FINISHED`, trạng thái DB giữ `ACTIVE` chưa chốt để xử lý kỹ thuật theo O03.
- Trận 21 lượt dùng 4 người. MAIN cũ sai ở lượt 20 và bị loại. MAIN mới bắt đầu chu kỳ 1 ở lượt toàn trận 21. SQLite lưu đúng 21 câu gameplay khác nhau và 4 kết quả người chơi.

| Ca TCP | Ban đầu | Lượt chốt | Còn thi lúc kết thúc | Nhận `GAME_FINISHED` |
| --- | ---: | ---: | ---: | ---: |
| MAIN đúng, loại dần SUB | 100 | 2 | 1 | 1 |
| Chuyển MAIN rồi kết thúc | 100 | 2 | 1 | 1 |
| Hoàn thành chu kỳ, MAIN bỏ qua ở lượt 20 | 100 | 20 | 100 | 100 |
| MAIN sai ở lượt 20 rồi mở chu kỳ mới | 4 | 21 | 1 | 1 |

Các mức 2, 10, 25, 50 và 75 cũng kết thúc qua TCP và khớp SQLite. Ở trận chu kỳ 100 người, 99 SUB đồng hạng nhất với 200 điểm mỗi người. MAIN mang về 95 điểm, hạng 100. Mỗi trận 100 người ghi đủ 100 kết quả cá nhân. Frame lớn nhất 14.105 byte. Tại mốc kết thúc khi client còn kết nối, RSS 22.440–23.148 KiB, 103 thread và 107 FD. Số CPU ticks của tiến trình là 349–525 tùy ca. Không quan sát JSON lỗi, frame thiếu LF, crash hay deadlock. Ba ca 100 người chạy tuần tự với nhau, có bộ kiểm thử độc lập dùng chung VM. Chưa đo độ sâu FIFO.

Ba trận liên tiếp trên cùng tiến trình và cùng ba phiên dùng match ID 1, 2, 3. Các lý do lần lượt là MAIN đúng loại hết SUB, MAIN bỏ qua loại hết SUB và tất cả sai. Trận cuối không có người nhận bảng chung cuộc và cả ba nhận thông báo không có người thắng. SQLite `integrity_check` trả `ok`. Ở mốc chốt từng trận, thread/FD giữ 6/10, RSS 5.148–5.168 KiB. Đây là kiểm tra lặp ngắn.

## Phần còn lại

Reconnect, chat, API lịch sử và BXH tổng tiếp tục sau Prompt 13. Lỗi kỹ thuật chưa được coi là kết thúc hợp lệ. Soak test dài hạn và độ trễ từ client ngoài VM chưa được đo.

## Git

Nhánh `develop/arena100-v1.2`. `git status` có 27 mục sửa và 15 mục chưa theo dõi. `git diff --stat` ghi nhận 27 file đã theo dõi, thêm 3.200 dòng và bỏ 1.979 dòng. Thống kê gồm thay đổi chưa commit từ các giai đoạn trước, còn tài liệu và script mới chưa nằm trong diff. `git diff --check` không phát hiện lỗi khoảng trắng.
