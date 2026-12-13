# Prompt 24G — Chẩn đoán lỗi giao vận

## Bằng chứng trước bản sửa

Prompt 24 ghi 1 `UPSTREAM_CLOSED` qua tunnel sau 54 trận, 4 lỗi JOIN đồng loạt qua Host-Only và 15 lỗi JOIN theo nhóm 12 qua Host-Only. Các log gốc còn trong `build/p24/`. Bài soak 30 phút qua Gateway Ubuntu giữ kết quả đã nghiệm thu trong [báo cáo Prompt 24](P24_FINAL_ACCEPTANCE_REPORT.md).

Snapshot baseline 24G giữ đường gửi 25 ms và bổ sung telemetry. Trên Windows Gateway–Ubuntu Host-Only, một trong ba lượt burst và một trong ba lượt theo nhóm 12 thất bại ở JOIN. C ghi `origin=dispatcher_send error=110` (ETIMEDOUT) cho các socket đang phục vụ trong khi FIFO từng route còn xa trần 2 MiB. Một mẫu route 19 có 3 frame, 30.556 byte. Gateway ghi đóng WS 1011 sau TCP upstream đóng, với 0 overload. Đồng bộ các cặp bằng cổng TCP cục bộ Windows và cổng peer mà C nhìn thấy. Nhật ký gồm topology, pha, ID route, thời điểm, nguồn đóng, errno và hàng đợi.

Dispatcher cũ giữ một luồng gửi chung. Khi socket tạm hết chỗ trong buffer, dispatcher chờ trên riêng socket đó rồi shutdown toàn bộ route nếu vượt 25 ms. Hành vi này giải thích các lần upstream đóng có đối chiếu. Nguyên nhân ở mức TCP hoặc lịch lập lịch máy ảo khiến từng socket đầy chưa được xác định riêng. Các log đang có cũng không đủ để quy mọi lần đóng từ Prompt 24 về cùng nguyên nhân.

## Các bản thử và cách khắc phục

Bản thử đầu chuyển dispatcher sang gửi nonblocking trên Ubuntu và luân phiên route, giữ offset đầu FIFO cho lần gửi tiếp. Một trong ba burst và một trong ba ca theo nhóm 12 đạt. Có lượt một route kết thúc giữa frame và Gateway báo `UPSTREAM_TRUNCATED_FRAME`. Một log C khác ghi đỉnh 4.949 frame và 35.173.415 byte chờ toàn server. Ghi lại kết quả bản thử đầu trong `build/p24g/transport-host.status`.

Bản sửa tiếp theo gộp hai snapshot JOIN liên tiếp còn nguyên trong đuôi FIFO của thành viên đã có trong lobby. Snapshot của người vừa vào và các ACK vẫn được xếp riêng. Socket ghi dở tiếp tục từ đúng vị trí, worker chờ dispatcher nhả quyền trước khi đóng descriptor, và giới hạn FIFO vẫn được áp dụng cho cả frame ghi dở. Phản hồi riêng và sự kiện chuyển pha giữ thứ tự xếp hàng.

| Host-Only, cùng Gateway Windows | Trước sửa đã tái hiện | Sau gộp snapshot |
| --- | --- | --- |
| JOIN burst 100 | 2/3 lượt đầu exit 0 | 3/3 exit 0 |
| JOIN nhóm 12, tổng 100 | 2/3 lượt đầu exit 0 | 3/3 exit 0 |
| JOIN burst 2/10/25/50/75 | 5/5 exit 0 | 5/5 exit 0 |

Các lượt của bản gộp có 0 lỗi giao vận và 0 WS/TCP/route/byte chờ khi shutdown. Runner bản gộp phát lệnh JOIN cho đủ 100 người trong cùng một lượt burst. Lượt baseline đầu phát JOIN của chủ trước, sau đó phát đồng thời 99 lệnh còn lại. Kết quả baseline chạy cùng runner 100 lệnh được ghi riêng trong `build/p24g/baseline-exact.status`.

Baseline cùng runner đạt 2/3 lượt burst và 0/3 lượt nhóm 12. Trong log baseline đợt đầu, phía Windows ghi cổng cục bộ 64059 lúc 18:41:54,747 UTC. C ghi cùng cổng ở route 19, pha lobby, 100 kết nối, 3 frame/30.556 byte và errno 110. Cặp cổng 64036 và route 8 ghi 4 frame/40.741 byte. Các mốc `monotonic_ns` ở C chỉ dùng để sắp thứ tự nội bộ.
