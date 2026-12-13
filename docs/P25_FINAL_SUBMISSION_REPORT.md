# Prompt 25 — Bàn giao Arena100 V1.3

Ngày 13/12/2026, người dùng chốt trên candidate 24G và chấp nhận bốn ngưỡng hiệu năng còn FAIL. Source, hồ sơ và kiểm thử từ bản giải nén đã được chuẩn bị. **Chuyển release vận hành đang BLOCKED bởi một kết nối Chrome qua Gateway.** Còn 0 trận ACTIVE trong SQLite tại các lần kiểm tra. Script `can-stop` tiếp tục bảo vệ phiên đang mở. [Quyết định](DECISIONS.md)

## Checkpoint

| Mốc | Trạng thái | Kết quả |
| --- | --- | --- |
| 25A | Hoàn thành | Đọc tài liệu, nhánh `develop/arena100-v1.3`, kiểm 49 đầu vào source/cấu hình/asset khớp archive candidate 24G. Ghi quyết định chốt đồ án. |
| 25B | BLOCKED | Đã đối chiếu release hiện hành, snapshot SQLite và checksum bản sao online. Đã diễn tập hai script triển khai trên root QA mới. Chờ kết nối trở về 0 để chuyển release. |
| 25C | Một phần | Health không ghi dữ liệu đạt trên release hiện hành. Ca đăng ký, chơi và restart thực hiện từ source ZIP trên DB QA. Smoke sau chuyển release chính thức chờ 25B. |
| 25D | Hoàn thành | Giữ các thư mục source và hai nhóm script hiện hành. Staging riêng dưới `build/submission/`. |
| 25E | Chuẩn bị xong mẫu, chờ xác nhận chia sẻ dữ liệu riêng | File công khai chỉ có hai câu mẫu. SHA-256 file chính thức đã khớp trên Windows và Ubuntu. Quyền phân phối riêng cần được xác nhận. |
| 25F | Hoàn thành | README tiếng Việt và tài liệu cài đặt, chơi, demo, vận hành, giới hạn, barem và checklist bàn giao. |
| 25G | Hoàn thành | Hai ZIP riêng và manifest bên cạnh. |
| 25H | PASS | Windows và Ubuntu giải nén mới, build/test sạch, chơi hai người, đọc lại lịch sử sau restart và dọn tiến trình QA. |
| 25I | Hoàn thành audit và báo cáo | Git working tree, nội dung ZIP, dữ liệu riêng và gợi ý chọn file được đối chiếu. Chuyển release vẫn phụ thuộc 25B. |

## Smoke và SQLite

| Mã | Release đang vận hành | Source ZIP giải nén và DB QA |
| --- | --- | --- |
| RELEASE01 | PASS SSH BatchMode | PASS chuyển ZIP qua SCP |
| RELEASE02 | PASS TCP 8080, PID 1109 trước triển khai | PASS C tại 44025 |
| RELEASE03 | PASS Gateway 3001 HTTP 200 | PASS Gateway tại 33727 |
| RELEASE04 | PASS Web 5173 HTTP 200 | PASS Web tại 34727 |
| RELEASE05 | PASS TCP/WS trả `JOIN_LOBBY_RESULT/UNAUTHORIZED` cho probe | PASS cùng phản hồi và luồng WebSocket có đăng nhập |
| RELEASE06 | Không thực hiện thao tác ghi | PASS đăng ký và đăng nhập bằng hai tài khoản QA |
| RELEASE07 | Trang Web trả HTTP 200 | PASS trang chủ và BXH |
| RELEASE08 | Không thực hiện thao tác ghi | PASS JOIN và Ready đủ hai người |
| RELEASE09 | Không thực hiện thao tác ghi | PASS countdown 10 giây và chọn MAIN |
| RELEASE10 | Không thực hiện thao tác ghi | PASS một trận, lý do `MAIN_CORRECT_LAST_SUB` |
| RELEASE11 | Không thực hiện thao tác ghi | PASS hai kết quả, tổng 20 điểm mang về, lịch sử/BXH đọc được |
| RELEASE12 | BLOCKED khi còn kết nối | PASS restart C và đọc lại lịch sử/BXH |
| RELEASE13 | PASS health, guard dừng từ chối khi còn socket | PASS start Gateway/Web bằng script hiện có và shutdown sạch, C chạy/dừng đúng PID QA |
| RELEASE14 | PASS SQLite schema 2, integrity ok, 0 lỗi khóa ngoại trước chuyển release | PASS integrity và khóa ngoại sau restart |
| RELEASE15 | PASS 1.000 câu chính thức active và SHA-256 nguồn khớp | PASS validate, dry-run và import hai câu mẫu |

