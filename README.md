# Đấu trường 100

Đồ án IT4062 phát triển game trắc nghiệm trực tuyến cho 2–100 người mỗi trận. C TCP Server, SQLite, engine, CLI và bộ kiểm thử nằm ở `vb/`. Backend V1.3 hỗ trợ một phòng và một trận đang diễn ra, với vòng đời nhiều lượt, reconnect, chat theo pha và kết quả chung cuộc. WebSocket Gateway nằm ở `gateway/`, nền tảng React ở `frontend/`.

Chạy Gateway với `npm ci`, `npm run build` và `npm start` trong `gateway/`. [Cấu hình, health và test](gateway/README.md) · [Báo cáo Prompt 17](docs/P17_GATEWAY_REPORT.md)

Khi C Server và Gateway đã chạy, khởi động `npm ci` và `npm run dev` trong `frontend/`, mở `http://127.0.0.1:5173`. [Chạy ba lớp và kiểm thử](frontend/README.md) · [Báo cáo Prompt 18](docs/P18_FRONTEND_SETUP_REPORT.md)

## Tài liệu

- [Luật Word V1.3](PRJ_LTM_LUAT_CHOI_DAU_TRUONG_TRI_THUC_V1.3.docx) là nguồn chính thức về gameplay. [GAME_RULES.md](docs/GAME_RULES.md) là bản chuyển đổi để tra cứu.
- [Đề tài và barem](BTL_IT4062_20261_DeTai_va_Barem.pdf) và [báo cáo thiết kế V1.3](Bao_cao_chu_de_4_cap_nhat_luat_v1.3.docx).
- [Báo cáo chủ đề 4 bản cũ](Báo%20cáo%20chủ%20đề%204.docx) chỉ dùng để tham khảo lịch sử. [Luật Word V1.2](PRJ_LTM_LUẬT%20CHƠI%20ĐẤU%20TRƯỜNG%20TRI%20THỨC%20TRỰC%20TUYẾN.docx) và [báo cáo thiết kế V1.2](Bao_cao_chu_de_4_cap_nhat_luat_v1.2.docx) được lưu để đối chiếu lịch sử.
- [Hướng dẫn agent](AGENTS.md), [đặc tả TCP hiện hành và kế hoạch V1.3](PROTOCOL.md).
- [Khảo sát](docs/PROJECT_AUDIT.md), [kiến trúc](docs/ARCHITECTURE.md), [lộ trình](docs/IMPLEMENTATION_PLAN.md), [tiến độ](docs/PROGRESS.md), [quyết định còn mở](docs/DECISIONS.md) và [kế hoạch kiểm thử](docs/TEST_PLAN.md).

## Phát triển lõi C

Trên Ubuntu với GCC, Make, thư viện phát triển SQLite và libcrypt, chạy `make -C vb` từ thư mục gốc để build server, CLI và các binary test. Trên Ubuntu, chạy riêng từng bộ kiểm thử để xem mã thoát của từng bộ.

```bash
bash vb/run_e2e.sh
python3 vb/run_lobby_e2e.py
python3 vb/run_lobby_e2e.py stress
```

Runner dùng cổng, SQLite và log riêng cho mỗi lần chạy. Xem [tiến độ](docs/PROGRESS.md) để biết kết quả và lỗi còn mở.

Phát triển source trên Windows. Khi cần build và kiểm thử C, xác nhận SSH rồi chuyển source qua SCP hoặc Git vào thư mục riêng trên Ubuntu. Kiểm tra trước khi dùng một thư mục dự án đã tồn tại.

## 📌 THÔNG TIN MÁY ẢO

* **Địa chỉ IP:** `192.168.56.102`
* **Cổng (Port):** `22`
* **Tài khoản (User):** `van`

---

## 🚀 I. QUY TRÌNH BẬT & KẾT NỐI

### Bước 1: Khởi động máy ảo (VirtualBox)
1. Mở ứng dụng **Oracle VM VirtualBox**.
2. Chọn máy ảo Ubuntu trong danh sách:
   * **Cách thường:** Nhấn **Start**.
   * **Cách tiết kiệm RAM/CPU (khuyên dùng):** Bấm mũi tên bên cạnh nút Start ➜ chọn **Headless Start** (máy ảo chạy ngầm không bật màn hình desktop giúp máy đỡ lag).
3. Đợi khoảng **15 – 30 giây** để hệ điều hành Ubuntu tải xong dịch vụ mạng và SSH.

---

### Bước 2: Kết nối SSH vào máy ảo
Mở Terminal trên Windows (PowerShell hoặc Terminal tích hợp trong IDE) và chạy câu lệnh:

```powershell
ssh van@192.168.56.102
```

* Nhập mật khẩu máy ảo khi được yêu cầu.
* Khi kết nối thành công, dấu nhắc lệnh sẽ đổi thành:
  ```bash
 van@ubuntu-network
  ```
  *(Từ lúc này, mọi câu lệnh gõ trong tab terminal này sẽ thực thi trực tiếp trên Ubuntu).*

---

## 🛑 II. QUY TRÌNH TẮT (GIẢI PHÓNG TÀI NGUYÊN)

Nên thực hiện theo đúng thứ tự để giải phóng hoàn toàn RAM và CPU cho Windows:

### Bước 1: Thoát phiên SSH
Tại terminal Ubuntu đang kết nối, nhập lệnh:

