PRAGMA foreign_keys = ON;

BEGIN TRANSACTION;

-- Xóa các câu hỏi cũ và đặt lại bộ đếm ID (nếu rounds chưa tham chiếu)
DELETE FROM questions;
DELETE FROM sqlite_sequence WHERE name = 'questions';

-- 30 câu hỏi kiến thức tổng hợp (Ai là triệu phú / Đường lên đỉnh Olympia)
INSERT INTO questions (content, options_json, correct_choice, is_active) VALUES
('Đỉnh núi nào cao nhất Việt Nam và được mệnh danh là "Nóc nhà Đông Dương"?', '{"A":"Fansipan","B":"Pu Si Lung","C":"Ngọc Linh","D":"Bạch Mã"}', 'A', 1),
('Hành tinh nào trong Hệ Mặt Trời nằm gần Mặt Trời nhất?', '{"A":"Sao Kim","B":"Sao Thủy","C":"Sao Hỏa","D":"Trái Đất"}', 'B', 1),
('Tác phẩm "Truyện Kiều" của đại thi hào Nguyễn Du được viết theo thể thơ nào?', '{"A":"Thất ngôn bát cú","B":"Song thất lục bát","C":"Lục bát","D":"Thơ tự do"}', 'C', 1),
('Nguyên tố hóa học nào có ký hiệu là Au trong bảng tuần hoàn?', '{"A":"Bạc","B":"Nhôm","C":"Đồng","D":"Vàng"}', 'D', 1),
('Vị vua nào đã dời đô từ Hoa Lư ra thành Đại La và đổi tên thành Thăng Long vào năm 1010?', '{"A":"Lý Thái Tổ","B":"Lê Lợi","C":"Trần Nhân Tông","D":"Đinh Tiên Hoàng"}', 'A', 1),
('Con sông nào dài nhất thế giới chảy qua châu Phi?', '{"A":"Sông Amazon","B":"Sông Nile","C":"Sông Mê Kông","D":"Sông Danube"}', 'B', 1),
('Trong cơ thể người, cơ quan nào đóng vai trò chính trong việc bơm máu đi khắp cơ thể?', '{"A":"Phổi","B":"Gan","C":"Tim","D":"Thận"}', 'C', 1),
('Quốc gia nào có diện tích lớn nhất thế giới?', '{"A":"Canada","B":"Trung Quốc","C":"Hoa Kỳ","D":"Nga"}', 'D', 1),
('Tác giả của bức danh họa nổi tiếng "Mona Lisa" là ai?', '{"A":"Leonardo da Vinci","B":"Pablo Picasso","C":"Vincent van Gogh","D":"Michelangelo"}', 'A', 1),
('Thành phố nào của Việt Nam được mệnh danh là "Thành phố ngàn hoa"?', '{"A":"Nha Trang","B":"Đà Lạt","C":"Huế","D":"Sa Pa"}', 'B', 1),
('Trong cờ vua, quân cờ nào có thể đi chéo không giới hạn số ô trên bàn cờ?', '{"A":"Quân Xe","B":"Quân Mã","C":"Quân Tượng","D":"Quân Tốt"}', 'C', 1),
('Đơn vị đo cường độ dòng điện trong hệ đo lường quốc tế SI là gì?', '{"A":"Vôn (V)","B":"Ôm (Ω)","C":"Oát (W)","D":"Ampe (A)"}', 'D', 1),
('Vịnh Hạ Long thuộc tỉnh nào của nước ta?', '{"A":"Quảng Ninh","B":"Hải Phòng","C":"Thanh Hóa","D":"Nghệ An"}', 'A', 1),
('Khí nào chiếm tỷ lệ phần trăm thể tích lớn nhất trong khí quyển Trái Đất?', '{"A":"Oxy","B":"Nitơ","C":"Cacbonic","D":"Argon"}', 'B', 1),
('Thế vận hội Olympic hiện đại đầu tiên vào năm 1896 được tổ chức tại thành phố nào?', '{"A":"Paris","B":"London","C":"Athens","D":"Rome"}', 'C', 1),
('Nhạc sĩ nào là tác giả của bài hát "Tiến quân ca" - Quốc ca nước Cộng hòa Xã hội Chủ nghĩa Việt Nam?', '{"A":"Phạm Tuyên","B":"Trịnh Công Sơn","C":"Đỗ Nhuận","D":"Văn Cao"}', 'D', 1),
('Một năm nhuận theo Dương lịch có bao nhiêu ngày?', '{"A":"366 ngày","B":"365 ngày","C":"364 ngày","D":"367 ngày"}', 'A', 1),
('Loài động vật nào sau đây là động vật có vú nhưng biết bay?', '{"A":"Chim cánh cụt","B":"Con dơi","C":"Đà điểu","D":"Bồ câu"}', 'B', 1),
('Quần đảo Trường Sa thuộc tỉnh/thành phố nào của Việt Nam?', '{"A":"Đà Nẵng","B":"Bà Rịa - Vũng Tàu","C":"Khánh Hòa","D":"Kiên Giang"}', 'C', 1),
('Trong thần thoại Hy Lạp, vị thần nào cai quản biển cả và đại dương?', '{"A":"Zeus","B":"Hades","C":"Apollo","D":"Poseidon"}', 'D', 1),
('Nước tinh khiết sôi ở nhiệt độ bao nhiêu độ C ở áp suất tiêu chuẩn 1 atm?', '{"A":"100°C","B":"90°C","C":"80°C","D":"120°C"}', 'A', 1),
('Tác phẩm "Dế Mèn phiêu lưu ký" là sáng tác nổi tiếng của nhà văn nào?', '{"A":"Nam Cao","B":"Tô Hoài","C":"Ngô Tất Tố","D":"Vũ Trọng Phụng"}', 'B', 1),
('Đất nước nào được mệnh danh là "Xứ sở mặt trời mọc"?', '{"A":"Hàn Quốc","B":"Thái Lan","C":"Nhật Bản","D":"Trung Quốc"}', 'C', 1),
('Bộ môn thể thao nào được mệnh danh là "Môn thể thao vua"?', '{"A":"Bóng rổ","B":"Quần vợt","C":"Bơi lội","D":"Bóng đá"}', 'D', 1),
('Bác Hồ đọc bản Tuyên ngôn Độc lập khai sinh ra nước Việt Nam Dân chủ Cộng hòa vào ngày nào?', '{"A":"02/09/1945","B":"19/08/1945","C":"30/04/1975","D":"07/05/1954"}', 'A', 1),
('Trong cầu vồng có 7 màu cơ bản: đỏ, cam, vàng, lục, lam, chàm và màu gì?', '{"A":"Nâu","B":"Tím","C":"Hồng","D":"Trắng"}', 'B', 1),
('Đại dương nào có diện tích lớn nhất trên Trái Đất?', '{"A":"Đại Tây Dương","B":"Ấn Độ Dương","C":"Thái Bình Dương","D":"Bắc Băng Dương"}', 'C', 1),
('Nhạc cụ truyền thống nào của Tây Nguyên đã được UNESCO công nhận là Kiệt tác truyền khẩu và phi vật thể nhân loại?', '{"A":"Đàn bầu","B":"Đàn tranh","C":"Sáo trúc","D":"Cồng chiêng"}', 'D', 1),
('Tốc độ ánh sáng trong chân không xấp xỉ bằng bao nhiêu km/giây?', '{"A":"300.000 km/s","B":"150.000 km/s","C":"30.000 km/s","D":"1.000.000 km/s"}', 'A', 1),
('Trong truyền thuyết Việt Nam, vị anh hùng nào đã nhổ tre bên đường để đánh giặc Ân?', '{"A":"Sơn Tinh","B":"Thánh Gióng","C":"Lạc Long Quân","D":"An Dương Vương"}', 'B', 1);

COMMIT;