SQLite vận hành khi kiểm tra có 3 tài khoản, 3 phiên lưu, 0 trận, 0 kết quả cá nhân và 1.000 câu chính thức. Backup online đã xác minh checksum `cd0850d9df927ecd513ba945deafd24a8f5e62d739e451fd50b1714acecada08`, lưu tại `/home/van/LTM-Arena100/runtime/backups/arena100-20261212T202406.410933Z.db`. SQLite sau chuyển release chưa kiểm tra vì chưa có cửa sổ idle. Current trỏ tới release `edb5088937750b23ed475441f908c003844078e36c8608379622ca23e1b7a1bc` có trước 24G.

Tái lập ZIP dùng GCC 13, Make 4.3, Python 3.12.3 và SQLite 3.45.1 trên Ubuntu. C clean build và 7 nhóm unit exit 0. Gateway npm ci, build, 8 unit exit 0. Frontend npm ci, lint, typecheck, 16 unit và build exit 0. Hai lần chạy Chromium, restart và cleanup đều exit 0. Bản giải nén dùng node_modules và DB mới. Bundle chứa URL QA và được dựng lại từ lockfile. [Cách tái lập](INSTALLATION_GUIDE.md)

`scripts/deploy-backend.ps1` đã gọi `scripts/install-release.sh` thành công ở root QA riêng và xác minh manifest, binary, 7 nhóm unit. Release diễn tập là `f9ffaf6099a34a5a8f2361058351a549c1bac9809654f6f6e7d8e787039373d3`. 126 đầu vào ứng dụng, cấu hình, fixture và script ở source ZIP bàn giao khớp với ZIP đã chạy độc lập. Lần đóng gói cuối bổ sung phần tài liệu bàn giao.

## Bản nộp và Git

Root bên trong mỗi ZIP là `LTM-Arena100/`. Source có `vb/`, `gateway/`, `frontend/`, `scripts/`, tài liệu Markdown và cấu hình mẫu. Hồ sơ kỹ thuật chứa luật Word V1.3, báo cáo V1.3, barem, kiến trúc, giao thức, hướng dẫn, ma trận, báo cáo 24G và ảnh QA Prompt 24.

| Nộp giảng viên | Đường dẫn | Kích thước và SHA-256 |
| --- | --- | --- |
| Source | `build/submission/Arena100_V1.3_Source.zip` | Mục Source trong `build/submission/manifest.json` |
| Hồ sơ | `build/submission/Arena100_V1.3_Documentation.zip` | Mục Documentation trong `build/submission/manifest.json` |
| Mã kiểm tra | `build/submission/manifest.json` | Liệt kê kích thước và SHA-256 mỗi ZIP và từng file |

Hai ZIP được kiểm tra theo danh sách cho phép và rà mẫu credential. Source ZIP có ngân hàng mẫu, validator và importer. Runtime DB, QA DB, log, khóa SSH, env thực tế, dependency vendored, build artifact và `.agents/` nằm ngoài hai gói. GitHub giữ ngân hàng chính thức ngoài Git. File dữ liệu chính thức giữ SHA-256 `67f31461d803ccd77ce119096880ea5494bf324febb35fc25b1c3829d07d3667`. Các khóa npm giữ theo package, skill bên thứ ba nằm ngoài phạm vi phát hành, ảnh đóng gói là ảnh QA Prompt 24. Hồ sơ kỹ thuật dành cho luồng nộp học phần.

Danh sách thay đổi dự kiến đưa vào Git ở `build/submission/git-candidates.txt`, giới hạn theo phần source và Markdown được chọn. Có thể xem và chọn lại trước khi thực hiện.

```powershell
git status --short
git diff --check
Get-Content build/submission/git-candidates.txt
# Sau khi duyệt danh sách
git --literal-pathspecs add --pathspec-from-file=build/submission/git-candidates.txt
git diff --cached --stat
```

Staging còn trống. Bằng chứng 25 ở `build/submission/`. Log 24G và 24 giữ tại `build/p24g/` và `build/p24/`.

## Kết luận

Bản nộp sẵn sàng demo trên QA từ ZIP. Việc xác nhận bản vận hành đã dùng candidate và chốt chuyển Prompt 26 phụ thuộc cửa sổ idle của release chính thức. Bốn ngưỡng hiệu năng 24G, O05, L3 và phạm vi mạng nội bộ giữ trạng thái đã ghi. [Barem](FINAL_RUBRIC_EVALUATION.md) · [Giới hạn](KNOWN_LIMITATIONS.md)
