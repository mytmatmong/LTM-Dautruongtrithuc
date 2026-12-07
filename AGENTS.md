# Hướng dẫn Đấu trường 100

Kiểm tra Git trước khi sửa. Chỉ làm việc trên `develop/arena100-v1.2`. Giữ nguyên `main`, `origin` và thư mục cũ. Commit, push hoặc merge cần yêu cầu riêng.

## Thứ tự căn cứ

1. [Luật Word V1.3](PRJ_LTM_LUAT_CHOI_DAU_TRUONG_TRI_THUC_V1.3.docx) quy định gameplay. Dùng [bản Markdown](docs/GAME_RULES.md) để tra cứu.
2. [Đề tài và barem](BTL_IT4062_20261_DeTai_va_Barem.pdf) quy định yêu cầu học phần.
3. [Báo cáo V1.3](Bao_cao_chu_de_4_cap_nhat_luat_v1.3.docx) định hướng thiết kế.
4. Tài liệu kỹ thuật và source hiện tại mô tả hành vi đang có.

Ghi mâu thuẫn giữa luật và yêu cầu bắt buộc của đề vào [DECISIONS.md](docs/DECISIONS.md) để người dùng quyết định. Tra cứu file này khi gặp nội dung còn mở.

Giữ engine trong C TCP Server với SQLite, pthread/mutex, JSON UTF-8 kết thúc bằng LF, CLI và bộ test hiện có. Gateway và frontend thuộc giai đoạn sau. Xem [hướng dẫn kỹ thuật](Agent_Guide/AGENTS.md) và [lộ trình](docs/IMPLEMENTATION_PLAN.md).

## Chọn skill theo nhiệm vụ

Các skill đặt tại .agents/skills/. Chọn theo phần việc thực sự thay đổi và kết hợp khi nhiệm vụ đi qua nhiều lớp.

| Nhiệm vụ | Skill |
| --- | --- |
| Luật V1.3, điểm, vai và kết thúc | [arena100-game-rules](.agents/skills/arena100-game-rules/SKILL.md) |
| C TCP Server, engine, framing và tài nguyên | [arena100-backend](.agents/skills/arena100-backend/SKILL.md) |
| SQLite, migration và tính toàn vẹn dữ liệu | [arena100-database](.agents/skills/arena100-database/SKILL.md) |
| Đồng bộ, deadline, reconnect và quyền nhận sự kiện | [arena100-multiplayer](.agents/skills/arena100-multiplayer/SKILL.md) |
| Web Game 2D và luồng giao diện | [arena100-frontend](.agents/skills/arena100-frontend/SKILL.md) |
| Kiểm thử C, TCP, SQLite, E2E, Web và tải | [arena100-testing](.agents/skills/arena100-testing/SKILL.md) |

Các skill áp dụng theo thứ tự căn cứ ở trên và phạm vi được giao. D01–D06 đã duyệt là thiết kế đích. Giữ một phòng, một trận đang diễn ra và C Server làm nguồn trạng thái chính thức. Kiểm tra các vấn đề còn mở trước khi định nghĩa hành vi mới.
