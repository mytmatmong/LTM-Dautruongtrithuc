# Ngân hàng câu hỏi Arena100

Nguồn chính thức ở `vb/data/questions.json`, chỉ lưu bên máy phát triển và máy chủ được phép. Git bỏ qua đường dẫn này. `vb/data/questions.example.json` là bộ mẫu công khai để thử lệnh. Khi triển khai từ checkout mới, chuyển file chính thức qua kênh riêng, kiểm tra SHA-256 và giới hạn quyền đọc.

## Định dạng và cập nhật

Mỗi phần tử có `id`, `category`, `difficulty`, `question`, `options` với đúng A–D và `correct_answer` là một trong bốn chữ. Sử dụng JSON UTF-8. Các chủ đề là GENERAL, MATH_LOGIC, NATURAL_SCIENCE, HISTORY, GEOGRAPHY, IT, CULTURE_SOCIAL và SPORTS_ENTERTAINMENT. Độ khó là EASY, MEDIUM hoặc HARD. Chúng là metadata biên tập trong nguồn; C Server hiện chọn theo ID và trạng thái active. SQLite nhận `question_id`, `content`, `options_json`, `correct_choice` và mặc định active.

Khi thêm câu, cấp ID mới, giữ nguyên ID từng nhập. Khi cân bằng vị trí A–D, xáo vị trí ngẫu nhiên độc lập với ID công khai. Chỉnh sửa câu đã có trong SQLite cần quy trình riêng để bảo toàn tham chiếu lịch sử. Nếu có câu lỗi, ghi nhận ID và biên soạn bản thay thế với ID mới; vẫn cần phê duyệt để vô hiệu câu đã lưu. Kiểm tra nội dung, độ khó, đúng một đáp án và tính hợp lý của từng phương án. Dùng nguồn sơ cấp khi câu cần đối chiếu. Trường câu hỏi và JSON phương án mỗi trường tối đa 511 byte UTF-8, chừa một byte NUL cho C. Validator báo ID lỗi và cặp gần trùng; người biên tập xem các cặp này trước khi phát hành.

## Kiểm tra và import

Từ root trên Ubuntu:

```sh
python3 vb/scripts/validate_questions.py --input vb/data/questions.json --official
python3 vb/scripts/import_questions.py --input vb/data/questions.json --db /path/to/arena.db --official --dry-run
python3 vb/scripts/import_questions.py --input vb/data/questions.json --db /path/to/arena.db --official
```

Trên Windows dùng `python` với các lệnh tương ứng. Bỏ `--official` khi dùng file mẫu hoặc lô bổ sung; validator vẫn kiểm tra cấu trúc. Importer yêu cầu DB Arena100 đã được C Server khởi tạo. Chạy C Server trên DB mới rồi dừng sạch trước khi import lần đầu. Chạy import trong đợt bảo trì và xem dry-run từ bản sao trước. Import chỉ INSERT và đọc bảng câu hỏi, dùng tham số SQL và một transaction; chạy lại nhận các hàng khớp. Xung đột ID hoặc câu hỏi chuẩn hóa sẽ hủy toàn lô. Không dùng `--dry-run` để chạy các trigger ghi thử; nó chỉ kiểm tra dữ liệu và kế hoạch nhập.

C Server dùng câu active theo ID tăng dần trong mỗi trận, bắt đầu lại từ đầu khi có trận mới. Câu ID thấp hơn có sẵn trong DB có thể phát trước ngân hàng mới. Importer báo số câu trùng khớp đang inactive trong `existing_inactive` và giữ trạng thái gốc. Quản trị nội dung cũ hoặc thay đổi cơ chế chọn câu là quyết định riêng. Category/difficulty không chi phối thứ tự chọn hiện tại.

## Sao lưu, khôi phục và chạy

Dừng server vận hành ở cửa sổ bảo trì. Dùng SQLite backup API hoặc CLI `.backup` để tạo bản sao độc lập, nhất là khi DB dùng WAL.

```sh
sqlite3 /path/to/arena.db '.backup /path/to/arena-before-bank.db'
sqlite3 /path/to/arena-before-bank.db 'PRAGMA integrity_check; PRAGMA foreign_key_check;'
sqlite3 /path/to/arena.db 'SELECT COUNT(*), SUM(is_active=1) FROM questions;'
vb/bin/server 8080 /path/to/arena.db
```

Khôi phục có chủ đích từ bản sao đã kiểm tra vào **đường dẫn mới**, giữ bản hiện tại để đối soát. Khởi động thử trên đường dẫn phục hồi, kiểm tra lịch sử/BXH và toàn vẹn trước khi chuyển cấu hình. Sau khi import, C Server đọc SQLite như bình thường; Gateway và Frontend dùng giao thức hiện có. Chỉ cấp đường dẫn DB và IP riêng của máy chủ cho Gateway. Không sao chép JSON nguồn vào frontend hoặc gửi toàn bộ ngân hàng lên WebSocket.

## Kiểm thử

Chạy `make -C vb`, build Gateway và chuẩn bị `websocket-client` như trong [hướng dẫn Gateway](../gateway/README.md). Test tạo DB/cổng riêng. Từ root:

```sh
python3 vb/tests/test_question_bank.py --mode data
python3 vb/tests/test_question_bank.py --mode exhaust --players 2
python3 vb/tests/test_question_bank.py --mode empty --players 2
python3 vb/tests/test_question_bank.py --mode transfer --players 100 --ws
```

Để kiểm tra các mức 2, 10, 25, 50, 75, chạy `--mode elim --players N --ws`. C đối chiếu đáp án ở server. Bot QA đọc bản nguồn riêng để chọn phương án và so kết quả.

## Mức xác minh nội dung

Câu được biên soạn cho dự án. Validator kiểm tra cấu trúc, giới hạn byte, phân bố và bắt cặp văn bản gần trùng. Độ khó là phân loại biên tập sơ bộ, cần hiệu chỉnh bằng dữ liệu chơi thực tế. Đã rà thủ công một số cách diễn đạt và lựa chọn dễ gây nhầm, chưa thực hiện phản biện học thuật độc lập từng câu hoặc xác nhận chất lượng mọi phương án nhiễu. Các nguồn dưới đây hỗ trợ đối chiếu theo chủ đề. [BIPM về đơn vị SI](https://www.bipm.org/en/measurement-units/si-base-units) · [NASA về Hệ Mặt Trời](https://science.nasa.gov/solar-system/) · [IETF về giao thức Internet](https://www.ietf.org/standards/rfcs/) · [UNESCO về di sản](https://whc.unesco.org/en/list/).
