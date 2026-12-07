# Prompt 11 — Game Engine, deadline và điểm V1.3

Ngày kiểm thử 02/12/2026. Dùng GCC 13.3, Make 4.3 và SQLite trên Ubuntu trong VirtualBox. Kết nối SSH key với BatchMode, chuyển source bằng SCP tới thư mục chạy riêng dưới `/home/van/LTM-Arena100-p11`. Mỗi ca dùng cổng và DB thử nghiệm riêng.

## Lượt chơi

Sau khi kết thúc 5 giây công bố MAIN, server mở một lượt gameplay, dùng câu active hợp lệ chưa dùng trong pha chọn. Cả hai cửa sổ trả lời bắt đầu cùng lúc. MAIN có 30 giây và SUB có 15 giây. Mốc nhận là thời gian monotonic khi server tách frame có LF. Tại đúng deadline hoặc sau đó, đáp án bị từ chối. Timer chờ xử lý frame đã nhận trong hạn trước khi chốt.

Yêu cầu phải có phiên gắn với route, đúng người chơi, đúng bốn định danh trận/lượt/pha/câu và phương án hợp lệ. Một đáp án hợp lệ khóa lần xác nhận. ACK chỉ xác nhận việc nhận. SUB hết hạn vẫn chờ MAIN hoàn tất. Khi cả hai vai đã xác nhận hết hoặc đến hạn tương ứng, timer chuyển lượt sang chấm một lần.

## Điểm nguyên và giao dịch

Điểm bắt đầu ở 0, kể cả sau pha chọn MAIN. Gọi P là điểm của MAIN trước lượt, W là số SUB sai hoặc timeout và C là số SUB đúng.

- Nếu MAIN đúng, điểm MAIN sau lượt là `P + 10 + 10 × W`, mỗi SUB đúng cộng 10.
- Nếu MAIN sai hoặc timeout, quỹ là `Q = P + 10 × W`. Nếu C lớn hơn 0, mỗi SUB đúng cộng `10 + floor(Q / C)`, phần `Q mod C` bỏ đi. Nếu C bằng 0, không chia. Kết quả ghi lại số người đúng bằng 0 để bước kết thúc xử lý.
- MAIN sai có điểm sau lượt bằng 0. SUB sai giữ điểm tích lũy cũ tại điểm chuyển giao và nhận 0 điểm thưởng. Điểm mang về và trạng thái bị loại được xử lý trong Prompt 12–13.
- Phép cộng và quỹ tính bằng số nguyên 64 bit. Điểm người chơi giữ kiểu 32 bit có kiểm tra miền giá trị. Kết quả vượt miền bị từ chối trước khi áp dụng.

Timer chốt lượt theo ID rồi tính snapshot bằng hàm thuần. SQLite ghi lượt, đáp án, thay đổi điểm và log trong một giao dịch. Lượt trùng khóa bị từ chối. Chỉ sau khi commit, server cập nhật RAM và phát `ROUND_RESULT` rồi `SCORE_UPDATED` qua FIFO. Lỗi ghi trả `ROUND_FINALIZATION_FAILED`; lỗi phát đến một client không kích hoạt chấm lại. Sau 5 giây server phát `ROUND_ANNOUNCEMENT_ENDED` và dừng tại điểm chuyển giao.

Giữ schema SQLite và tên `score_units`/`amount_units` vì tương thích. Đối với dữ liệu mới, một đơn vị bằng một điểm. Bản ghi mới có log `ROUND_EVALUATED_V13` và lý do điểm `V13_*`. Các bản ghi cũ giữ nguyên đơn vị gốc. Khi khởi động, ID trận được lấy sau ID đã lưu cao nhất để tránh đè lịch sử. Phục hồi sau restart giữa trận thuộc giai đoạn sau.

## Thay đổi mã nguồn

| File | Nội dung |
| --- | --- |
| `vb/include/match.h`, `vb/src/common/match.c` | Cửa sổ monotonic, `match_try_close_round`, kiểm tra phương án, `match_evaluate_round_pure`, serialize kết quả. |
| `vb/src/server/main.c` | Ghi thời điểm nhận, xác thực bốn ID, timer, ghi SQLite trước khi áp dụng, kết thúc công bố. |
| `vb/src/server/db.c` | Từ chối trùng lượt/đáp án và rollback giao dịch lỗi. |
| `vb/tests/test_lobby.c`, `vb/tests/test_db.c` | Fixture công thức, deadline, race, overflow, rollback và chống ghi trùng. |
| `vb/tests/test_network_broadcast.py`, `vb/tests/test_e2e_lobby.py`, `vb/tests/selection_fixture.py` | Giao thức mới, đối chiếu kết quả từng client với SQLite và ngân hàng tạm. |

