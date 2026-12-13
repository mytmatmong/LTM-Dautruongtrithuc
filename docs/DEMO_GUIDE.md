# Demo và bảo vệ Arena100

Dành 10–15 phút, dùng hai profile trình duyệt và tài khoản demo đã chuẩn bị. Khi cần kết quả câu có thể lặp lại, dùng bản C/Gateway/Web riêng với SQLite QA. Đối với DB vận hành, chỉ tạo tài khoản demo đã được người phụ trách chấp thuận vì tài khoản và kết quả sẽ được lưu.

| Phút | Nội dung |
| --- | --- |
| 0–2 | Giới thiệu Đề 4, phạm vi 2–100 người, luật V1.3. Chỉ đường CLI → TCP và Web → Gateway → TCP. |
| 2–4 | Chạy `system.ps1 start` và `health`. Trình bày checksum release, TCP trực tiếp và WS qua Gateway. Mở Web. |
| 4–6 | Đăng nhập hai profile, JOIN, trò chuyện, Ready cả hai. Host gửi START và trình bày countdown 10 giây. |
| 6–9 | Chọn MAIN theo đáp án đúng đến trước. Chơi lượt 30/15 giây, xem ACK, điểm và loại. Với ba người, có thể trình diễn chuyển MAIN. |
| 9–11 | Xem kết quả, lịch sử, chi tiết và BXH từ SQLite. Giải thích điểm mang về và đồng hạng. |
| 11–13 | Trong trận QA khác, đóng route có kiểm soát khi còn thời hạn. Đăng nhập lại cùng tài khoản, chọn Vào lại trận. So sánh đồng hồ, vai và thao tác đã xác nhận. |
| 13–15 | Trình bày log trận 100, tài nguyên, SQLite và soak. Giải thích O05 và phạm vi mạng nội bộ. |

## CLI trực tiếp

Trên Ubuntu, chạy `/home/van/LTM-Arena100/current/vb/bin/client 192.168.56.102 8080 --interactive` ở hai terminal. Gửi bản tin JSON `LOGIN` cho tài khoản demo, rồi nhập `join`, `ready` và `start` từ host. Khi chọn MAIN, nhập `answer A` hoặc phương án khác. Trong lượt thi, gửi JSON `ANSWER_SUBMIT` theo định danh từ `ROUND_STARTED`, hoặc dùng `skip` khi có quyền. Đọc ACK và kết quả từ log CLI. Dừng CLI bằng `quit`. Xem cú pháp CLI ở [README](../README.md#cli-phòng-chờ) và [hướng dẫn vận hành](OPERATION_RUNBOOK.md).

[Báo cáo và ảnh](P24_FINAL_ACCEPTANCE_REPORT.md) · [Vấn đáp](DEFENSE_QA.md)

## Demo từ gói nộp

Làm theo [quy trình bản ZIP](INSTALLATION_GUIDE.md#chạy-qa-từ-source-zip) để dùng hai câu mẫu trên DB QA mới. Minh họa đăng ký, Ready, chọn MAIN, kết thúc một lượt và xem lịch sử sau restart. Khi trình bày tải và soak, dùng [bằng chứng 24G](P24G_FINAL_REPORT.md) và ghi rõ giới hạn O05, L3 và bốn ngưỡng hiệu năng còn FAIL.
