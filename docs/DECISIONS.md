# Quyết định Arena100

## Đã phê duyệt trong V1.3

| ID | Quyết định |
| --- | --- |
| D01 | Hết câu hỏi hợp lệ: MAIN/SUB còn quyền giữ toàn bộ điểm tích lũy làm điểm mang về; người bị loại nhận 0. Không phát lại câu đã dùng. Tách lỗi DB/hệ thống khỏi hết câu hỏi. |
| D02 | BXH khi hết câu hỏi theo điểm mang về và quy tắc đồng hạng mục 17. Tốc độ trả lời, thời điểm đăng ký, user_id và số thứ tự không được dùng để phá đồng hạng. |
| D03 | BXH tổng cộng điểm mang về từ các trận kết thúc hợp lệ, tính mỗi kết quả một lần và giữ dữ liệu sau restart. Tổng bằng nhau thì đồng hạng. Trận đang diễn ra hoặc chưa kết thúc hợp lệ không đóng góp điểm, người bị loại đóng góp 0. |
| D04 | Chỉ chủ phòng được gửi yêu cầu bắt đầu. C Server kiểm tra quyền và các điều kiện, từ chối yêu cầu không hợp lệ. |
| D05 | Đếm ngược 10 giây chỉ khi có 2–100 người, tất cả kể cả chủ phòng đã Ready, chủ phòng gửi hợp lệ và chưa có trận đang diễn ra. C Server quản lý Ready và kiểm tra lại điều kiện trước khi bắt đầu. |
| D06 | Một phòng, một trận tại một thời điểm, 2–100 người mỗi trận, không có khán giả. Phân tách Room, Player, Match và Game State ở mức cần cho phạm vi hiện tại. |

Xem [luật hiện hành](GAME_RULES.md) cho nội dung đầy đủ.

## Chờ người dùng quyết định

| ID | Vấn đề |
| --- | --- |
| O01 | Chủ phòng rời phòng hoặc mất kết nối. Chưa có quy tắc chuyển quyền, giữ quyền hoặc xử lý yêu cầu đang chờ. |
| O02 | Người chơi hủy Ready, rời phòng, mất kết nối hoặc tham gia trong đếm ngược. Chưa chốt hành vi cho từng biến động. Vẫn áp dụng kiểm tra lại theo luật trước khi bắt đầu. |
| O03 | Xử lý trận bị hủy, lỗi hệ thống/lỗi lưu trữ và tiêu chí chi tiết xác định kết quả hợp lệ trong các tình huống đó. |
| O05 | Phân biệt trần 100 người thi và dung lượng transport dùng để xác thực reconnect khi 100 socket vẫn tồn tại. Chờ quyết định cơ chế nhận kết nối thay thế, phát hiện route im lặng và bảo vệ slot chờ xác thực. |

Chưa phát hiện xung đột giữa V1.3 và yêu cầu bắt buộc của Đề 4 qua đối chiếu tài liệu.

## Ranh giới an toàn khi còn chờ O01 và O02

Prompt 09 chưa chốt chính sách kế nhiệm chủ phòng hoặc thay đổi roster trong countdown. Khi chủ phòng còn ở phòng cùng người khác, yêu cầu rời phòng chủ động trả `HOST_POLICY_PENDING`. Nếu mất kết nối, route được dọn, phòng không tự thăng chủ và thao tác bắt đầu bị chặn. Phòng trống không giữ quyền chủ cũ.

Các yêu cầu JOIN, LEAVE và Ready trong COUNTDOWN trả `INVALID_STATE`. Khi kết nối buộc phải đóng hoặc thành viên không còn phiên hợp lệ, server kiểm tra lại ở mốc cuối và không khởi trận từ snapshot cũ. Phòng quay về WAITING và phát roster hiện thời. Chưa định nghĩa thông báo hủy riêng, quyền thay host, cho phép vào giữa countdown hay cách khôi phục quyền sau khi chủ cũ quay lại. Các điểm này vẫn chờ phê duyệt, kể cả phương án giữ hoặc reset Ready khi áp dụng chính sách hủy chính thức.

## Ranh giới Prompt 10 khi còn chờ O03

Hết câu, lỗi dữ liệu hoặc lỗi truy vấn trong pha chọn đi vào dừng kỹ thuật với lý do cụ thể. Phần kết thúc chính thức theo D01/D02 thuộc Prompt 13. Khi mất route trong pha chọn, server giữ roster và quyền thi. Nếu MAIN đã được chọn mà mất kết nối trước lượt đầu, server dừng kỹ thuật và giữ nguyên kết quả chọn. Chính sách phục hồi kết nối thuộc Prompt 14.

## Dữ liệu lịch sử khác phiên bản

