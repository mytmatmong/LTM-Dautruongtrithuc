# Quy ước kỹ thuật cho AI Agent

Áp dụng [AGENTS.md ở gốc](../AGENTS.md) cho nhánh, nguồn căn cứ và phạm vi. Tra cứu [luật V1.3](../docs/GAME_RULES.md), [quyết định còn mở](../docs/DECISIONS.md) và [các prompt theo giai đoạn](COMMANDS_VI.md).

## Lõi C và giao thức

- Giữ C TCP server, SQLite, pthread/mutex, engine, CLI, Makefile và bộ test.
- Server xác thực phiên, quản lý thời hạn, chấm đáp án, cập nhật điểm, điều phối loại và xác định người thắng. Client gửi hành động và hiển thị sự kiện.
- Tách mạng, giao thức, engine và lưu trữ. Duy trì JSON UTF-8 kết thúc bằng LF.
- Xử lý gửi thiếu, nhận từng phần, nhiều thông điệp trong một lần nhận, EOF, lỗi định dạng, ngắt kết nối và giải phóng tài nguyên.
- Bảo vệ trạng thái dùng chung. Chấm mỗi lượt đúng một lần. Giữ nhất quán giữa trạng thái, lịch sử và sự kiện công bố.
- Giữ I/O và timer tránh busy-wait. Xử lý lỗi theo từng client để server tiếp tục phục vụ. Băm mật khẩu và tránh ghi thông tin xác thực nhạy cảm.

## Kiểm chứng

- Xác định tài liệu, phần mã và ca test liên quan trước khi sửa.
- Với thay đổi mã, build và chạy kiểm thử phù hợp. Đồng bộ đặc tả và CLI khi thay đổi giao thức.
- Với thay đổi tài liệu, kiểm tra liên kết, diff và đối chiếu nguồn. Báo kết quả thực chạy và phần chưa xác minh.
- Ghi tiến độ và quyết định trong [docs/](../docs/).
