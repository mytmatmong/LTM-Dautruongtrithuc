# Prompt 10 — Chọn MAIN theo luật V1.3

Kiểm thử ngày 02/12/2026 trên Ubuntu, kết nối bằng SSH key với BatchMode và chuyển snapshot qua SCP vào thư mục chạy riêng dưới `/home/van/LTM-Arena100-p10`. Các ca TCP dùng loopback của VM, cổng riêng và SQLite tạm.

## Cơ chế trước và sau

Trước Prompt 10, backend ghi thời gian trong bước xử lý nghiệp vụ, phân định timestamp bằng user ID và có đường tự chọn MAIN khi hết giờ mà chưa ai đúng. Sau khi phân vai, server bắt đầu lượt thi ngay.

Hiện tại, sau countdown, server chốt roster và số thứ tự, phát `GAME_STARTED` rồi đưa câu chọn MAIN vào FIFO. Một timer quản lý các pha:

```text
COUNTDOWN → SELECTING_MAIN → ANNOUNCING_MAIN → STARTING_ROUND → ROUND_ACTIVE
                  │
                  ├─ Hết 15 giây, chưa ai đúng → SELECTION_RETRY → câu mới
                  └─ Hết câu hoặc lỗi dữ liệu/truy vấn → SELECTION_STOPPED
```

- `receive_with_receipt` ghi timestamp monotonic và sequence chung khi server tách frame JSON đủ LF, trước xác thực và SQLite. Thời điểm bắt đầu được tính, còn đúng deadline trở đi bị từ chối. Timer đợi các frame đã nhận trong hạn hoàn tất xác thực rồi mới xét.
- `match_submit_selection_answer` kiểm tra định danh trận/đợt/câu, quyền thi và phương án. Người đúng có sequence nhỏ nhất được chọn, kể cả khi timestamp trùng hoặc worker hoàn thành theo thứ tự ngược. Sequence mô tả thứ tự nhận tại server.
- `db_question_next_selection` đọc câu active theo ID tăng dần và kiểm tra nội dung, phương án, đáp án. Mỗi câu dùng một lần trong pha chọn của trận. Server phát lý do dừng riêng cho hết câu, dữ liệu lỗi hoặc lỗi truy vấn. Fixture chỉ bổ sung câu trong DB thử nghiệm.
- `match_evaluate_selection` gán 1 MAIN và các SUB sau 15 giây, kèm 5 giây công bố tên và số thứ tự. `match_finish_announcement` chỉ chuyển pha một lần. ID đợt ngăn thao tác cũ ảnh hưởng đợt mới. Hệ thống giữ roster, số thứ tự, điểm và quyền thi trong pha chọn. Điểm khởi đầu legacy vẫn là 1.000 units (10 điểm), bộ đếm gameplay giữ 0 tới khi mở lượt 1, và không ghi lịch sử lượt/đáp án cho pha chọn.
- Khi socket rời trong pha chọn hoặc công bố, server dọn route và giữ người chơi trong roster. Nếu MAIN mất kết nối trước khi mở lượt, server dừng kỹ thuật. Chính sách reconnect nằm ở Prompt 14.

## Kết quả Ubuntu

| Nhóm | Kết quả quan sát |
| --- | --- |
| GCC 13.3.0, Make 4.3, `make all` | Build server, client và 7 binary C. Không thấy cảnh báo compiler trong log. |
| Unit C | 7/7. Có đồng hồ điều khiển để kiểm tra nhận tại deadline − 1 ns, đúng deadline và sau deadline, đảo thứ tự worker, giữ quyền bỏ qua, callback cũ và chuyển pha một lần. SQLite xác minh đủ bốn trạng thái đọc câu. |
| ASan/UBSan | `test_lobby` với AddressSanitizer, UndefinedBehaviorSanitizer và phát hiện rò rỉ trả mã 0. Phạm vi sanitizer là engine và các fixture liên quan. |
| Auth, Lobby và Lobby V1.3 E2E | Qua. Lobby xác nhận người gửi đúng đầu tiên được phân vai và nhận `ANSWER_ACK` ở lượt 1. O01/O02 tiếp tục dùng cơ chế chặn của Prompt 09. |
| Stress TCP | 2/2, 10/10, 25/25, 50/50 và 100/100, gồm ca gửi dồn và ngắt kết nối giữa frame. |
| Chọn MAIN nhiều đợt | Qua. Ba đợt thất bại, trong đó một đợt cả hai timeout. Đợt thứ tư có đúng 1 MAIN, 1 SUB. Không tăng lượt trước phân vai, trạng thái kết nối trở về nền sau khi đóng client. |
| Sát deadline | Qua. Chủ phòng gửi sai trước, người còn lại gửi đúng khoảng 14,5 giây sau khi host đọc câu và được chọn. Server trả `TIMEOUT` khi nộp lại sau lúc phân vai. Mốc đúng 15 giây được xác minh bằng đồng hồ điều khiển trong unit test. |
| CLI và mất kết nối trong pha chọn | Qua. CLI đọc câu và thời gian còn lại, gửi `answer A`, nhận ACK, vai và lượt 1. Roster 3 người vẫn có 1 MAIN, 2 SUB sau khi một SUB mất kết nối. |
| Hết ngân hàng, dữ liệu lỗi, lỗi SQLite | Ba ca gửi đúng lý do `SELECTION_STOPPED` cho hai client và giữ bảng `rounds`/`answers` rỗng. Chốt điểm, thứ hạng và `GAME_FINISHED` đầy đủ còn phụ thuộc Prompt 13. |
| Hồi quy 08B/09 ở tải 100 | Cả 100 nhận roster, countdown, câu chọn và phân vai. Ca burst còn xác nhận 100/100 nhận câu lượt 1, phản hồi đáp án, kết quả và cập nhật điểm, đối chiếu SQLite. Cả ba lượt kiểm tra socket thứ 101 và tái sử dụng slot. |

