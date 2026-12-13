# Prompt 24 — Triển khai và nghiệm thu Arena100 V1.3

Kết quả soak 30 phút của Prompt 24 được giữ nguyên. Bài riêng Prompt 24G đạt 652,34 giây theo tiêu chí 600 giây với Gateway Windows và C Server Ubuntu qua Host-Only. [Báo cáo soak 24G](P24G_SOAK_REPORT.md)

Ngày 12/12/2026 trên `develop/arena100-v1.3`.

**Mức A sẵn sàng demo nội bộ. Mức B nghiệm thu một phần.** Soak 30 phút đạt theo tiêu chí người dùng cập nhật, với 39 trận và 3.900 kết quả cá nhân. Tải WebSocket đạt 100 người. Bố trí Gateway Windows ở trần 100 còn lỗi giao vận, Windows chạy trọn trận đến 25 Chromium và các mục sanitizer còn giới hạn. [Ma trận](FINAL_SYSTEM_TEST_REPORT.md) · [Hiệu năng](SYSTEM_PERFORMANCE_REPORT.md)

## 24A — Audit

Đề 4 yêu cầu phát câu hỏi cho nhiều client, ghi thứ tự tiếp nhận đáp án ở Server, cập nhật loại người theo thời gian thực và tối đa 100 người trong một ván. Đối chiếu với luật Word và báo cáo V1.3 cho thấy kiến trúc một phòng và C Server là nguồn nghiệp vụ phù hợp với phạm vi đang triển khai. Barem có 8 điểm kỹ thuật và 2 điểm bảo vệ cá nhân. [Truy vết](FINAL_REQUIREMENTS_TRACEABILITY.md) · [Barem](FINAL_RUBRIC_EVALUATION.md)

Trước Prompt 24, các tầng C, SQLite, Gateway và Web đã có bằng chứng đến Prompt 23. Phần tích hợp còn thiếu là triển khai tách vận hành/QA, chạy hệ thống dài hạn có browser, thử tăng tải Chromium thực và công cụ vận hành có kiểm chứng. Đợt này dùng lại game engine, schema, wire và frontend runtime. Thay đổi application test chỉ nằm ở fixture và runner. [Kết quả Prompt 23](P23_RESULTS_HISTORY_RECONNECT_REPORT.md) · [Quyết định](DECISIONS.md)

## 24B — Triển khai đã xác minh

| Hạng mục | Kết quả |
| --- | --- |
| Ubuntu | VirtualBox Ubuntu 24.04, 2 vCPU, 3.915 MiB RAM, khoảng 13 GiB đĩa trống khi bắt đầu. GCC 13.3.0, Make 4.3, Python 3.12.3, SQLite 3.45.1 và libcrypt-dev. SSH qua khóa BatchMode. |
| Windows | Node 26.14.0, npm 11.21.3, React/Vite và Playwright Chromium. |
| Backend | `/home/van/LTM-Arena100/current/vb/bin/server` bind `192.168.56.102:8080`. SHA-256 manifest release cuối `edb5088937750b23ed475441f908c003844078e36c8608379622ca23e1b7a1bc`. |
| SQLite | `/home/van/LTM-Arena100/runtime/arena100.db`, schema 2. Lúc nghiệm thu vận hành có 0 tài khoản, 0 trận, 0 kết quả. Cả hai PRAGMA đạt. |
| Câu hỏi | Nguồn riêng SHA-256 `67f31461d803ccd77ce119096880ea5494bf324febb35fc25b1c3829d07d3667`. Validator đạt 1.000 ID thuộc 8 chủ đề. Độ khó dễ/vừa/khó là 400/400/200, mỗi đáp án A–D có 250 câu. Dry-run dự kiến thêm 1.000, import thật thêm 1.000, chạy lại thêm 0. |
| Gateway | `127.0.0.1:3001`, WS `/ws`. TCP tới Host-Only Ubuntu. Origin loopback 5173 và giới hạn theo cấu hình hiện hành. |
| Frontend | `http://127.0.0.1:5173`, Vite preview phục vụ bundle production. |
| Smoke | TCP newline và WS đều nhận `JOIN_LOBBY_RESULT/UNAUTHORIZED` từ C. HTTP health Gateway và HTTP frontend đều trả 200. Probe vận hành không tạo dữ liệu. |
| QA | `/home/van/LTM-Arena100-p24/run.5ZfgOzev/`. Snapshot ban đầu từ 114 file trong working tree, kiểm từng SHA trước khi build. Mỗi nhóm dùng listener và SQLite QA riêng. |

