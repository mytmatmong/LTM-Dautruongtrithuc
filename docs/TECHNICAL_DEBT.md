# Hạng mục kỹ thuật đang mở

Người dùng đồng ý tiếp tục tích hợp Gateway và Web trong khi hoãn nghiệm thu toàn bộ Backend 16/16E.

| Mục | Trạng thái |
| --- | --- |
| O01, O02, O03 | Chờ duyệt chính sách chủ phòng, thay đổi trong countdown và kết thúc kỹ thuật. |
| O05 | Trần C Server 100 socket vẫn áp dụng. Khi socket cũ im lặng còn giữ chỗ, cầu nối mới có thể bị C từ chối dù người chơi còn quyền thi. |
| Legacy | Chờ quyết định quy đổi kết quả luật cũ vào BXH tổng. |
| Sanitizer và bộ nhớ | TSan bị runtime Ubuntu chặn. Chưa chốt leak sau shutdown chờ toàn bộ worker. |
| Backpressure C Server | 24G kiểm FIFO C sát trần thành công. Ca mất mạng L3 bị chặn ở bước tạo network namespace riêng. |
| Chẩn đoán Gateway | C Server chưa gửi lý do riêng khi đóng TCP trước bản tin đầu. Gateway dùng `UPSTREAM_CLOSED_OR_FULL`; chỉ xác nhận đầy chỗ khi có bằng chứng bổ sung, như ca thứ 101 giữ đúng 100 TCP hoạt động. Các lỗi dự kiến trong fixture vẫn được đếm. [Prompt 17B](P17B_GATEWAY_TRANSPORT_REPORT.md) |
| Soak 16E | Đã đóng. Run cuối PASS, 3.622,03 giây, 85 trận, 8.500 kết quả, 29 reconnect. SQLite toàn vẹn và không có lỗi khóa ngoại. [Kết quả soak](P16E_BACKEND_REMEDIATION_REPORT.md#kết-quả-soak-bản-cuối). |
| Prompt 18C/18D | TLS/WSS và nghiệm thu bảo mật tạm hoãn theo quyết định người dùng. |
| Trình duyệt | Prompt 23 tích hợp lịch sử và phục hồi giữa trận sau khi route thay thế được nhận. Tải bằng 100 trình duyệt đồng thời và soak Web thuộc Prompt 24. [Phục hồi Web](FRONTEND_RECONNECT.md) |
| Phục hồi sau refresh hoặc restart C | Mã trận và ID chủ phiên chỉ ở bộ nhớ tab. Refresh cần đăng nhập lại từ đầu và không giữ dấu vết phục hồi. C restart tiếp tục đọc được lịch sử đã chốt, còn khôi phục trận ACTIVE là phạm vi riêng. [Giới hạn Prompt 23](P23_RESULTS_HISTORY_RECONNECT_REPORT.md) |
| Ubuntu VirtualBox QA | Người dùng đã khôi phục VM trước Prompt 22. SSH key hoạt động, các cổng QA 43311–43315 đã giải phóng, thư mục bằng chứng Prompt 21 vẫn còn. Nguyên nhân sự cố cũ chưa được xác định. [Môi trường Prompt 22](P22_GAMEPLAY_INTEGRATION_REPORT.md) |
| Deadline hiển thị và ACK gameplay | Bản tin bắt đầu câu cấp thời lượng tính ở trình duyệt từ lúc nhận. Sai số gồm độ trễ truyền. C Server tiếp tục quyết định hạn nhận thật. ACK lỗi thiếu scope, client tuần tự hóa từng loại thao tác trên một route và đóng route khi hết thời hạn chờ. [Hợp đồng Web](FRONTEND_GAMEPLAY.md) |
| Phản hồi phiên trên Web | C Server thay phiên cũ khi đăng nhập lại. Web phát hiện phiên đã đổi khi route cũ nhận `UNAUTHORIZED` hoặc mất kết nối. Giao thức hiện hành chưa có sự kiện thu hồi gửi chủ động. [Nghiệm thu Prompt 20](P20_AUTH_HOME_LEADERBOARD_REPORT.md) |

[Quyết định](DECISIONS.md) · [Báo cáo 16E](P16E_BACKEND_REMEDIATION_REPORT.md) · [Prompt 17](P17_GATEWAY_REPORT.md)

Prompt 24 nghiệm thu soak 30 phút với Gateway đặt trên Ubuntu QA. `UPSTREAM_CLOSED` ở các lượt Gateway Windows, Ready p95 1.113 ms và History p95 381,48–391,60 ms dưới tải vẫn là tồn đọng. Số Chromium chơi hết trận trên Windows là 25. Xem [giới hạn hệ thống](KNOWN_LIMITATIONS.md) và [báo cáo ổn định](SYSTEM_PERFORMANCE_REPORT.md).

Prompt 24G giữ số đo trên làm mốc lịch sử. Sáu lượt JOIN và ba trận Host-Only sau bản sửa đạt 0 lỗi giao vận. Tải Ready burst ở ba lượt Windows đạt p95 193,66–442,08 ms. Trong ba trận xác nhận, đáp án có 297 ACK với p95 889,33 ms, vượt mốc 200 ms. Đo History và O05 tiếp tục được theo dõi. [Hiệu năng 24G](P24G_PERFORMANCE_REPORT.md) · [Tái nghiệm thu](P24G_FINAL_REPORT.md)
