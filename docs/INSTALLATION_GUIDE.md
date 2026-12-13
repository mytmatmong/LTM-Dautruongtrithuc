# Cài đặt Arena100 V1.3

Windows chạy Node.js 22.12 trở lên, npm, OpenSSH, tar và PowerShell. Ubuntu VirtualBox chạy GCC, Make, Python 3.11 trở lên và SQLite 3.38 trở lên có JSON. Cần `libsqlite3-dev`, `libcrypt-dev`, `sqlite3`, `iproute2` và `flock`. Thiết lập adapter Host-Only và xác nhận SSH key từ Windows trước khi chuyển source. [Mạng và địa chỉ mặc định](FINAL_DEPLOYMENT_GUIDE.md)

## Chạy QA từ source ZIP

Giải nén ZIP vào thư mục mới trên Windows. Chuyển thư mục `vb/` của bản giải nén sang một thư mục mới của tài khoản QA trên Ubuntu. Các lệnh Ubuntu bên dưới chạy từ thư mục QA chứa `vb/`. Chọn các cổng rảnh và đường dẫn DB mới. Ví dụ dùng TCP 44025, WS 33727 và Web 34727.

```bash
make -C vb clean
make -C vb all
python3 vb/scripts/validate_questions.py --input vb/data/questions.example.json
test ! -e "$PWD/arena100-qa.db"
vb/bin/server 44025 "$PWD/arena100-qa.db" 192.168.56.102
```

Để terminal C mở. Trong phiên SSH thứ hai vào cùng thư mục, nhập hai câu mẫu vào SQLite do C vừa tạo. Lệnh `--dry-run` đối chiếu dữ liệu trước khi nhập.

```bash
python3 vb/scripts/import_questions.py --input vb/data/questions.example.json --db arena100-qa.db --dry-run
python3 vb/scripts/import_questions.py --input vb/data/questions.example.json --db arena100-qa.db
```

Trên Windows, dùng đúng bản giải nén.

```powershell
Push-Location gateway
npm.cmd ci
npm.cmd run build
npm.cmd test
Pop-Location

Push-Location frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
$env:VITE_WS_URL = 'ws://127.0.0.1:33727/ws'
npm.cmd run build
Pop-Location

./scripts/system.ps1 start-gateway -TcpPort 44025 -GatewayPort 33727 -WebPort 34727
./scripts/system.ps1 start-frontend -TcpPort 44025 -GatewayPort 33727 -WebPort 34727
```

Mở `http://127.0.0.1:34727` ở hai cửa sổ trình duyệt. Dùng hai tài khoản QA. Cả hai JOIN và Ready. Chủ phòng START, trả lời đúng câu chọn MAIN trước. MAIN trả lời đúng câu lượt 1, SUB trả lời sai. Xem kết quả, lịch sử và BXH. Câu mẫu có thể tra trong `vb/data/questions.example.json`. [Thao tác chơi](USER_GUIDE.md)

Sau khi chốt trận, đóng các tab. Từ bản giải nén Windows, tạo hai file yêu cầu dừng của chính instance QA.

```powershell
New-Item -ItemType File -Path build/managed/33727-34727/frontend.stop,build/managed/33727-34727/gateway.stop -Force
```

Đợi hai log báo `event=stopped`, sau đó Ctrl+C trong terminal chạy C QA. Kiểm tra SQLite bằng `sqlite3 arena100-qa.db "PRAGMA integrity_check; PRAGMA foreign_key_check;"`. Hai câu mẫu chỉ phục vụ smoke. Nghiệm thu bộ chính thức có bằng chứng riêng. [Ma trận](FINAL_SYSTEM_TEST_REPORT.md)

## Cài dữ liệu chính thức và triển khai vận hành

Đặt file chính thức được cấp ở `vb/data/questions.json`. Xác nhận SHA-256 `67f31461d803ccd77ce119096880ea5494bf324febb35fc25b1c3829d07d3667`. Với một DB QA mới, chọn `--official` cho validator và importer. Với máy vận hành, làm theo quy trình chuyển file riêng, `prepare` lần đầu và backup ở hướng dẫn triển khai. Lệnh `deploy-backend.ps1` cần Git checkout ở nhánh được chỉ định. [Triển khai vận hành](FINAL_DEPLOYMENT_GUIDE.md) · [Quy trình dữ liệu](QUESTION_BANK.md)