## Tải 100 người

Các mức 2, 10, 25, 50, 75 và 100 đều đăng nhập, JOIN, Ready, nhận câu chọn và công bố trên toàn bộ client. Mỗi client kiểm tra roster, số thứ tự và điểm. Trong ba lượt 100, mỗi lượt có 1 MAIN và 99 SUB, 0 JSON lỗi, 0 frame thiếu LF và không quan sát crash/deadlock.

| Ca 100 người | Đợt | Hợp lệ / sai / timeout | JOIN p95 | Ready p95 | ACK p95 | Từ câu đến công bố | Công bố đến lượt 1 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Đúng có thứ tự | 1 | 100 / 0 / 0 | 167,24 ms | 977,07 ms | 4,92 ms | 15.099,96 ms | 5.006,73 ms |
| Tất cả sai rồi thử lại | 2 | 200 / 100 / 0 | 84,25 ms | 1.067,01 ms | 4,21 ms | 15.043,88 ms | 5.086,41 ms |
| Gửi gần đồng thời | 1 | 100 / 0 / 0 | 93,16 ms | 1.139,37 ms | 67,29 ms | 14.998,18 ms | 5.058,64 ms |

Thời gian đo từ lúc host nhận sự kiện, gồm ảnh hưởng của thời điểm đọc FIFO. Chênh lệch lúc host đọc `GAME_STARTED` và câu hỏi là 0,03–6,07 ms. Thời gian đọc hết công bố từ lúc host đọc là 18,40–47,40 ms. Frame lớn nhất 9.788 byte. RSS tại mốc JOIN là 21.288–22.628 KiB, CPU trung bình từ lúc bắt đầu ca đến hết JOIN là 43,2–48,5%. Mỗi lần có 103 thread/107 FD và trở về 3 thread/7 FD, 0 TCP sau tháo tải. Các phép đo này phản ánh VM và loopback. Chưa có số đo độ sâu hàng đợi và chạy dài hạn. Ready p95 từng là 2,45–2,58 giây ở Prompt 09. Các giá trị lần này thấp hơn trong ca đo riêng, chưa đủ để kết luận mức tăng hiệu năng.

## File và phần chuyển giao

- Backend và engine: `vb/include/match.h`, `vb/include/db.h`, `vb/src/common/match.c`, `vb/src/server/main.c`, `vb/src/server/db.c`.
- CLI: `vb/src/client/main.c`. `selection` hiển thị thời gian ước tính, `answer A` gửi ba ID của câu đang hiển thị. CLI in các sự kiện bất đồng bộ.
- Kiểm thử: `vb/tests/test_lobby.c`, `vb/tests/test_db.c`, `vb/tests/test_e2e_lobby.py`, `vb/tests/test_network_broadcast.py`, `vb/run_lobby_e2e.py`. Fixture và ca mới gồm `vb/tests/selection_fixture.py`, `vb/tests/test_e2e_selection_v13.py`, `vb/tests/test_e2e_selection_cli.py`.
- Bản tin hiện hành gồm `SELECTION_QUESTION`, `SELECTION_ANSWER`, `SELECTION_ANSWER_RESULT`, `ROLE_ASSIGNED` và hai bản tin mới `SELECTION_RETRY`, `SELECTION_STOPPED`. [Giao thức](../PROTOCOL.md).
- O01–O03 chưa chốt. D01/D02 cho kết thúc đầy đủ đi theo Prompt 13. Điểm khởi đầu và thời hạn gameplay đi theo Prompt 11. Quyền bỏ qua và chấm điểm đi theo Prompt 12. Phục hồi kết nối, lưu trận/BXH và nghiệm thu cuối đi theo Prompt 14–16. [Lộ trình](IMPLEMENTATION_PLAN.md) · [Quyết định](DECISIONS.md).

Kiểm tra Git trên `develop/arena100-v1.2`. `git diff --check` sạch. `git diff --stat` so với HEAD có 27 file đã theo dõi thay đổi, 2.164 dòng thêm và 1.096 dòng bỏ. Số liệu gồm cả thay đổi chưa commit của các đợt trước. Các tài liệu và test mới ở trạng thái untracked nên nằm ngoài thống kê diff này.
