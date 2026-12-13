# Giới hạn Arena100 V1.3

Ngày 13/12/2026 người dùng chấp nhận chốt đồ án với bốn ngưỡng hiệu năng 24G còn FAIL. O05 và ca mất mạng L3 còn BLOCKED. TLS/WSS chưa triển khai. Các trạng thái gốc của 24G giữ nguyên. [Quyết định](DECISIONS.md) · [Số đo](P24G_PERFORMANCE_REPORT.md)

Prompt 24G xác nhận có thể hoàn thành các ca JOIN và ba trận qua Gateway Windows–Ubuntu sau bản sửa. Nghiệm thu độ trễ và độ bền theo từng topology được ghi trong [báo cáo 24G](P24G_FINAL_REPORT.md). O05 giữ trạng thái chờ duyệt. Ca L3 chưa chạy vì VM từ chối network namespace QA không đặc quyền.

| Mục | Hành vi và phạm vi |
| --- | --- |
| O01 | Quyền chủ phòng khi rời hoặc mất kết nối còn chờ duyệt. Server có thể trả `HOST_POLICY_PENDING`, phòng không tự chuyển chủ. |
| O02 | JOIN, LEAVE và đổi Ready bị từ chối trong countdown. C kiểm tra lại điều kiện khi hết đếm ngược. Chính sách cho từng biến động còn mở. |
| O03 | Lỗi SQLite khi chốt rollback và có thông báo kỹ thuật. Chính sách thoát trận hoặc phục hồi sau lỗi vẫn chờ. |
| O05 | Nối lại hoạt động khi route cũ nhả slot. Khi TCP còn đủ 100 socket và route cũ im lặng tiếp tục giữ chỗ, route thay thế bị từ chối. |
| Legacy | Dữ liệu cũ giữ nguyên. BXH tổng chỉ lấy kết quả V1.3 đã chốt đúng quy định. |
| Refresh và C restart | Refresh mất dấu vết phục hồi trong tab. Restart C vẫn đọc được trận đã chốt. Trận ACTIVE chưa được phục hồi. |
| Ngân hàng | Validation kiểm cấu trúc, phân bổ và trùng lặp. Rà soát học thuật từng câu chưa hoàn tất. C đọc câu active theo ID, có thể thấy cùng trình tự giữa các trận. |
| Tài nguyên | 24G kiểm FIFO C sát trần và route đối chứng thành công. TSan và leak sau shutdown đầy đủ cần bằng chứng riêng. Mất mạng tầng L3 vẫn BLOCKED. |
| Tải Windows | 25 Chromium chơi hết trận. Nấc 50 dừng sau 35 context đã xác thực vì RAM còn 890 MiB. Bằng chứng 100 người đến từ bài WebSocket và ca hỗn hợp. |
| Độ trễ tải đồng thời | 24G đo Ready p95 806,02 ms và roster 1.809,71 ms ở runner WebSocket 100 người. History p95 qua WebSocket ở 10.000 kết quả còn 381,35–426,81 ms. ACK đáp án trong soak Host-Only có p95 444,62 ms. [Hiệu năng 24G](P24G_PERFORMANCE_REPORT.md) |
| 100 route xuyên Windows–Ubuntu | Prompt 24 giữ bằng chứng thất bại qua tunnel và Host-Only. Prompt 24G đạt ba lượt JOIN đồng loạt, ba lượt nhóm 12, ba trận xác nhận và soak Host-Only 652,34 giây. [Kết quả 24G](P24G_SOAK_REPORT.md) |
| Mạng | Một phòng và tối đa 100 người. TLS/WSS và 18C/18D tạm hoãn. Web và Gateway dùng loopback, C dùng Host-Only. |

[Quyết định đầy đủ](DECISIONS.md) · [Technical Debt](TECHNICAL_DEBT.md) · [Hiệu năng và độ bền](SYSTEM_PERFORMANCE_REPORT.md)
