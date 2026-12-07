# Prompt 16 — Nghiệm thu Backend Arena100

Môi trường Ubuntu qua SSH key, đường dẫn gốc `/home/van/LTM-Arena100-p16`. Mã nhánh `develop/arena100-v1.2`, DB và cổng riêng cho từng ca. Các Q/A không dùng ngân hàng chính thức.

## Checkpoint 16A

Đã đối chiếu Đề 4, barem và Word V1.3. Hồ sơ chạy trên Ubuntu tại `A.dxugXgdg/qa.log`. Ma trận chỉ ánh xạ chức năng vào ca kiểm thử, kết luận dựa trên mã thoát thực tế. [Ma trận](BACKEND_REQUIREMENTS_TRACEABILITY.md) · [Barem](BACKEND_RUBRIC_EVALUATION.md).

`build`, `auth`, `lobby`, `lobby_v13`, `cli`, ba ca selection, `network`, `skip`, `timeout`, `repeat`, `exhaust`, `reconnect`, `history` và `migration` đều trả mã 0. Clean build chạy đủ bảy chương trình unit C. Không thấy cảnh báo compiler trong log. Checkpoint tiếp theo là rà soát bảo mật và chạy server có sanitizer.

## Checkpoint 16B

`build`, `auth`, `silent` và `reconnect100` trả mã 0 tại `B.rB1sskSn/qa.log`. Ca `silent` tái hiện giới hạn dự kiến: trần 100 socket chặn route thay thế khi MAIN và SUB im lặng. Reconnect thường chạy thành công 11 lần trong fixture 100 người, giá trị lớn nhất 82,75 ms; cỡ mẫu còn nhỏ cho p95. ASan qua reconnect và repeat, UBSan qua timeout. TSan bị runtime chặn với unexpected memory mapping. [Chi tiết bảo mật](BACKEND_SECURITY_REPORT.md).

## Checkpoint 16C

Đã bật TCP_NODELAY, tối ưu phần chọn trận hợp lệ trong truy vấn BXH, bổ sung số đo burst và runner soak. Build sau tối ưu chạy đủ unit. Benchmark TCP và DB trước/sau đều trả 0. Hai mục tiêu p95 chưa đạt là Ready 4.414,54 ms và BXH 1.201,22 ms. ACK đáp án 45,51 ms và lịch sử 196,76 ms đạt mốc đề xuất. [Bảng số đo và tài nguyên](BACKEND_PERFORMANCE_REPORT.md).

Soak **INCOMPLETE**. Ubuntu chạy `C.after.nP7XTtKI/qa.sh` PID 54677, runner PID 56185, C Server PID 56196, DB `C.after.nP7XTtKI/soak.db`. Checkpoint xác nhận tối thiểu 6 trận trong 264,50 giây, 100 placement mỗi trận, hai reconnect; sau trận 6 có 103 thread, 107 FD, 100 TCP và RSS 24.044 KiB. Xem tiếp `qa.log` và `soak.log`. Chỉ đánh dấu hoàn tất khi có event `done`, thời gian ít nhất 3.600 giây, SQLite kiểm tra toàn vẹn và `soak=0`.

Các nấc 2, 10, 25, 50, 75 và 100 người trả mã 0. Ca `actual100` sau tối ưu trả 0 trong `actual100.status`, gồm lịch sử và BXH từ trận thật và sau restart. Ca `transfer` riêng 100 người trả 0, kết thúc generation 2 với 100 placement. Hai ca riêng `cycle` và `skip` tiếp tục được chốt bằng mã thoát trong `qa.log`. Windows thử TCP trực tiếp tới cổng kiểm thử nhận connection refused; phép đo tải dùng TCP nội bộ Ubuntu.

## Checkpoint 16D