CLI hiện tại đọc được các sự kiện mới và gửi yêu cầu JSON theo định dạng ở [PROTOCOL.md](../PROTOCOL.md#34-nhóm-thi-đấu-chính-thức-theo-prompt-11).

## Kết quả kiểm thử

- Clean build và 7 nhóm C trả mã 0. ASan/UBSan với phát hiện rò rỉ cho `test_lobby` trả mã 0. Đồng hồ điều khiển xác minh ngay trước, đúng mốc và sau mốc 15/30 giây, ID timer cũ và chốt một lần.
- Auth, Lobby, Lobby V1.3, CLI và ca chọn MAIN dừng do hết câu, câu lỗi, lỗi SQLite trả mã 0.
- Ca lỗi ghi kết quả hai người quan sát `ROUND_FINALIZATION_FAILED` ở cả hai kết nối và không còn bản ghi lượt hoặc đáp án sau rollback.
- Stress TCP qua các mức 2, 10, 25, 50 và 100, gồm gửi dồn frame, ngắt giữa frame và kết nối sau lỗi.

### Tải trong một lượt thi

Tại các mức 2, 10, 25, 50 và 75, tất cả client gửi đáp án và nhận đủ hai bản tin điểm. Đối chiếu SQLite, roster và framing đều qua. Ở mức 75, công bố đo được 5.009,22 ms và frame lớn nhất 7.549 byte.

| Ca 100 người | Đáp án hợp lệ | Nhận kết quả / điểm | Quỹ và phần dư | Công bố |
| --- | ---: | --- | --- | ---: |
| MAIN đúng, 97 SUB đúng, 2 SUB sai | 100 | 100 / 100 | MAIN lên 30, mỗi SUB đúng lên 10 | 5.069,42 ms |
| MAIN sai, 97 SUB đúng, 2 SUB sai | 100 | 100 / 100 | Quỹ 20, dư 20 bỏ, mỗi SUB đúng lên 10 | 5.085,32 ms |
| MAIN và 2 SUB timeout, 97 SUB đúng | 97 | 100 / 100 | Quỹ 20, dư 20 bỏ, mỗi SUB đúng lên 10 | 5.069,22 ms |

Mỗi ca có đủ 100 phiên, 100 Ready, đúng 1 MAIN và 99 SUB. Server ghi đúng một bản ghi lượt và một log chấm, số đáp án SQLite khớp các ACK hợp lệ, điểm từng người khớp kết quả trên wire, kiểm tra toàn vẹn SQLite trả `ok`. Ca timeout xác nhận SUB quá hạn sau 15 giây, lượt vẫn mở đến mốc MAIN 30 giây và MAIN quá hạn bị từ chối. Đã chạy lại ca timeout với 97 client được nhả cùng lúc bằng barrier. Cả ba ca kiểm tra client 101, không quan sát JSON lỗi, LF thiếu, crash hoặc deadlock. Frame lớn nhất 9.975 byte. Server có 103 thread và 107 FD ở tải 100, trở về 3 thread và 7 FD sau khi đóng kết nối. RSS tại mốc JOIN là 21.588–22.412 KiB qua các lần đo. Các ca tải 100 chạy tuần tự với nhau. Một số suite quy mô nhỏ chạy cùng VM.

## Việc còn mở

Prompt 12 xử lý bỏ qua, loại người chơi, chuyển vai và lượt sau. Prompt 13 xử lý chu kỳ, chốt trận, điểm mang về và xếp hạng. O01–O03 tiếp tục chờ quyết định. Phạm vi kiểm thử là một lượt qua TCP loopback trên Ubuntu. Chưa đo qua Internet hoặc chạy binary native Windows. [Lộ trình](IMPLEMENTATION_PLAN.md) · [Quyết định](DECISIONS.md).

## Git

Nhánh `develop/arena100-v1.2`. `git status` có 27 mục sửa và 14 mục chưa theo dõi, gồm thay đổi từ các đợt trước. `git diff --stat` ghi nhận 27 file đã theo dõi, 2.524 dòng thêm, 1.909 dòng bỏ. Tài liệu mới nằm trong `docs/` chưa theo dõi. `git diff --check` không phát hiện lỗi khoảng trắng.
