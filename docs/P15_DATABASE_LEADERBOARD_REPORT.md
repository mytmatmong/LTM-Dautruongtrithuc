# Prompt 15 — SQLite, lịch sử và bảng xếp hạng tổng

Kiểm thử trên Ubuntu qua SSH key và BatchMode ngày 02/12/2026. SCP chuyển source tới thư mục chạy riêng dưới `/home/van/LTM-Arena100-p15`. DB và port của mỗi ca tách riêng.

## Triển khai

- `vb/src/server/db.c` quản lý schema v2 bằng hai bước migration trong một transaction. Các bảng cũ, tài khoản và điểm legacy giữ nguyên. Server ghi thời điểm bắt đầu và roster tại lúc countdown hợp lệ, ghi việc chọn MAIN và giữ snapshot lượt cho truy vấn diễn biến cá nhân.
- `db_finish_match` giữ giao dịch chốt trận của Prompt 13. Chỉ xuất bản sau commit. SQLite dùng khóa chính theo trận và theo trận/người để ngăn kết quả lặp. Trận lỗi có log kỹ thuật khi DB còn ghi được. Trận `ACTIVE` sau restart giữ dữ liệu chờ chính sách O03.
- `db_read_page` lọc `FINISHED` và `rules_version=13`, chỉ trả chi tiết nếu tài khoản có kết quả cá nhân trong trận. BXH tổng bằng `SUM(bring_home)` theo D03. Hạng bằng 1 cộng số người có tổng cao hơn. Hàng bằng điểm đồng hạng qua mọi trang. Chỉ hiển thị tổng dương. Chưa áp dụng quy đổi/thêm điểm từ trận legacy.
- `history_request` trong `vb/src/server/main.c` xác thực token gắn với socket, bỏ qua user ID tự khai, giới hạn trang và phát JSON-line qua FIFO. `vb/src/client/main.c` có `history`, `matchdetail`, `leaderboard`. Chi tiết lượt trả diễn biến điểm của chính tài khoản, giữ ngân hàng câu hỏi và lựa chọn đáp án ngoài API.
- `auth_generate_session_token` dùng 16 byte từ RNG hệ điều hành. Dạng wire giữ `sess_` và 32 ký tự hex. SQLite giữ UNIQUE qua khóa chính của token. `db_session_create` cập nhật phiên cũ và chèn phiên mới trong một transaction. Khi sinh token lỗi, server trả lỗi đăng nhập trước khi mở transaction. Khi insert lỗi, rollback giữ phiên đang dùng. Cleanup chỉ thu hồi token của route đóng như Prompt 14.

[Schema và index](DATABASE_SCHEMA.md) · [Giao thức](../PROTOCOL.md#8-lịch-sử-thi-đấu-và-bảng-xếp-hạng-tổng).

## Kết quả Ubuntu

- Clean build và 7 nhóm unit C trả mã 0. ASan/UBSan cho `test_db` trả mã 0. Unit test ép trùng khóa token đã xác nhận phiên mới hợp lệ vẫn tồn tại sau lỗi và cleanup token cũ.
- Auth, Lobby V1.3, hồi quy cấu trúc frame/broadcast, reconnect/chat với MAIN kế nhiệm và CLI chạy qua. Hồi quy reconnect ở 100 client có 11 lần thành công, 4 lần bị từ chối đúng quyền và hoàn thành trận. CLI đã gửi lịch sử, chi tiết và BXH với tham số trang trên TCP.
- Migration chạy trên bản sao tạo từ binary Prompt 14. Giữ hai tài khoản, trận V1.3, điểm legacy 1.200 units và trận `ACTIVE` cũ. Bản sao cố tình xung đột index rollback về version 0. Bản sao hợp lệ lên version 2 và đăng nhập lại được ở hai lần khởi động liên tiếp, không trùng token quan sát được. `integrity_check` trả `ok` và `foreign_key_check` rỗng.
- Ba trận gameplay thật trên cùng tiến trình cho hai tài khoản đồng hạng nhất. Một tài khoản ngoài trận đọc 713 mẫu BXH trong lúc các trận chạy và chỉ thấy các trạng thái đã commit. Trận thứ tư bị ép lỗi bằng trigger trong giao dịch chốt, giữ BXH trước đó và không có hàng placement trận lỗi. Restart rồi LOGIN lại giữ đúng lịch sử, quyền truy cập và BXH.
- Trận TCP 100 người hoàn tất sau hai lượt. SQLite có 100 kết quả cá nhân. Từng tài khoản truy vấn được lịch sử đã chốt, người còn quyền nhận `GAME_FINISHED` và BXH khớp SQLite. Restart và đăng nhập lại cả 100 tài khoản vẫn đọc được dữ liệu cũ.

### Tải truy vấn SQLite

Fixture 100 tài khoản, 100 trận và 10.000 kết quả cá nhân. Hai đợt truy vấn nhả đồng thời 100 client qua barrier, một đợt BXH và một đợt lịch sử. Trong khi một writer giữ giao dịch WAL chưa commit, cả 100 client vẫn đọc đúng dữ liệu đã commit. Trận ACTIVE, lỗi và dữ liệu luật 12 không góp điểm. Tổng lớn nhất 5 tỷ điểm và hạng giữ đúng giữa các trang.

| Truy vấn | p50 | p95 | Max |
| --- | ---: | ---: | ---: |
| BXH tổng | 648,13 ms | 1.208,47 ms | 1.255,90 ms |
| Lịch sử cá nhân | 29,00 ms | 62,32 ms | 90,18 ms |

CPU trung bình cửa sổ đo 80,3%, RSS 30.648 KiB, 103 thread và 107 FD. DB chính 122.880 byte, WAL 3.967.592 byte tại thời điểm đo. Frame truy vấn lớn nhất 2.399 byte. Không quan sát `SQLITE_BUSY`, JSON bị cắt hay mất LF trong ca này. `EXPLAIN QUERY PLAN` xác nhận SQLite dùng covering index `idx_placements_user_match` cho tra cứu theo tài khoản. Mỗi request tính tổng trực tiếp, nên BXH là phần cần theo dõi khi tăng tần suất hoặc quy mô dữ liệu ở Prompt 16.

## Git

Nhánh `develop/arena100-v1.2`. `git status` có 30 mục sửa và 17 mục chưa theo dõi. `git diff --stat` có 30 file đã theo dõi, 4.014 dòng thêm và 2.066 dòng bỏ, gồm công việc chưa commit từ các đợt trước. Tài liệu và test mới chưa theo dõi nằm ngoài thống kê diff. `git diff --check` sạch.

## Giới hạn

O01–O03 và chính sách tính trận legacy còn mở. Số đo là loopback Ubuntu. Chưa chạy native Windows. Nhánh thử nghiệm Windows vẫn có cơ chế mật khẩu cũ riêng, phạm vi xác thực thực tế của đợt này là Ubuntu. Prompt 16 tiếp tục kiểm thử ổn định dài hạn và tải truy vấn lớn hơn.