| Tiêu chí | Kết quả |
| --- | --- |
| Build sạch, unit C, core hồi quy và migration | **PASS** trên Ubuntu theo log 16A; build và hai benchmark sau tối ưu trả 0. |
| Trận TCP 100 người hoàn chỉnh | **PASS** các trận soak đã chốt dữ liệu, gồm loại, chuyển MAIN và bỏ qua. |
| Reconnect, chat, quyền theo pha | **PASS** các ca thông thường; **FAIL** tự phục hồi khi đủ 100 socket im lặng; mất gói L3 **NOT TESTED**. |
| ASan, UBSan, TSan | **PASS** đối với các ca địa chỉ và UB đã chạy. TSan **BLOCKED**. Phát hiện leak trong server **NOT TESTED**. |
| Tài nguyên sau 60 phút và hàng đợi bão hòa | Soak **INCOMPLETE**, độ sâu hàng đợi **NOT TESTED**. |
| Hiệu năng | ACK và History **PASS** theo mẫu. Ready và BXH **FAIL**. |
| Điều khoản cần chốt | **BLOCKED** theo O01, O02, O03 và O05. |

**Backend chưa đủ điều kiện nghiệm thu toàn bộ hoặc chuyển Prompt 17.** Hợp đồng tích hợp đã được cập nhật để dùng khi các điều kiện còn thiếu được xử lý. Barem tự đối chiếu 6,5/8 mục backend, 2 điểm bảo vệ chưa đánh giá. [Đánh giá barem](BACKEND_RUBRIC_EVALUATION.md) · [Hướng dẫn tích hợp](GATEWAY_INTEGRATION_GUIDE.md).

## Phạm vi thay đổi và Git

- Code C trong Prompt 16 nằm ở `vb/src/common/auth_msg.c`, `vb/src/server/main.c`, `vb/src/server/db.c`. Kiểm thử sửa `test_e2e_auth.py`, `test_network_broadcast.py`, `test_match_lifecycle_v13.py`; thêm `test_silent_capacity_v13.py` và `soak_backend_v13.py`.
- Tạo sáu tài liệu Prompt 16 gồm báo cáo này, ma trận, báo cáo bảo mật, hiệu năng, barem và hướng dẫn Gateway. Cập nhật `PROTOCOL.md`, `README.md` và `docs/{PROGRESS,PROJECT_AUDIT,ARCHITECTURE,IMPLEMENTATION_PLAN,TEST_PLAN,DECISIONS}.md`.
- Rà soát mẫu khóa SSH, khóa API, phiên, mật khẩu SSH trong tài liệu và source dạng text không có kết quả khớp. Log, DB và build QA nằm trên Ubuntu ngoài Git. Workspace có hai cache Python đã ignore. MIT xuất hiện trong frontmatter của `banner-design`, `design`, `design-system`, `ui-styling`; `ui-styling` có tệp LICENSE. Kiểm tra quyền phân phối của `brand`, `slides` và `ui-ux-pro-max` trước khi đưa thư mục skill vào Git.
- Khi được duyệt, tách mốc nguồn và hồi quy từ Prompt 08B–15, mốc ràng buộc phiên và tối ưu Prompt 16 kèm test, rồi mốc tài liệu nghiệm thu. Rà soát tài liệu Word và quyền phân phối skill trước khi stage; giữ artifact QA ngoài Git.
- Git trên `develop/arena100-v1.2` có 30 mục tracked đã sửa và 19 mục untracked theo status dạng gọn, gồm công việc từ các prompt trước. `git diff --stat` có 30 file, +4.074/−2.075 dòng và chỉ đếm file tracked. `git diff --check` không báo lỗi whitespace; Git thông báo chuyển LF sang CRLF ở ba file tracked.


## Prompt 16E

Soak của snapshot Prompt 16 đã hoàn tất với `soak=0` sau 3.630,42 giây, 83 trận, 8.300 kết quả cá nhân và 28 reconnect. SQLite qua `integrity_check` và `foreign_key_check`. Kết quả này áp dụng cho mã trước khi sửa Ready/FIFO/BXH trong 16E. [Số liệu gốc và checkpoint bản mới](P16E_BACKEND_REMEDIATION_REPORT.md).
