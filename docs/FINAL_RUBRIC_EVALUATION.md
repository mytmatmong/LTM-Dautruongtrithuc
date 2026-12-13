# Đối chiếu barem Đề 4

Barem IT4062 có 10 điểm. Bảng này đối chiếu 8 điểm kỹ thuật với bằng chứng hiện có. Điểm bảo vệ và vấn đáp là kết quả riêng của từng thành viên do giảng viên chấm. [Barem mục 4](../BTL_IT4062_20261_DeTai_va_Barem.pdf)

| Tiêu chí | Tối đa | Bằng chứng | Mức đáp ứng | Tự đánh giá | Tồn đọng |
| --- | ---: | --- | --- | ---: | --- |
| Kiến trúc mạng và mô hình phục vụ đồng thời | 2,0 | C TCP pthread theo route, timer, FIFO, mutex, SQLite, CLI riêng. Có ca client lỗi và reconnect. | Đáp ứng mô hình và phục vụ đông người. | 1,8 | O05 và phạm vi chứng minh race. |
| Giao thức ứng dụng và xử lý truyền dòng byte | 2,0 | TCP UTF-8 JSON-LF, parser lỗi, partial read/write, HTONS cho port, TCP/WS thật. | Có đặc tả và bằng chứng hai đường TCP và Web. | 2,0 | Bản tin ứng dụng dùng văn bản JSON. |
| Chức năng nghiệp vụ theo yêu cầu của đề | 1,5 | Phát câu, thứ tự tiếp nhận server, cập nhật loại, thuật toán điểm và trận 100 người. | Đạt luồng chính Đề 4. | 1,5 | Chính sách kỹ thuật O01–O03 còn thảo luận riêng. |
| Đúng đắn dưới tải và độ bền | 1,5 | Socket/FD, tải nhiều người, SQLite, soak và kết quả sanitizer theo báo cáo. | Có bằng chứng vận hành liên tục theo phạm vi đã chạy. | 1,2 | Leak shutdown toàn bộ worker, FIFO sát trần và L3. |
| Tổ chức và trình bày mã nguồn | 1,0 | Mô-đun framing, engine, xác thực, SQLite, CLI và tài liệu. | Tách được các phần chính. | 0,8 | Điều phối nhiều thao tác vẫn nằm trong `server/main.c`. |
| Bảo vệ và vấn đáp cá nhân | 2,0 | Kịch bản demo và câu hỏi luyện tập. | Chờ bảo vệ thực tế. | Chưa chấm | Giảng viên chấm theo từng người. |

Mức tự đánh giá kỹ thuật **7,3/8**. Authentication, chat, SQLite, Gateway, frontend và tài liệu cung cấp bằng chứng cho các tiêu chí hiện hành. Barem không có mục cộng riêng theo công nghệ hoặc số test. [Ma trận](FINAL_REQUIREMENTS_TRACEABILITY.md) · [Đặc tả](../PROTOCOL.md) · [Demo](DEMO_GUIDE.md)

Prompt 24G bổ sung bằng chứng về FIFO, JOIN burst và nhiều trận qua Gateway Windows–Ubuntu. Điểm kỹ thuật tự đánh giá giữ 7,3/8 trong lúc đối chiếu các ngưỡng và giới hạn còn mở. [Báo cáo 24G](P24G_FINAL_REPORT.md)

Prompt 25 giữ mức tự đánh giá kỹ thuật 7,3/8 theo phạm vi bằng chứng 24G. Ca tái lập kiểm tra cài đặt và chức năng lõi. Bốn ngưỡng hiệu năng đã được người dùng chấp nhận với trạng thái FAIL giữ nguyên. [Quyết định](DECISIONS.md)
