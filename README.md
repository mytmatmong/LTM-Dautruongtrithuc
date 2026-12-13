# Đấu trường 100 · Arena100 V1.3

Web game 2D cho đồ án Lập trình mạng IT4062. Một phòng phục vụ từ 2 đến 100 người chơi. Máy chủ chọn MAIN, điều phối lượt, tính điểm và lưu kết quả. Người chơi truy cập qua trình duyệt hoặc CLI C để kiểm thử TCP.

## Kiến trúc

Windows chạy React/TypeScript/Vite và Node.js WebSocket Gateway. Ubuntu VirtualBox chạy C Server với pthread, mutex và SQLite. Gateway chuyển mỗi WebSocket sang một kết nối TCP, dùng JSON UTF-8 phân khung LF. Toàn bộ trạng thái và luật do C Server quyết định. [Kiến trúc](docs/ARCHITECTURE.md) · [Giao thức](PROTOCOL.md) · [Luật V1.3](docs/GAME_RULES.md)

| Thành phần | Địa chỉ mặc định |
| --- | --- |
| C Server trên Ubuntu Host-Only | `192.168.56.102:8080` |
| Gateway Windows | `127.0.0.1:3001/ws` |
| Web Windows | `http://127.0.0.1:5173` |
| SQLite vận hành | `/home/van/LTM-Arena100/runtime/arena100.db` |

| Thư mục | Nội dung |
| --- | --- |
| `vb/` | C Server, CLI Client, header, Makefile, test và ngân hàng ví dụ |
| `gateway/` | Cầu nối WebSocket–TCP |
| `frontend/` | Giao diện người chơi |
| `scripts/` | Triển khai, khởi động, health, dừng và sao lưu toàn hệ thống |
| `vb/scripts/` | Validate và import ngân hàng câu hỏi |
| `docs/` | Tài liệu luật, kiến trúc, vận hành và nghiệm thu |

## Cài đặt lần đầu

Windows cần PowerShell, OpenSSH, tar và Node.js 22.12 trở lên cùng npm. Ubuntu cần GCC, Make, Python 3.11 trở lên, SQLite 3.38 trở lên, `libsqlite3-dev`, `libcrypt-dev`, `iproute2` và `flock`. Thiết lập mạng Host-Only và SSH key, sau đó kiểm tra kết nối.

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes van@192.168.56.102
```

Build C từ thư mục gốc của bản sao trên Ubuntu.

```bash
make -C vb clean
make -C vb all
```

Trên Windows, cài dependency theo lockfile và đặt URL Gateway lúc build frontend. Có thể xem cấu hình tại `gateway/.env.example` và `frontend/.env.example`.

```powershell
Push-Location gateway
npm.cmd ci
npm.cmd run build
Pop-Location

Push-Location frontend
npm.cmd ci
$env:VITE_WS_URL = 'ws://127.0.0.1:3001/ws'
npm.cmd run build
Pop-Location
```

## SQLite và ngân hàng câu hỏi

C Server tạo schema khi chạy với đường dẫn DB mới. Bản source cung cấp hai câu mẫu để kiểm tra luồng hai người. Ngân hàng chính thức 1.000 câu là dữ liệu riêng. Đặt file được phép sử dụng ở `vb/data/questions.json` và dùng validator/importer theo hướng dẫn. [Khởi tạo SQLite và import](docs/INSTALLATION_GUIDE.md) · [Ngân hàng câu hỏi](docs/QUESTION_BANK.md)

## Triển khai và vận hành

Từ Git checkout trên nhánh `develop/arena100-v1.3`, chạy `./scripts/deploy-backend.ps1 -DryRun` để xem đầu vào. Cài lần đầu với ngân hàng riêng đã được duyệt dùng `./scripts/deploy-backend.ps1 -InstallBank` rồi chạy `prepare` trên Ubuntu. Khi cập nhật DB đã có, kiểm tra idle, backup, dừng phiên cũ và chạy deploy với tùy chọn mặc định. [Triển khai, backup và rollback](docs/FINAL_DEPLOYMENT_GUIDE.md)

```powershell
./scripts/system.ps1 start
./scripts/system.ps1 health
```

Health kiểm tra SSH, SQLite, TCP, HTTP và phản hồi nghiệp vụ qua WebSocket. Sau khi chốt trận và đóng tab/CLI, dùng `./scripts/system.ps1 stop`. Đóng VM sau khi các dịch vụ dừng. [Runbook](docs/OPERATION_RUNBOOK.md) · [Backup và restore](docs/BACKUP_RESTORE_GUIDE.md)

Để chạy bản source giải nén trên DB mới bằng hai câu mẫu, dùng các lệnh QA riêng trong hướng dẫn cài đặt. [Chạy từ ZIP](docs/INSTALLATION_GUIDE.md#chạy-qa-từ-source-zip)

## Chơi và kiểm thử

Mở Web, đăng ký, đăng nhập và vào phòng chờ. Tất cả người chơi chọn Ready, sau đó chủ phòng bắt đầu. Trả lời câu chọn MAIN rồi chơi theo vai hiển thị. Bảng xếp hạng và lịch sử đọc kết quả đã chốt từ SQLite. [Hướng dẫn chơi và reconnect](docs/USER_GUIDE.md)

Chạy `make -C vb test` và các runner C với DB QA. Gateway có `npm.cmd test`. Frontend có `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build` và Playwright theo fixture. [Kế hoạch kiểm thử](docs/TEST_PLAN.md) · [Ma trận nghiệm thu](docs/FINAL_SYSTEM_TEST_REPORT.md)

### CLI phòng chờ

Trên Ubuntu, chạy `vb/bin/client 192.168.56.102 44025 --interactive` khi C QA dùng cổng 44025. Gửi JSON `REGISTER` hoặc `LOGIN` với tài khoản QA. Dùng `join`, `roster`, `ready`, `start`, `answer A`, `skip`, `resume ID`, `history` hoặc `quit` theo pha. [Chi tiết giao thức](PROTOCOL.md)

## Phạm vi đã nghiệm thu và giới hạn

Đã nghiệm thu 100 người chơi WebSocket và 25 Chromium độc lập hoàn thành trận. Soak 30 phút qua Gateway Ubuntu đạt. Soak Windows–Ubuntu đạt 652,34 giây với 13 trận, 1.300 kết quả cá nhân và 5 reconnect. Người dùng chấp nhận chốt đồ án với bốn ngưỡng hiệu năng còn FAIL. Silent-slot O05 và ca mất mạng L3 còn BLOCKED. Hệ thống dùng WS nội bộ và TLS/WSS chưa triển khai. Mức 7,3/8 là tự đánh giá kỹ thuật. [Giới hạn](docs/KNOWN_LIMITATIONS.md) · [Barem](docs/FINAL_RUBRIC_EVALUATION.md) · [Bàn giao](docs/FINAL_PROJECT_SUMMARY.md)
