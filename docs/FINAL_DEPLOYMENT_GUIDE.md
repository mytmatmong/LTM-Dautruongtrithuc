# Triển khai Arena100 nội bộ

Windows chạy Gateway và React. Ubuntu VirtualBox chạy C Server với SQLite. Windows truy cập C qua IP Host-Only `192.168.56.102`. Gateway và Web chỉ lắng nghe loopback Windows. CLI C cũng có thể nối thẳng C Server.

```mermaid
flowchart LR
  subgraph Windows
    Web["React production build · 127.0.0.1:5173"]
    Gateway["Node WebSocket Gateway · 127.0.0.1:3001"]
    Web <-->|WS /ws| Gateway
  end
  subgraph Ubuntu["Ubuntu VirtualBox · Host-Only"]
    C["C TCP Server · 192.168.56.102:8080"]
    SQLite[("runtime/arena100.db")]
    C <-->|SQL transaction| SQLite
  end
  Gateway <-->|TCP · UTF-8 JSON-LF| C
  CLI["CLI C"] <-->|TCP · UTF-8 JSON-LF| C
```

## Cài lần đầu hoặc cập nhật khi đã đóng phiên chơi

1. Khởi động VM và kiểm tra `ssh -o BatchMode=yes van@192.168.56.102`. Ubuntu cần GCC, Make, Python 3, `libsqlite3-dev`, `libcrypt-dev`, `ss` và `flock`. Windows cần OpenSSH, Node.js phù hợp với cả hai package, npm, tar và PowerShell.
2. Từ thư mục gốc Windows, chạy `./scripts/deploy-backend.ps1 -DryRun -InstallBank` để xem danh sách. Chạy lại bỏ `-DryRun` để triển khai lần đầu. Khi cập nhật mã và giữ nguồn câu hỏi hiện có, bỏ `-InstallBank`.
3. Script gửi mã từ working tree vào staging riêng, kiểm SHA-256 từng file, clean build C/CLI, chạy bảy nhóm unit C và đặt symlink `current` tới release được xác minh. Release đang chạy được giữ cho tới khi dừng theo runbook. Nguồn câu hỏi truyền riêng. SHA-256 bản được duyệt là `67f31461d803ccd77ce119096880ea5494bf324febb35fc25b1c3829d07d3667`.
4. Qua SSH, chạy lệnh `prepare` dưới đây cho lần đầu hoặc khi cần kiểm tra lại import. DB đã có được kiểm tra và backup trước thay đổi. `prepare` cần backend dừng. Khi cập nhật thông thường với schema và ngân hàng đã chuẩn bị, có thể dùng lại DB hiện hữu và chạy `start`.

```bash
root=/home/van/LTM-Arena100
bash "$root/deploy/backend.sh" prepare "$root" 192.168.56.102 8080
```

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
.\scripts\system.ps1 start
.\scripts\system.ps1 health
```

Mở `http://127.0.0.1:5173`. Có thể dùng `start-frontend -Development` cho dev khi đã dừng hoặc dùng cổng khác. Chế độ mặc định phục vụ bundle production bằng Vite preview nội bộ. Nếu dùng SSH tunnel, đổi TCP host sang `127.0.0.1` và forward tới port của backend loopback. Với địa chỉ hiện hành, TCP direct Host-Only đã được xác minh.

## Thư mục

| Đường dẫn Ubuntu | Nội dung |
| --- | --- |
| `/home/van/LTM-Arena100/releases/<SHA-256>` | Source, binary C/CLI, manifest và log build của từng release. |
| `/home/van/LTM-Arena100/current` | Symlink tới release được triển khai. |
| `/home/van/LTM-Arena100/private/questions.json` | File nguồn và checksum chỉ dùng trên máy chủ. |
| `/home/van/LTM-Arena100/runtime/arena100.db` | SQLite vận hành, schema 2, journal WAL khi chạy. |
| `/home/van/LTM-Arena100/runtime/{logs,backups}` | Log và backup có quyền riêng. |
| `/home/van/LTM-Arena100-p24/run.*` | Snapshot, thư mục log và DB riêng của QA. |

Tham số mặc định của Gateway gồm timeout TCP 3.000 ms, payload 65.535 byte, queue 262.144 byte, heartbeat 15 giây, 100 route và 30 yêu cầu/giây. Origin được phép là `http://localhost:5173` và `http://127.0.0.1:5173`. Script đặt cấu hình lúc chạy. File `.env` hiện có được giữ trên đĩa.

[Lệnh vận hành](OPERATION_RUNBOOK.md) · [Sao lưu và phục hồi](BACKUP_RESTORE_GUIDE.md) · [Kết quả nghiệm thu](P24_FINAL_ACCEPTANCE_REPORT.md)

## Cửa sổ cập nhật 24G

Trước khi dừng dịch vụ, kiểm tra `backend.sh can-stop` từ Ubuntu. Script yêu cầu 0 kết nối và 0 trận ACTIVE. Với DB đang chạy schema 2 và đủ 1.000 câu, kiểm toàn vẹn và dùng `database.py backup`, sau đó xác minh tệp checksum của bản sao. Ghi lại đường dẫn hiện tại từ `readlink -f /home/van/LTM-Arena100/current`.

Dừng bằng `./scripts/system.ps1 stop`, triển khai bằng `./scripts/deploy-backend.ps1`, rồi chạy `./scripts/system.ps1 start` và `./scripts/system.ps1 health`. Kiểm SHA-256 đầu vào của release và binary đang chạy qua `/proc/<PID>/exe`. Đối chiếu SQLite trước và sau. Probe TCP/WS dùng yêu cầu chưa xác thực, để tài khoản và trận kiểm thử trên DB QA. Quy trình này dùng ngân hàng và DB vận hành đã có.

Nếu bản mới lỗi, dừng đúng các dịch vụ của lượt triển khai sau khi xác nhận rảnh. Xác minh manifest và tính tương thích schema của release trước. Đặt lại symlink `current` tới release trước và khôi phục script vận hành tương ứng, sau đó chạy `system.ps1 start` và `health`. Giữ database hiện có, bản backup và log của cả hai release. [Quy trình backup và restore](BACKUP_RESTORE_GUIDE.md)
