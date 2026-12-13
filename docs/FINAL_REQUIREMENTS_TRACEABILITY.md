# Truy vết yêu cầu cuối Arena100

Đề 4 yêu cầu gameshow có tối đa 100 người trong một ván, phát câu hỏi tới nhiều client, thu đáp án theo mốc thời gian ở server, cập nhật tình trạng còn thi/bị loại theo thời gian thực và chịu tải đông người. Luật V1.3 quy định trình tự, điểm, vai trò và deadline. Web, Gateway và chat là các phần tích hợp của dự án. [Đề 4 và barem](../BTL_IT4062_20261_DeTai_va_Barem.pdf) · [Luật V1.3](../PRJ_LTM_LUAT_CHOI_DAU_TRUONG_TRI_THUC_V1.3.docx) · [Báo cáo V1.3](../Bao_cao_chu_de_4_cap_nhat_luat_v1.3.docx)

| Yêu cầu | File triển khai | Prompt | Test chứng minh | Trạng thái và tồn đọng |
| --- | --- | --- | --- | --- |
| TCP Socket, CLI và nhiều kết nối | `vb/src/server/main.c`, `vb/src/client/main.c` | 08, 08B, 16E | Auth, CLI, load, max socket | Xem DEP09, LOAD01–08 và STAB03. |
| UTF-8 JSON-LF, gửi nhận từng phần | `vb/src/common/net_framing.c`, `gateway/src/server.ts` | 08B, 17B | Unit framing, TCP broadcast, Gateway transport | Xem DEP10 và STAB06. |
| Auth, thay phiên, quản lý đồng thời | `vb/src/common/auth_crypto.c`, `vb/src/server/db.c`, `frontend/src/pages/Account.tsx` | 15, 16, 20 | Auth C/Playwright, session cũ và logout | Xem SYS01–02 và SEC01. |
| Roster, host, Ready, đếm ngược | `vb/src/server/main.c`, `frontend/src/pages/Arena.tsx` | 09, 21 | Lobby V1.3, Playwright hai người và capacity | Xem SYS04–06. O01/O02 đang mở. |
| Broadcast câu; đúng nhanh nhất, deadline | `vb/src/common/match.c`, `vb/src/server/main.c` | 10, 11, 22 | Burst, retry/mốc server, Chromium | Xem SYS07–08. |
| Trạng thái loại, chuyển vai, điểm nguyên | `vb/src/common/match.c`, `frontend/src/stores/arena.ts` | 11–13, 22 | C lifecycle, Playwright 20/21 | Xem SYS09–15. O03 đang mở. |
| Reconnect và snapshot | `vb/src/server/main.c`, `frontend/src/pages/Recovery.tsx` | 14, 23 | Reconnect có snapshot, ca ở trần sau khi trả slot | Xem SYS16–17 và STAB07. |
| SQLite, lịch sử, chi tiết và BXH | `vb/src/server/db.c`, `frontend/src/pages/MatchArchive.tsx` | 15, 20, 23 | Migration, restart, lọc quyền, rollback | Xem SYS03, SYS18–20 và SEC02. Chính sách legacy còn mở. |
| Ngân hàng riêng và bundle Web | `vb/scripts/import_questions.py`, `frontend/vite.config.ts` | 18B, 22, 24 | Validator, import, official-bank load và audit bundle | Xem DEP05, LOAD08, SEC03–05. |
| 100 người và độ bền | `vb/tests/test_network_broadcast.py`, `gateway/tests/arena_integration.py`, `frontend/tests/e2e/p24-soak.spec.ts` | 16E, 17B, 23, 24 | Load, mixed, soak, DB đối chiếu | Xem LOAD và STAB. Tách riêng công suất 100 Chromium. |
| Đóng gói triển khai và bảo toàn dữ liệu | `scripts/deploy-backend.ps1`, `scripts/system.ps1`, `scripts/database.py` | 24 | Copy SHA, start/stop, probe, backup/restore QA | Xem OPS01–10. |

Mỗi mã ở bảng trên dẫn đến kết quả thực chạy và giới hạn tương ứng trong [ma trận 69 mã](FINAL_SYSTEM_TEST_REPORT.md).

Prompt 24G bổ sung NET01/NET02 cho giao vận Host-Only, PERF01–PERF05 cho độ trễ và STAB11 cho soak 600 giây. Đối chiếu STAB04B, STAB07B và STAB12 khi đánh giá FIFO sát trần, silent-slot và mất mạng L3. [Ma trận Prompt 24G](P24G_FINAL_REPORT.md)
