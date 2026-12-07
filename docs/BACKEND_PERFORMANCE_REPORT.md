# Đo tải Backend V1.3

Ubuntu VM kernel 6.8.0-149-generic, 2 vCPU, 3.915 MiB RAM, SQLite 3.45.1. Client Python và C Server cùng VM qua TCP loopback. Mỗi hàng dưới đây là một lần chạy trước và một lần sau với cùng fixture, tách khỏi soak. JOIN và Ready có 100 mẫu mỗi chỉ số, ACK vòng chính có 97 mẫu, mỗi truy vấn DB có 100 mẫu trên 10.000 dòng placement. Số liệu phản ánh cả lập lịch và đọc event của client.

| Điểm đo | Trước | Sau | Mục tiêu đã đo |
| --- | --- | --- | --- |
| JOIN p50 / p95 / p99 / max | 21,25 / 95,31 / 114,11 / 128,63 ms | 17,97 / 80,45 / 87,22 / 124,91 ms | Số đo tham chiếu |
| Ready burst p50 / p95 / p99 / max | 4.512,79 / 5.625,71 / 5.660,15 / 5.671,33 ms | 3.014,12 / 4.414,54 / 4.496,07 / 4.502,36 ms | **FAIL** p95 dưới 500 ms |
| ACK lượt chính p50 / p95 / p99 / max | 32,55 / 91,50 / 106,05 / 109,16 ms | 25,61 / 45,51 / 53,28 / 63,07 ms | **PASS** p95 dưới 200 ms |
| Selection ACK p95 | 55,79 ms | 65,04 ms | Dưới 200 ms |
| History p50 / p95 / max | 122,87 / 193,34 / 250,48 ms | 75,41 / 196,76 / 259,49 ms | **PASS** p95 dưới 200 ms |
| BXH p50 / p95 / max | 682,73 / 1.209,92 / 1.317,68 ms | 584,93 / 1.201,22 / 1.280,73 ms | **FAIL** p95 dưới 500 ms |
| Pha đếm ngược quan sát | 10.145,65 ms | 10.075,99 ms | Duy trì luật 10 giây |

Thay đổi thử trên đường chạy chính gồm bật `TCP_NODELAY` trên socket được chấp nhận và materialize danh sách trận V1.3 đã hoàn tất trước khi gom điểm. BXH vẫn dùng phép cộng toàn bộ placement đủ điều kiện và cách xếp hạng cũ. Schema không đổi. Chênh lệch BXH p95 nhỏ, chưa đủ cơ sở coi đó là mức cải thiện ổn định. CTE tránh kiểm tra điều kiện FINISHED theo từng placement nhưng vẫn quét lại lịch sử cho mỗi yêu cầu. History dùng index `idx_placements_user_match`.

Burst Ready tạo một snapshot roster cho mỗi lần đổi Ready. Với 100 người, mỗi route có nhiều bản cập nhật để đọc; cửa sổ đo gồm cả việc xử lý các frame đứng trước ACK. Chưa có đo riêng thời gian đợi và độ sâu FIFO. Việc thay đổi số event roster cần kiểm tra hợp đồng giao thức và các client.

Sau tối ưu, 100 kết nối đăng nhập, vào phòng, Ready, nhận lựa chọn và kết quả lượt timeout. Frame lớn nhất 13.782 byte, ghi nhận 0 JSON lỗi và 0 frame thiếu LF. CPU trung bình của mẫu TCP là 46,6% so với 47,8%. RSS mẫu 22.084 KiB so với 22.656 KiB; sau đóng client quay về 3 thread, 7 FD, 0 TCP. Mẫu DB dùng 32.388 KiB RSS, 103 thread và 107 FD, CPU trung bình 65,6%; DB 122.880 byte và WAL 3.967.592 byte. RSS là ảnh chụp tại thời điểm đo, chưa đủ để kết luận về rò rỉ.

Log đối chứng dưới `/home/van/LTM-Arena100-p16/`. Baseline `C.before.purv9LZZ/{network,db,qa}.log`, sau tối ưu `C.after.nP7XTtKI/{network,db,qa}.log`. Chuỗi tải và soak cùng dùng thư mục sau tối ưu nhưng chạy sau hai phép đo trên.

## Phạm vi chưa đủ mẫu

Chưa có p95 reconnect từ đủ mẫu, p99 DB, ngưỡng FIFO trong tình trạng đầy hay phép đo trên đường truyền ngoài VM. Proxy im lặng là ca riêng trong [báo cáo bảo mật](BACKEND_SECURITY_REPORT.md).


## Prompt 16E

16E bổ sung gộp Ready snapshot, cache SQLite TEMP theo phiên bản và đo peak FIFO. Đo cô lập với 100 người cho Ready ACK p95 từ 4.118,69 xuống 114,61 ms và BXH từ 1.149,31 xuống 128,40 ms. Roster hội tụ 368,39 ms. History 168,44 ms và ACK đáp án 50,66 ms ở bản cuối. [Số liệu 16E](P16E_BACKEND_REMEDIATION_REPORT.md).
