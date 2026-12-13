# Hướng dẫn chơi Đấu trường 100

1. Mở địa chỉ Web do người quản lý cung cấp. Ở máy vận hành, địa chỉ mặc định là `http://127.0.0.1:5173`.
2. Đăng ký, rồi đăng nhập bằng tài khoản của mình. Trang chủ dẫn tới phòng chờ, BXH tổng và lịch sử.
3. Vào phòng chờ và chọn **Sẵn sàng**. Chủ phòng bắt đầu khi phòng có ít nhất hai người và tất cả đã Ready. Đếm ngược kéo dài 10 giây.
4. Trả lời câu chọn MAIN trong 15 giây. Máy chủ xác định người đúng nhanh nhất và công bố vai trò.
5. Trong lượt thi, chọn phương án rồi xác nhận trước khi hết thời gian. SUB có 15 giây và MAIN có 30 giây. MAIN có thể bỏ qua một lần theo luật. Máy chủ công bố điểm và người còn thi, rồi điều phối đổi MAIN hoặc kết thúc.
6. Xem điểm mang về và thứ hạng khi trận chốt. Dùng **Lịch sử thi đấu** để mở lại chi tiết, hoặc **Bảng xếp hạng tổng** để xem điểm tích lũy.

Nếu mất kết nối giữa trận, đăng nhập lại cùng tài khoản và dùng nút vào lại trận nếu giao diện cung cấp. Backend tính thời gian còn lại và quyền trả lời. Khi đủ 100 socket, route cũ im lặng có thể làm phiên mới phải chờ slot. [Luật V1.3](GAME_RULES.md) · [Giới hạn reconnect](KNOWN_LIMITATIONS.md)