```bash
exit
```
*(hoặc nhấn tổ hợp phím `Ctrl + D`)*

---

### Bước 2: Tắt máy ảo VirtualBox
Có 2 cách:

* **Cách 1 (Từ terminal trước khi exit - Nhanh nhất):**
  Chạy lệnh tắt máy trực tiếp trong Ubuntu:
  ```bash
  sudo poweroff
  ```

* **Cách 2 (Từ giao diện VirtualBox):**
  Trên cửa sổ máy ảo VirtualBox, bấm nút **[X]** ở góc trên bên phải ➜ Chọn **Send the shutdown signal** (hoặc **Power off the machine**) ➜ Bấm **OK**.

---

### Bước 3: Đóng IDE / PowerShell
Lưu code và đóng các ứng dụng trên Windows như bình thường.

## CLI phòng chờ

Sau khi build trên Ubuntu, chạy `vb/bin/client 127.0.0.1 8080 --interactive` với server thử nghiệm đang chạy. Nhập một dòng JSON `REGISTER` hoặc `LOGIN` với tài khoản thử nghiệm, rồi dùng `join`, `roster`, `ready`, `unready`, `leave`, `start` hoặc `quit`. CLI đọc phản hồi và sự kiện bất đồng bộ trong khi chờ lệnh. Roster hiển thị Ready, chủ phòng và số thứ tự. START hợp lệ xuất bản các mốc đếm ngược trước khi chuyển sang câu hỏi chọn MAIN. Chạy không có `--interactive` vẫn dùng smoke test cũ.

Trong câu hỏi chọn MAIN, dùng `selection` để xem thời gian còn lại ước tính và `answer A` (hoặc B–D) để gửi đáp án cho đợt đang hiển thị. CLI in xác nhận, lỗi, câu kế tiếp, vai trò, 5 giây công bố và sự kiện bắt đầu lượt 1. Server quyết định thời hạn. [Giao thức](PROTOCOL.md#33-nhóm-phân-vai-người-chơi-chính-main-selection-phase) · [Báo cáo Prompt 10](docs/P10_MAIN_SELECTION_REPORT.md).

Ở lượt gameplay, CLI in JSON `ROUND_STARTED` với hai thời lượng. Dùng một dòng JSON `ANSWER_SUBMIT` với `match_id`, `round_id`, `phase_id`, `question_id` lấy từ sự kiện và `choice` là phương án. Điểm trong kết quả là điểm nguyên. Ngân hàng cần còn câu active hợp lệ sau câu dùng để chọn MAIN để mở lượt đầu. [Giao thức gameplay](PROTOCOL.md#34-nhóm-thi-đấu-chính-thức-theo-prompt-11) · [Báo cáo Prompt 11](docs/P11_GAME_ENGINE_REPORT.md).

MAIN dùng lệnh `skip` trong lượt gameplay. CLI tự điền định danh lượt và in `SKIP_RESULT`, điểm và số người còn thi trong `ROUND_RESULT`, vai kế nhiệm trong `MAIN_CHANGED` và thông báo loại hoặc về trang chủ khi có. [Báo cáo Prompt 12](docs/P12_SKIP_ELIMINATION_REPORT.md).

Server tự mở các lượt tiếp theo. CLI hiển thị lượt, chu kỳ MAIN và `GAME_FINISHED` với điểm mang về và xếp hạng. Sau kết thúc hợp lệ, người chơi có thể dùng `join` và `ready` trên cùng kết nối, với phiên đăng nhập hiện tại. [Báo cáo Prompt 13](docs/P13_MATCH_LIFECYCLE_REPORT.md).

Khi mất kết nối trong trận, mở lại CLI, `LOGIN` bằng tài khoản cũ và dùng `resume ID` với match ID đang chơi. Dùng `sync ID` để đọc snapshot và `remaining` để xem thời gian ước tính từ snapshot. `chat NỘI DUNG` gửi tin ở pha được phép. Server quyết định quyền và thời hạn. [Giao thức reconnect và chat](PROTOCOL.md#7-reconnect-đồng-bộ-và-chat).

Sau LOGIN, dùng `history [offset]`, `leaderboard [offset]` hoặc `matchdetail ID [section [offset]]`. Các section là `SUMMARY`, `MY_RESULT`, `PLAYERS`, `ROUNDS`. CLI hiển thị JSON có điểm, hạng và `has_more`. Chi tiết lượt yêu cầu SQLite có hàm JSON, mặc định từ 3.38. [Giao thức truy vấn](PROTOCOL.md#8-lịch-sử-thi-đấu-và-bảng-xếp-hạng-tổng) · [Schema](docs/DATABASE_SCHEMA.md) · [Báo cáo Prompt 15](docs/P15_DATABASE_LEADERBOARD_REPORT.md).


## Nghiệm thu Backend V1.3

Xem [báo cáo Prompt 16](docs/P16_BACKEND_ACCEPTANCE_REPORT.md), [ma trận yêu cầu](docs/BACKEND_REQUIREMENTS_TRACEABILITY.md) và [hướng dẫn tích hợp Gateway](docs/GATEWAY_INTEGRATION_GUIDE.md). Bản build Ubuntu dùng SQLite 3.38 trở lên cho truy vấn JSON và phương án truy vấn BXH.
