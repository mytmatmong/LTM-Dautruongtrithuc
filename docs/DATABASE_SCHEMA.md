# SQLite Arena100

Server đọc `PRAGMA user_version` trong giao dịch `BEGIN IMMEDIATE`. Phiên bản hiện tại là **2**, khác với phiên bản luật 13 ghi trong kết quả.

| Migration | Dữ liệu và ràng buộc |
| --- | --- |
| 0 → 1 | Tạo các bảng cơ sở nếu còn thiếu. DB cũ của Prompt 13–14 dùng `user_version=0` và được giữ lại. |
| 1 → 2 | Thêm `match_outcomes.rules_version`, index lịch sử và log, bảng `match_start_members`, trigger chặn điểm mang về âm. Các dòng `match_outcomes` từ Prompt 13–14 dùng luật 13. |

Server giữ transaction tới khi tất cả migration và cập nhật version thành công. Lỗi làm rollback. DB có version cao hơn bị từ chối. Kiểm thử migration dùng bản sao tạo bằng SQLite Backup API, giữ cả tài khoản cũ, kết quả V1.3 và các dòng lịch sử cũ chưa có phiên bản điểm rõ ràng. Cấu hình vẫn dùng WAL và bật foreign key trên kết nối server, bổ sung busy timeout 1.500 ms.

## Quan hệ và thời điểm ghi

- `users` có username duy nhất và `login_sessions` có token khóa chính. Vòng thay phiên chạy chung transaction. Token mới dùng nguồn ngẫu nhiên hệ điều hành.
- `matches` và `match_start_members` ghi khi countdown hoàn thành. Roster có khóa chính theo match/user và số thứ tự duy nhất mỗi trận. `game_logs` ghi kết quả chọn MAIN. Lỗi kỹ thuật ghi `MATCH_TECHNICAL_FAILURE` nếu DB còn ghi được.
- `questions` chứa câu hỏi nguồn của trận. `rounds` có khóa match/lượt, `answers` có khóa match/lượt/user. Giao dịch lượt ghi điểm thay đổi và snapshot kết quả. Snapshot lưu OUTCOME, MAIN generation, vai, bỏ qua, trạng thái và điểm trước/sau cho truy vấn lịch sử. Fixture câu hỏi chỉ tạo DB thử nghiệm.
- `match_outcomes` có một hàng mỗi trận đã chốt, và `match_placements` có một hàng mỗi tài khoản trong trận. Cùng transaction, `matches.status` chuyển thành `FINISHED`. Các dòng legacy trong `match_players` giữ nguyên đơn vị cũ. Trận `ACTIVE` còn lại sau restart giữ trạng thái và được loại khỏi BXH.

## Truy vấn

Lịch sử dùng `idx_placements_user_match` để tìm kết quả theo tài khoản. Chi tiết lượt dùng khóa chính match/lượt và `idx_game_logs_match_type` để đọc snapshot. Các giá trị truyền từ TCP dùng bind parameter. API chi tiết lượt dùng hàm JSON SQLite, có sẵn mặc định từ SQLite 3.38. BXH lấy `SUM(bring_home)` 64-bit từ kết quả đã chốt, dùng `RANK()` trên tổng giảm dần và phân trang sau. Không có bảng cộng dồn hoặc cache tổng điểm.

## Quan hệ dữ liệu vận hành

```mermaid
erDiagram
    USERS ||--o{ LOGIN_SESSIONS : authenticates
    USERS ||--o{ MATCH_START_MEMBERS : joins
    MATCHES ||--o{ MATCH_START_MEMBERS : contains
    MATCHES ||--o{ ROUNDS : runs
    QUESTIONS o|--o{ ROUNDS : selected_for
    ROUNDS ||--o{ ANSWERS : records
    USERS ||--o{ ANSWERS : submits
    ROUNDS ||--o{ SCORE_TRANSFERS : accounts
    MATCHES ||--o{ GAME_LOGS : records
    MATCHES ||--o| MATCH_OUTCOMES : completes
    MATCHES ||--o{ MATCH_PLACEMENTS : ranks
    USERS ||--o{ MATCH_PLACEMENTS : earns
```

`runtime/arena100.db` tồn tại tách khỏi mỗi release. Nguồn câu hỏi được import vào `questions` bằng một transaction sau dry-run. Lịch sử và kết quả dùng schema hiện hành. [Sao lưu và phục hồi](BACKUP_RESTORE_GUIDE.md)
