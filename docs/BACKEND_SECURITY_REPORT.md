# Rà soát bảo mật Backend V1.3

## Kết quả trên Ubuntu

- **PASS.** Authentication E2E từ chối dùng phiên hợp lệ trên socket chưa LOGIN để JOIN hoặc LOGOUT, giữ phiên gốc hoạt động. Router chỉ chấp nhận một khóa `type` cấp gốc trong JSON object hợp lệ. Ca có `type` trong object con và ca trùng khóa cấp gốc đều bị từ chối.
- **PASS.** Reconnect E2E với 100 người xác nhận snapshot, quyền vai, phiên thay thế và chat. Lịch sử cá nhân yêu cầu phiên và quyền tham gia trận đã kết thúc. Truy vấn giá trị do người dùng gửi qua SQLite dùng parameter binding.
- **PASS trong các ca đã chạy.** ASan chạy reconnect và nhiều trận liên tiếp với phát hiện lỗi địa chỉ; UBSan chạy ca timeout. LeakSanitizer của server chưa được đo vì fixture dừng bằng tín hiệu.
- **BLOCKED.** TSan lần đầu hết hạn ở bước fixture đợi số thread khởi động. Lần chạy trực tiếp Auth E2E xác nhận runtime Ubuntu dừng với `ThreadSanitizer: unexpected memory mapping` trước khi phục vụ TCP. Chưa có kết luận về race từ TSan.

Log nằm dưới `/home/van/LTM-Arena100-p16/B.rB1sskSn/`. Tổng hợp trong `qa.log`; ca sanitizer có kết quả riêng trong `address.status`, `undefined.status`, `thread.status`.

## Vấn đề còn mở

| Mức | Quan sát | Kết luận |
| --- | --- | --- |
| Cao | Tại trần 100 socket, hai route MAIN/SUB dừng chuyển tiếp vẫn giữ chỗ; server gạt socket thay thế. Thử nghiệm proxy không gửi FIN/RST. | **FAIL** phục hồi tự động trong điều kiện đã đo. Đợi chốt chính sách dung lượng O05. |
| Cao nếu công khai cổng | TCP trực tiếp truyền thông tin xác thực và session qua kênh chưa mã hóa. | Theo phạm vi Ubuntu trong mạng riêng; chưa đủ điều kiện mở cổng TCP trực tiếp ra Internet. |
| Cao nếu chạy server Windows | Nhánh C Windows chứa bộ băm dự phòng kiểu dummy trong `auth_crypto.c`. | Server chấm và vận hành trên Ubuntu; chưa nghiệm thu binary C Windows. |
| Trung bình | Slot TCP có thể được chiếm bởi socket chưa xác thực; chưa có kiểm soát riêng số lần LOGIN trên mỗi nguồn. | Cần chốt biên xác thực, admission và chính sách giới hạn trước khi mở truy cập công khai. |

Proxy làm im lặng dữ liệu ứng dụng nhưng hệ điều hành vẫn ACK TCP. Ubuntu từ chối tạo network namespace không đặc quyền; mất gói L3 thực tế **NOT TESTED**. Trong ca proxy, 100 người đã vào trận, cả hai slot giữ trong 15,37 giây. Nhả một route là thao tác kiểm thử có chủ đích. MAIN quay lại khi còn 14.521 ms và kết quả là `MAIN_CORRECT`. SUB quá hạn bị từ chối. Các câu trả lời đã nhận vẫn được giữ.

Đường xử lý trận đọc và sửa state dưới mutex trận, phân quyền theo socket và phiên. FIFO có đường dọn trước khi tái sử dụng slot. Worker SQLite nhả mutex trước khi xếp phản hồi TCP. Các kết quả stress và sanitizer chỉ bao phủ những nhánh thực sự chạy.


## Prompt 16E

16E kiểm thử lại các sanitizer và giới hạn route. O05 vẫn chờ phê duyệt; chế độ bind host-only đã kiểm thử trên VM dùng địa chỉ cụ thể. [Kết quả 16E](P16E_BACKEND_REMEDIATION_REPORT.md).
