# Tóm tắt đồ án Arena100 V1.3

Đấu trường 100 là gameshow Web 2D cho 2–100 người trong một phòng. C Server xử lý mạng và điều phối luật V1.3, SQLite lưu phiên và kết quả, Node.js Gateway nối WebSocket với TCP, React hiển thị luồng chơi. CLI C hỗ trợ thử giao thức trực tiếp. [Kiến trúc](ARCHITECTURE.md) · [Giao thức](../PROTOCOL.md) · [Luật](GAME_RULES.md)

| Bằng chứng | Kết quả |
| --- | --- |
| WebSocket | Đã nghiệm thu 100 người |
| Chromium độc lập | 25 người hoàn thành một trận |
| Soak Prompt 24 | 1.887,76 giây qua Gateway Ubuntu, 39 trận và 3.900 kết quả cá nhân |
| Soak Prompt 24G | 652,34 giây qua Gateway Windows–Ubuntu Host-Only, 13 trận, 1.300 kết quả cá nhân và 5 reconnect |
| Phạm vi hạn chế | Ready ACK, History, ACK đáp án và hội tụ roster còn FAIL. O05 và ca L3 còn BLOCKED. TLS/WSS chưa triển khai. |
| Barem | Tự đánh giá kỹ thuật 7,3/8. Giảng viên chấm điểm chính thức và phần bảo vệ. |

Người dùng chấp nhận các giới hạn để chốt bản 24G ở Prompt 25. Các kết quả gốc giữ nguyên trạng thái. [Quyết định](DECISIONS.md) · [Báo cáo 24G](P24G_FINAL_REPORT.md) · [Báo cáo bàn giao](P25_FINAL_SUBMISSION_REPORT.md)