Chính sách quy đổi và cộng các trận luật cũ vào BXH tổng chờ người dùng duyệt. Prompt 15 bảo toàn các dòng lịch sử cũ và chỉ truy vấn kết quả V1.3 đã chốt, gồm kết quả được ghi bởi Prompt 13–14. Các dòng cũ thiếu kết quả V1.3 tiếp tục giữ đơn vị gốc.

## Phương án chờ duyệt sau 16E

| Mục | Hiện trạng và hệ quả | Các phương án | Đề xuất, ảnh hưởng tới luật và client |
| --- | --- | --- | --- |
| O01 | Host rời chủ động khi còn người trả `HOST_POLICY_PENDING`; mất route khiến phòng có thể thiếu host. | Giữ quyền có thời hạn; chuyển cho thành viên kế tiếp; giải tán phòng. | Chuyển chủ theo thứ tự vào phòng khi mất kết nối đã được xác nhận. D04 vẫn chỉ cho host bắt đầu. Gateway và UI cần đọc host mới từ roster. |
| O02 | Server từ chối JOIN/LEAVE/Ready trong countdown và kiểm tra lại kết nối trước khi bắt đầu. | Hủy khi roster không còn hợp lệ; tạm dừng; tiếp tục nếu còn đủ điều kiện sau thay đổi. | Hủy countdown về WAITING khi roster đã chốt mất tính hợp lệ; chờ phê duyệt việc giữ hay reset Ready. D05 vẫn kiểm tra đủ người, Ready và host. UI cần sự kiện hủy và roster. |
| O03 | Trận lỗi lưu trữ được báo lỗi kỹ thuật và không cộng điểm. Cách giải phóng phòng sau lỗi vẫn cần quy định. | Đóng trận lỗi và trả người về; thử lại có kiểm soát; chờ xử lý thủ công. | Chỉ cho BXH đọc kết quả đã commit; chốt thông báo, dữ liệu audit và cách về phòng khi lỗi. Ảnh hưởng luồng lỗi của Gateway/UI, giữ D03. |
| O05 | 100 worker/socket và 100 người thi cùng chạm trần. Route còn TCP có thể giữ slot trong thời gian thi. | A heartbeat với trần hiện tại; B tách admission TCP, ví dụ 128 socket với 28 chỗ dự phòng; C kết hợp heartbeat và dung lượng tạm. | Đề xuất B trước, quota chờ xác thực, hạn xác thực, chặn người thứ 101 vào phòng và thu hồi route cũ theo session/generation. Heartbeat có thể bổ sung sau. D06 vẫn trần 100 người thi; Gateway/UI phải LOGIN rồi RECONNECT trên route mới. |
| Legacy | Dữ liệu cũ còn trong DB, truy vấn BXH tổng dùng kết quả V1.3 hợp lệ. | Giữ riêng; cung cấp bộ lọc lịch sử; quy đổi theo công thức được duyệt. | Giữ riêng trong lúc chờ công thức, UI ghi nhận phiên bản dữ liệu nếu hiển thị. D03 được áp dụng cho tập V1.3 hiện tại. |

128 TCP là phương án thiết kế cần duyệt. Đề 4 giới hạn người chơi trong một ván ở 100. Nếu môn học cũng áp trần transport 100, dùng phương án A hoặc xin giảng viên xác nhận trước khi tăng số socket. Keepalive hiện tại không phát hiện proxy còn ACK TCP; heartbeat cần ràng buộc hạn phù hợp deadline và chính sách mất kết nối.

## Tiêu chí thời lượng Prompt 24G

Người dùng duyệt mốc tối thiểu 600 giây có tải cho bài 24G ngày 13/12/2026. Kiến trúc là Gateway Windows – C Server Ubuntu Host-Only với 1 Chromium thật và 99 bot WebSocket. Chốt trận cuối rồi dừng. Báo cáo ở lúc bắt đầu, phút 5 và phút 10. Bài soak 30 phút của Prompt 24 giữ nguyên kết quả và phạm vi nghiệm thu. [Báo cáo soak](P24G_SOAK_REPORT.md)

## Chốt phiên bản đồ án ở Prompt 25

Ngày 13/12/2026, người dùng chọn chốt Arena100 V1.3 tại candidate Prompt 24G và chuyển Prompt 25. Người dùng chấp nhận Ready ACK, History, ACK đáp án và hội tụ roster còn FAIL theo ngưỡng đã đặt, với điều kiện báo cáo giữ các kết quả thực đo. Prompt 24H không nằm trong lộ trình đã chốt. O01–O03, O05, legacy và kiểm thử L3 giữ trạng thái hiện tại. [Kết quả 24G](P24G_FINAL_REPORT.md)
