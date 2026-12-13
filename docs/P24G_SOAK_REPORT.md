# Prompt 24G — Soak 10 phút qua Host-Only

Tiêu chí thời lượng do người dùng cập nhật là tối thiểu **600 giây có tải**, với Gateway Windows kết nối C Server QA Ubuntu qua Host-Only. Tải gồm một Chromium thật và 99 bot WebSocket. Dùng ngân hàng chính thức trên DB QA. Sau khi đủ thời gian, chờ trận đang chơi chốt trước khi dừng. Các mốc báo cáo là khi bắt đầu đủ tải, 5 phút và 10 phút.

Các điều kiện về deadline V1.3, giao vận, CPU, RAM, thread, FD, TCP, WebSocket, hàng đợi, kết quả trận và SQLite vẫn áp dụng theo cùng kịch bản. Bài JOIN burst có nghiệm thu riêng. Soak theo nhóm 12 chỉ đo độ bền khi duy trì 100 người qua nhiều trận.

Ba trận xác nhận qua Host-Only exit 0 và ghi 300 kết quả, 5 lượt, 1 reconnect. SQLite trả `integrity_check=ok`, 0 lỗi khóa ngoại và 0 trận ACTIVE. Gateway QA trả 0 route, WS, TCP và byte chờ.

**PASS — nghiệm thu 10 phút.** Một phiên duy nhất đo **652,34 giây có tải** (10 phút 52,34 giây). Soak xác nhận đủ tải lúc **01:57:57 ngày 13/12/2026**. PID C Server 5912, Gateway Windows 38356 và runner Playwright 15400. Runner đã bắt đầu vòng cuối ngay trước ngưỡng 600 giây, chờ SQLite chốt trận và hoàn tất UI trước khi đóng. Playwright exit 0. Runner giữ 99 bot xuyên các trận và Chromium mở lại route trong 5 lần reconnect theo kịch bản.

| Mốc | Giây có tải | Trận chốt | Lượt SQLite | Kết quả cá nhân | TCP / WebSocket | Lỗi giao vận |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| Đủ tải lần đầu | 0 | 0 | 0 | 0 | 100 / 100 | 0 |
| 5 phút | 301,40 | 6 | 10 | 600 | 100 / 100 | 0 |
| 10 phút | 605,91 | 12 | 20 | 1.200 | 100 / 100 | 0 |
| Sau khi chốt và shutdown | 652,34 | 13 | 21 | 1.300 | 0 / 0 | 0 |

| Tài nguyên | Trong soak | Sau dừng |
| --- | --- | --- |
| C Ubuntu | CPU khoảng 11,23% một lõi giữa mẫu đầu và phút 10. RSS 30.764–34.296 KiB. Các mẫu ghi 103 thread, 107 FD và 100 TCP. | 15.932 KiB, 3 thread, 7 FD, 0 TCP. |
| Gateway Windows | CPU khoảng 2,85% một lõi giữa mẫu đầu và phút 10. RSS do runner ghi 69,14–76,07 MiB, 8–11 thread và 464–466 Windows handle. 100 WS, 100 TCP, 100 route. | 0 WS, TCP, route, byte chờ, overload và Transport Errors. Tiến trình exit 0. |
| Hàng đợi | FIFO C đỉnh toàn server 427 frame và 4.195.829 byte. Gateway đỉnh 190 byte tổng và 95 byte một route. | C ghi 0 overload. Gateway còn 0 byte chờ. |
| Máy Windows | RAM khả dụng thấp nhất 824.444 KiB trong 11 mẫu. | Chromium đóng context. |
| SQLite | 13 trận, mỗi trận đủ 100 kết quả cá nhân, 21 lượt và 1.000 câu hỏi hoạt động. | `integrity_check=ok`, `foreign_key_check` rỗng, 0 trận ACTIVE. Kiểm tra exit 0. |

Gateway chuyển 4.226 request, 62.047 event và 319.546.814 byte event. Ghi nhận 105 lượt đóng mã 1000 gồm 5 lần reconnect và 100 lần đóng cuối bài. Runner thu 1.287 mẫu ACK đáp án của bot với p95 **444,62 ms**. Số đo vượt ngưỡng PERF03, được giữ trong [báo cáo hiệu năng](P24G_PERFORMANCE_REPORT.md).

Bằng chứng gốc nằm trong `build/p24g/soak.log`, `soak-minute.jsonl`, `soak-sqlite.json` và `soak.status`. Snapshot Ubuntu là `/home/van/LTM-Arena100-p24g/run.jJlEbFiS/`, DB `candidate-43955.db` và log `candidate-43955.log`. Các log thất bại và kết quả 30 phút của Prompt 24 vẫn ở `build/p24/` và [báo cáo Prompt 24](P24_FINAL_ACCEPTANCE_REPORT.md).

SHA-256 ngân hàng câu hỏi dùng trong fixture là `67f31461d803ccd77ce119096880ea5494bf324febb35fc25b1c3829d07d3667`. Runner dùng bản ngân hàng tại máy QA để chọn đáp án và đối chiếu nội dung đã nhận. File này ở ngoài bundle frontend.