Lần chuẩn bị đầu tạo schema và dừng đúng instance vừa tạo. Validator lúc đầu thiếu `--input`. Lần sửa dùng lại DB, tạo backup trước import và giữ số bảng nghiệp vụ. Trước cập nhật release cuối, start/stop xác nhận không còn người chơi, sao lưu DB đã import và giữ nguyên checksum nguồn câu hỏi. Bản deploy cuối dùng 50 đầu vào. SHA-256 của Server và CLI trùng từng binary tương ứng của QA. Deploy lặp trên cùng release đang chạy đi qua xác minh. [Hướng dẫn triển khai](FINAL_DEPLOYMENT_GUIDE.md) · [Vận hành](OPERATION_RUNBOOK.md)

## 24C–24D — Kiểm thử và bằng chứng

Xem [ma trận 69 mã](FINAL_SYSTEM_TEST_REPORT.md) và [báo cáo hiệu năng](SYSTEM_PERFORMANCE_REPORT.md). QA thực hiện các trận qua C thật với deadline V1.3. Fixture quyết định câu QA khi cần tái hiện nhánh luật. Kiểm thử ngân hàng chính thức dùng nguồn SHA đã xác minh trên Ubuntu. Báo cáo ghi riêng Chromium độc lập, ca hỗn hợp và WebSocket bot.

| Hồi quy | Kết quả trước các ca tải nặng |
| --- | --- |
| C trên Ubuntu | Clean build, 7 nhóm unit, auth, CLI, Lobby, chọn MAIN, lifecycle gồm 20/21 lượt, skip, SQLite, migration, chat và reconnect đều có exit 0. Bốn ca gọi trực tiếp script client ban đầu thiếu server fixture. Đã chạy lại qua `vb/run_lobby_e2e.py` và giữ log cả hai lần. |
| Gateway | Node Windows và Ubuntu chạy đủ 8 unit, exit 0. Node fixture Ubuntu có runtime và dependency đã khóa. Node/npm trên Windows chạy `npm ci`. Cả 12 ca nghiệm thu Gateway trả 0, gồm lỗi capacity và reconnect được phân loại theo close reason. |
| Frontend | `npm ci`, lint, typecheck, 16 unit và build trả 0. Bốn tệp trong bundle build lại trùng SHA với bản Windows đang phục vụ. Lượt unit đầu bị sandbox chặn spawn, chạy lại ngoài hạn chế spawn. |
| Playwright Prompt 18–23 | 47/47. Năm suite nhẹ theo thứ tự đạt 16, 7, 6, 8 và 7. Ba ca hỗn hợp 100 người được chạy tuần tự riêng và đều trả 0. Có C/Gateway thật cho ca tích hợp. Route mô phỏng dùng riêng ở test giao vận, và được ghi trong tên ca. |
| Tải toàn hệ thống | Sáu nấc 2–100 chơi hết trận với ngân hàng chính thức và số dòng kết quả đúng. Chromium độc lập đạt 10 và 25. Nấc 50 dừng ở 35 context đã xác thực do chạm ngưỡng RAM. |
| Pilot soak | Giữ log preflight thiếu `dist`, lỗi locator Login chưa ổn định, và giả định Home/BXH tự phát truy vấn khi đã có cache. Fixture cuối chờ form Login và dùng nút Làm mới BXH. Các sửa đổi chỉ nằm ở runner. |
| Pilot Chromium | Lượt đầu đến đúng gameplay nhưng locator tìm nhầm heading thay vì đoạn văn số lượt. Sau khi sửa, 10 context độc lập vào trận và gửi đủ 10 ACK, kết thúc hợp lệ và teardown còn 0 route. Đây là pilot có chạy cùng soak. |
| Soak 30 phút | **PASS** với Gateway Ubuntu QA, 1 Chromium và 99 bot, theo nhóm JOIN/Ready. Cận dưới đã đo là 1.887,76 giây, 39 trận SQLite, 38 vòng kịch bản trình duyệt, 3.900 kết quả cá nhân và 13 reconnect. |
| Soak và JOIN với Gateway Windows | **FAIL**. Qua TCP tunnel dừng ở 54 trận vì một `UPSTREAM_CLOSED`. Hai lượt Host-Only dừng trước trận đầu với 4 và 15 `UPSTREAM_CLOSED`. Giữ nguyên bằng chứng. |
| Latency dưới tải | Ready burst qua Gateway p95 1.113 ms so với mốc 500 ms. History p95 381,48 ms qua TCP và 391,60 ms qua Gateway với 100 người truy vấn đồng thời so với mốc 200 ms. |

