# Hạng mục kỹ thuật đang mở

Người dùng đồng ý tiếp tục tích hợp Gateway và Web trong khi hoãn nghiệm thu toàn bộ Backend 16/16E.

| Mục | Trạng thái |
| --- | --- |
| O01, O02, O03 | Chờ duyệt chính sách chủ phòng, thay đổi trong countdown và kết thúc kỹ thuật. |
| O05 | Trần C Server 100 socket vẫn áp dụng. Khi socket cũ im lặng còn giữ chỗ, cầu nối mới có thể bị C từ chối dù người chơi còn quyền thi. |
| Legacy | Chờ quyết định quy đổi kết quả luật cũ vào BXH tổng. |
| Sanitizer và bộ nhớ | TSan bị runtime Ubuntu chặn. Chưa chốt leak sau shutdown chờ toàn bộ worker. |
| Backpressure C Server | Chưa đạt phạm vi kiểm thử FIFO bão hòa hoặc mất gói L3. |
| Soak 16E | Đã đóng. Run cuối PASS, 3.622,03 giây, 85 trận, 8.500 kết quả, 29 reconnect. SQLite toàn vẹn và không có lỗi khóa ngoại. [Kết quả soak](P16E_BACKEND_REMEDIATION_REPORT.md#kết-quả-soak-bản-cuối). |

[Quyết định](DECISIONS.md) · [Báo cáo 16E](P16E_BACKEND_REMEDIATION_REPORT.md) · [Prompt 17](P17_GATEWAY_REPORT.md)
