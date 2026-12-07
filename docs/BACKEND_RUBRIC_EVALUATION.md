# Đối chiếu barem Backend Arena100

Nguồn là Đề 4 và mục 4 của [đề tài và barem IT4062](../BTL_IT4062_20261_DeTai_va_Barem.pdf). Đề 4 yêu cầu phát câu hỏi cho nhiều client, ghi thời điểm nhận đáp án tại server, cập nhật còn thi/bị loại theo thời gian thực và phục vụ tối đa 100 người trong một ván.

| Tiêu chí | Tối đa | Yêu cầu và minh chứng | Mức dự kiến Backend | Phần chưa có đủ bằng chứng |
| --- | ---: | --- | ---: | --- |
| Kiến trúc mạng và phục vụ đồng thời | 2,0 | Worker theo kết nối, dispatcher FIFO, timer, mutex và SQLite. `server/main.c`, ca ngắt kết nối, reconnect và nhiều client. | 1,7 | Bằng chứng TSan và reconnect khi đã đầy TCP theo báo cáo nghiệm thu. |
| Giao thức và truyền dòng byte | 2,0 | TCP UTF-8 có LF, giới hạn frame, gửi/nhận từng phần, thứ tự event và error. `net_framing.c`, `test_net_send`, `test_net_recv`, `test_net_error`, PROTOCOL. Các số trong payload là văn bản JSON. Port dùng `htons`. | 1,8 | Tích hợp gateway và trình diễn thực tế chưa thuộc mốc này. |
| Nghiệp vụ theo đề | 1,5 | Reception sequence, điều phối, điểm, loại và kết quả. `match.c`, kiểm thử chọn MAIN, gameplay và vòng đời trận. | 1,4 | Quyết định mở và phạm vi mạng xem ma trận truy vết. |
| Đúng đắn dưới tải và độ bền | 1,5 | Hồi quy 100 người, SQLite, framing, theo dõi FD và tài nguyên. | 0,9 | Cần kết quả soak đầy đủ và kiểm thử lỗi mạng theo báo cáo Prompt 16. |
| Tổ chức và trình bày mã | 1,0 | Tách framing, auth, engine, DB và CLI. Có đặc tả và fixture tái lập. | 0,7 | Điều phối chính còn tập trung trong `server/main.c`. |
| Bảo vệ và vấn đáp cá nhân | 2,0 | Giải thích kiến trúc, framing, luồng xử lý và sửa mã tại chỗ. | Chưa chấm | Giảng viên chấm theo từng người khi bảo vệ. |

Ước lượng **6,5/8** cho các tiêu chí có thể đánh giá từ Backend. Đây là đối chiếu kỹ thuật, chưa phải điểm đồ án hoặc kết quả chấm chính thức. [Nghiệm thu](P16_BACKEND_ACCEPTANCE_REPORT.md).


## Prompt 16E

Tự đánh giá lại **7,0/8**. Giữ 1,7 kiến trúc, 1,4 nghiệp vụ và 0,7 tổ chức mã. Giao thức từ 1,8 lên 2,0 nhờ bằng chứng TCP host-only Windows–Ubuntu và framing trên build cuối. Độ bền từ 0,9 lên 1,2 nhờ soak 60 phút của bản trước, số đo FIFO và trận 20 lượt đủ 100 người trên bản cuối. O05 và soak 16E vẫn là khoảng trống. Mốc p95 là mục tiêu kỹ thuật; 2 điểm bảo vệ do giảng viên đánh giá. [Báo cáo 16E](P16E_BACKEND_REMEDIATION_REPORT.md).