Người dùng hạ ngưỡng soak Prompt 24 từ 3.600 xuống 1.800 giây trong lúc bài đối chứng đang chạy. Lượt hiện tại tiếp tục trên cùng C và Gateway, giữ tải 100 và deadline V1.3. Lệnh shutdown chỉ phát sau khi SQLite chốt trận thứ 39 và xác nhận 0 ACTIVE. Báo cáo Gateway có 0 socket, route, queue hoặc lỗi giao vận sau dừng. Playwright ban đầu còn dùng cấu hình 3.600 giây và ghi exit 1 vì dừng theo yêu cầu. Mã điều khiển dừng và kiểm SQLite đều trả 0. [Số đo và thời gian](SYSTEM_PERFORMANCE_REPORT.md#soak-web)

### Ảnh trực quan

Ảnh chụp bundle production dùng Gateway thật và C Server Ubuntu QA. Các ảnh gameplay sử dụng câu fixture để có thể kiểm tra điểm và ảnh được chụp đúng pha.

| Nhóm | Viewport đã ghi nhận | Ảnh |
| --- | --- | --- |
| Đăng ký, đăng nhập, Home, BXH | 1440×900 | [Đăng ký](screenshots/p24/01-register.jpg) · [Đăng nhập](screenshots/p24/02-login.jpg) · [Home](screenshots/p24/03-home.jpg) · [BXH](screenshots/p24/04-leaderboard.jpg) |
| Phòng chờ và chat | 1920×1080, 1440×900 | [Hai người](screenshots/p24/05-lobby-two.jpg) · [100 người, hai Chromium và 98 bot](screenshots/p24/06-lobby-100.jpg) · [Chat](screenshots/p24/07-chat.jpg) · [Countdown](screenshots/p24/08-countdown.jpg) |
| Chọn và công bố MAIN | 1920×1080, 1440×900 | [Chọn MAIN](screenshots/p24/09-selection.jpg) · [Công bố MAIN](screenshots/p24/10-main-announcement.jpg) |
| Lượt gameplay | 1440×900, 1366×768, 1280×720 | [MAIN](screenshots/p24/11-main.jpg) · [SUB](screenshots/p24/12-sub.jpg) · [Skip](screenshots/p24/13-skip.jpg) · [Kết quả lượt](screenshots/p24/14-round-result.jpg) · [Loại](screenshots/p24/15-elimination.jpg) · [MAIN kế nhiệm](screenshots/p24/16-successor.jpg) |
| Kết thúc và lưu trữ | 1440×900, 1366×768, 390×844 | [Kết quả trận](screenshots/p24/17-match-result.jpg) · [Lịch sử](screenshots/p24/18-history.jpg) · [Chi tiết](screenshots/p24/19-match-detail.jpg) |
| Nối lại và điện thoại | 1440×900, 390×844 | [Sau reconnect](screenshots/p24/20-reconnect.jpg) · [Mobile](screenshots/p24/21-mobile.jpg) |

## 24E — Công cụ vận hành

- `deploy-backend.ps1` gửi mã Windows tới staging, kiểm SHA, clean build và chạy unit trước khi kích hoạt release. Lỗi chạy lặp ban đầu do thiếu thư mục script trong manifest của release, đã sửa và chạy lại.
- `system.ps1` cung cấp start/stop/health và start từng tầng. Thử chạy lặp thực tế trên QA giữ nguyên PID. Trên Windows, một lần stop thấy `.ExitCode` rỗng dù tiến trình đã thoát. Script nay xác nhận cả marker shutdown của tiến trình do script quản lý và đã qua lần chạy lại.
- `database.py` sao lưu SQLite online và kiểm checksum khi restore. Khôi phục QA giữ đúng 3 trận, 5 lượt, 300 kết quả cá nhân và 1.535 điểm mang về. Script từ chối backup sai checksum và giữ file đích hiện hữu. [Backup/restore](BACKUP_RESTORE_GUIDE.md)
- Đã kiểm tra từ chối start khi port bị chiếm, thiếu binary hoặc thiếu ngân hàng, và từ chối stop khi còn kết nối. Gateway báo thiếu build. OpenSSH bị từ chối khi dùng cổng QA đang đóng. `.env` riêng không cần cho cấu hình mặc định, đã chạy thử hai chế độ dev và preview.

## 24F — Báo cáo và bàn giao

| Nhóm thay đổi | File |
| --- | --- |
| Vận hành mới | `scripts/{deploy-backend.ps1,install-release.sh,backend.sh,system.ps1,managed-node.mjs,probe-upstream.mjs,database.py,README.md}`. |
| Test mới | `frontend/tests/e2e/{p24-browser-load,p24-soak}.spec.ts`. |
| Fixture sửa | `frontend/tests/e2e/{p20-real,p23-real}.spec.ts`, `frontend/tests/fixtures/{p23-server,restart-ranked}.sh`, `vb/tests/p23_seed_history.py` cho đường dẫn snapshot Prompt 24. `frontend/tests/e2e/gateway-qa.mjs` hỗ trợ điều khiển Gateway QA qua stdin/stdout khi chạy trên Ubuntu. |
| Tài liệu | Ba README, `docs/{ARCHITECTURE,DATABASE_SCHEMA,PROGRESS,PROJECT_AUDIT,IMPLEMENTATION_PLAN,TEST_PLAN,TECHNICAL_DEBT}.md`, bộ tài liệu Prompt 24 và ảnh QA. |

Vị trí bằng chứng là `build/p24/` trên Windows và thư mục `logs/` trong snapshot Ubuntu. [Demo 10–15 phút](DEMO_GUIDE.md) · [Vấn đáp](DEFENSE_QA.md) · [Giới hạn](KNOWN_LIMITATIONS.md)

### Kết quả ma trận, dữ liệu và cleanup

- **66 PASS, 1 FAIL, 2 BLOCKED**. STAB06 giữ FAIL vì các lần đóng TCP ngoài dự kiến khi Gateway đặt trên Windows. LOAD10 bị chặn do RAM. STAB10 còn giới hạn TSan và kiểm leak sau shutdown. O05 có bài quan sát đạt, còn khả năng thay route im lặng ở trần 100 vẫn BLOCKED. FIFO C sát trần, L3 và Chromium 75/100 chưa chạy.
- SQLite QA kiểm đạt 35 DB, gồm ca soak 30 phút có 39 trận, 65 lượt và 3.900 kết quả cá nhân. Giữ 36 file DB trong snapshot, gồm một bản cố ý sai checksum dùng thử từ chối restore. Giữ các bản log từng lần thử, ảnh và kết quả kiểm chứng.
- Dừng listener QA trên Ubuntu, ba tunnel SSH và các Gateway/Chromium QA. Kiểm tra lại Ubuntu còn khoảng 3.504 MiB RAM khả dụng. Sau cleanup, C vận hành vẫn ở PID 17242 và 8080. Gateway HTTP, WebSocket nghiệp vụ và frontend trên Windows đều hoạt động. Xem `qa-cleanup.jsonl`, `cleanup-windows.log` và `official-health-after-qa.log` trong `build/p24/`.
- Bằng chứng soak 30 phút nằm trong `soak-full.log`, `soak-after.json`, `soak-summary.json` và `ubuntu-logs/soak-30-{boundary.json,control.ndjson}`. Lượt lỗi giữ ở `soak-tunnel-failed.log`, `soak-direct-burst-failed.log`, `soak-direct-batched-failed.log` và log C tương ứng.

### Git

`git status --short` theo nhóm có 26 mục sửa, 3 tài liệu Word xóa từ trước và 60 mục chưa theo dõi. `git diff --stat` ghi 29 file tracked và gồm các thay đổi đã có từ Prompt 17B–23. `git diff --check` trả 0 và vùng stage trống.

Mở `http://127.0.0.1:5173` để dùng bản demo đang chạy. [Hướng dẫn chạy và tái triển khai](FINAL_DEPLOYMENT_GUIDE.md) · [Vận hành](OPERATION_RUNBOOK.md)
