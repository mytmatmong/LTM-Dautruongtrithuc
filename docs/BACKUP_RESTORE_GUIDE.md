# Sao lưu và phục hồi SQLite

## Sao lưu

```bash
root=/home/van/LTM-Arena100
python3 "$root/deploy/database.py" inspect "$root/runtime/arena100.db"
python3 "$root/deploy/database.py" backup "$root/runtime/arena100.db" "$root/runtime/backups"
```

Lệnh backup dùng SQLite online backup API. SQLite đọc nhất quán cả trang đã commit trong WAL. Mỗi backup có timestamp UTC, SHA-256, kiểm tra `integrity_check` và `foreign_key_check`. Log chỉ chứa số hàng và metadata. File lưu có quyền riêng. Giữ backup và checksum cùng nơi, hạn chế người đọc vì DB có thông tin tài khoản và câu hỏi.

## Phục hồi kiểm tra trên Ubuntu

Tạo thư mục con mới trong thư mục QA `~/LTM-Arena100-p24/`. Ví dụ dùng đường dẫn backup cụ thể đã được lệnh trên in ra.

```bash
qa=$(mktemp -d "$HOME/LTM-Arena100-p24/restore.XXXXXXXX")
python3 "$root/deploy/database.py" restore-qa "$backup" "$qa/restored.db"
python3 "$root/deploy/database.py" inspect "$qa/restored.db"
```

Lệnh `restore-qa` kiểm checksum, kiểm SQLite trên bản sao, giữ nguyên file đích nếu đã có và từ chối đích ngoài thư mục QA thuộc home. Đối chiếu schema, tài khoản, câu hỏi, kết quả và BXH qua C dùng cổng QA.

Phục hồi vận hành cần người phụ trách xác nhận đường dẫn, cửa sổ bảo trì và phiên bản schema. Dừng hệ thống, tạo backup nhất quán của DB đang dùng, thử bản phục hồi trong QA, rồi bàn giao hai đường dẫn cùng checksum cho người phụ trách đổi file. Giữ bản vận hành cũ để quay lui và diễn tập start/health trước khi mở chơi. Script hiện chỉ tự động phục hồi vào file QA mới.
