# Công cụ vận hành Arena100

| File | Sử dụng |
| --- | --- |
| `deploy-backend.ps1` | Xác nhận nhánh, đóng gói source Windows, chuyển SSH, kiểm SHA-256, build và kích hoạt C release. |
| `install-release.sh` | Bước staging trên Ubuntu được script triển khai gọi. |
| `backend.sh` | `prepare`, `start`, `status`, `can-stop`, `stop` trên Ubuntu. |
| `system.ps1` | Start/stop/health ba lớp hoặc gọi start từng lớp. |
| `managed-node.mjs`, `probe-upstream.mjs` | Khởi chạy Node có cleanup và probe nghiệp vụ TCP/WS dùng trong `system.ps1`. |
| `database.py` | Kiểm SQLite, sao lưu online và restore sang file QA mới. |

Bắt đầu tại [hướng dẫn deploy](../docs/FINAL_DEPLOYMENT_GUIDE.md). Xem [runbook](../docs/OPERATION_RUNBOOK.md) và [backup/restore](../docs/BACKUP_RESTORE_GUIDE.md) trước khi thao tác với dữ liệu.
