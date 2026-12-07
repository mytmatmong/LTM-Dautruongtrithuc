# LUẬT CHƠI ĐẤU TRƯỜNG TRI THỨC TRỰC TUYẾN

> Bản chuyển đổi từ [file Word luật V1.3](../PRJ_LTM_LUAT_CHOI_DAU_TRUONG_TRI_THUC_V1.3.docx). File Word là nguồn chính thức.

Phiên bản: 1.3

Lịch sử thay đổi: V1.3 kế thừa V1.2 và bổ sung D01–D06 về hết ngân hàng câu hỏi, xếp hạng, quyền bắt đầu, Ready và phạm vi phòng.

## 1. Tổng quan trò chơi

Đấu trường tri thức trực tuyến là trò chơi trắc nghiệm kiến thức nhiều người tham gia, được xây dựng theo mô hình một người chơi chính đối đầu với những người chơi phụ.

Thông qua các câu hỏi thuộc nhiều lĩnh vực kiến thức, người chơi tích lũy điểm, cạnh tranh với những người chơi khác và cố gắng duy trì quyền thi đấu đến khi cuộc thi kết thúc.

Hệ thống hoạt động theo mô hình Client – Server, trong đó server chịu trách nhiệm quản lý người chơi, câu hỏi, thời gian, điểm số, trạng thái trận đấu và kết quả chung cuộc.

## 2. Quy định chung

- Mỗi trận đấu có tối thiểu 2 và tối đa 100 người chơi.

Phiên bản hiện tại hỗ trợ một phòng thi đấu và chỉ một trận diễn ra tại một thời điểm.
- Người chơi phải đăng ký tài khoản và đăng nhập trước khi tham gia cuộc thi.
- Mỗi người chơi được hệ thống cấp ngẫu nhiên một số thứ tự từ 1 đến 100.
- Không có hai người chơi nào được cấp trùng số trong cùng một trận đấu.
- Số thứ tự của người chơi được giữ nguyên trong suốt trận đấu, kể cả khi thay đổi vai trò hoặc kết nối lại.
- Khi bắt đầu trận đấu, tất cả người chơi có 0 điểm.
- Mỗi tài khoản chỉ được phép có một phiên thi đấu hoạt động tại một thời điểm.
- Trò chơi không hỗ trợ chế độ khán giả.
- Người chơi đã bị loại không được tiếp tục theo dõi hoặc quay lại thi đấu trong cùng trận đấu.
### 2.1. Vai trò của người chơi

Người chơi chính:

- Là người trực tiếp đối đầu với những người chơi phụ.
- Có tối đa 30 giây để trả lời mỗi câu hỏi.
- Được cấp 1 quyền bỏ qua câu hỏi khi được lựa chọn làm người chơi chính.

Người chơi phụ:

- Là những người chơi còn quyền tham gia thi đấu và không giữ vai trò người chơi chính.
- Có tối đa 15 giây để trả lời mỗi câu hỏi.
- Có cơ hội trở thành người chơi chính khi người chơi chính hiện tại bị loại.
## 3. Phòng chờ và bắt đầu cuộc thi

- Sau khi đăng nhập, người chơi có thể tham gia phòng chờ của trận đấu.
- Hệ thống hiển thị danh sách người chơi, số thứ tự, số lượng người tham gia và trạng thái sẵn sàng.
- Khi trận đấu đáp ứng điều kiện bắt đầu và nhận được lệnh bắt đầu hợp lệ, hệ thống tiến hành đếm ngược 10 giây.

Chỉ chủ phòng được gửi yêu cầu bắt đầu. Server C xác thực quyền và từ chối yêu cầu không hợp lệ bằng thông báo phù hợp.

Server chỉ bắt đầu đếm ngược nếu có từ 2 đến 100 người, tất cả người trong phòng kể cả chủ phòng đều Ready, chủ phòng gửi yêu cầu hợp lệ và phòng chưa có trận đang diễn ra. Server quản lý và xác thực trạng thái Ready.
- Trong thời gian đếm ngược, server thông báo thời gian còn lại cho toàn bộ người chơi.
- Sau khi kết thúc 10 giây đếm ngược, cuộc thi chính thức bắt đầu nếu vẫn đáp ứng số lượng người chơi tối thiểu.

Trước khi bắt đầu trận, server kiểm tra lại các điều kiện theo luật, bao gồm số người tối thiểu.
- Danh sách người chơi tham gia thi đấu được chốt khi cuộc thi bắt đầu.
- Người chơi mới không được tham gia trận đấu đang diễn ra và phải chờ trận đấu tiếp theo.
- Không bổ sung người chơi mới để thay thế những người chơi đã bị loại.
## 4. Lựa chọn người chơi chính ban đầu

### 4.1. Câu hỏi lựa chọn

- Khi bắt đầu cuộc thi, tất cả người chơi nhận được cùng một câu hỏi trắc nghiệm.
- Tất cả người chơi có tối đa 15 giây để suy nghĩ và trả lời.
- Người chơi trả lời đúng nhanh nhất được lựa chọn làm người chơi chính.
- Những người chơi còn lại trở thành người chơi phụ.
- Người chơi trả lời sai hoặc không trả lời trong giai đoạn lựa chọn người chơi chính ban đầu không bị loại.
- Người chơi trả lời đúng không được cộng điểm.
- Tất cả người chơi vẫn giữ nguyên 0 điểm sau giai đoạn lựa chọn.
### 4.2. Trường hợp không có người trả lời đúng

- Nếu hết 15 giây mà không có người chơi nào trả lời đúng, server chuyển sang một câu hỏi khác.
- Quá trình này được lặp lại cho đến khi lựa chọn được người chơi chính hoặc ngân hàng câu hỏi không còn câu hỏi phù hợp.
- Không có người chơi nào bị loại hoặc bị trừ điểm trong giai đoạn này.
### 4.3. Xác định người trả lời nhanh nhất

- Server căn cứ vào thứ tự tiếp nhận các câu trả lời hợp lệ để xác định người trả lời đúng nhanh nhất.
- Không sử dụng thời gian trên thiết bị của người chơi để xác định kết quả.
- Nếu nhiều người chơi trả lời gần như đồng thời, người có câu trả lời đúng được server tiếp nhận trước sẽ được lựa chọn.
### 4.4. Công bố người chơi chính

Sau khi lựa chọn được người chơi chính:

- Server công bố số thứ tự, tên và thông tin của người chơi chính.
- Người chơi chính được cấp 1 quyền bỏ qua câu hỏi.
- Hệ thống hiển thị thông báo công bố người chơi chính trong 5 giây.
- Bộ đếm lượt chơi được đặt về 0.
- Cuộc thi bắt đầu chu kỳ thi đấu tối đa 20 lượt câu hỏi.

Các câu hỏi dùng để lựa chọn người chơi chính ban đầu không được tính vào giới hạn 20 lượt câu hỏi.

## 5. Quy định trong mỗi lượt chơi

### 5.1. Câu hỏi và thời gian trả lời

Trong mỗi lượt chơi, tất cả người chơi còn quyền thi đấu nhận được cùng một câu hỏi trắc nghiệm.

- Người chơi phụ có tối đa 15 giây để suy nghĩ và trả lời.
- Người chơi chính có tối đa 30 giây để suy nghĩ và trả lời.
- Thời gian trả lời của người chơi chính và người chơi phụ bắt đầu đồng thời.
- Người chơi lựa chọn một đáp án và xác nhận câu trả lời.
- Mỗi người chơi chỉ được xác nhận một đáp án trong mỗi lượt.
- Sau khi xác nhận, người chơi không được thay đổi đáp án.
- Người chơi phụ không trả lời trong vòng 15 giây được tính là trả lời sai.
- Người chơi chính không trả lời hoặc sử dụng quyền bỏ qua trong vòng 30 giây được tính là trả lời sai.
- Những câu trả lời được gửi sau thời hạn quy định không được chấp nhận.
### 5.2. Điều kiện kết thúc thời gian trả lời

- Nếu người chơi chính trả lời trước khi người chơi phụ hoàn thành, server tiếp tục chờ người chơi phụ.
- Nếu người chơi chính sử dụng quyền bỏ qua trước khi người chơi phụ hoàn thành, server vẫn tiếp tục chờ người chơi phụ.
- Giai đoạn trả lời của người chơi phụ kết thúc khi tất cả người chơi phụ đã xác nhận đáp án hoặc hết 15 giây.
- Nếu tất cả người chơi phụ đã hoàn thành nhưng người chơi chính chưa trả lời, hệ thống tiếp tục chờ người chơi chính.
- Giai đoạn trả lời kết thúc khi cả người chơi chính và người chơi phụ đã hoàn thành hoặc hết thời gian tương ứng.
### 5.3. Bảo mật đáp án trong lượt chơi

Trong thời gian trả lời:

- Server không công bố đáp án đúng.
- Không hiển thị kết quả đúng hoặc sai của bất kỳ người chơi nào.
- Không công bố lựa chọn đáp án của người chơi khác.
- Chỉ hiển thị trạng thái đã trả lời hoặc chưa trả lời.
- Tạm khóa chức năng trò chuyện để hạn chế việc trao đổi đáp án.

Sau khi kết thúc thời gian trả lời, server mới tiến hành công bố đáp án, tính điểm và xác định những người chơi bị loại.

### 5.4. Công bố kết quả lượt chơi

Server hiển thị kết quả của mỗi lượt chơi trong 5 giây, bao gồm:

- Đáp án đúng.
- Kết quả trả lời của người chơi chính.
- Số người chơi phụ trả lời đúng.
- Số người chơi phụ trả lời sai.
- Danh sách người chơi bị loại.
- Số điểm được cộng, bị trừ hoặc được phân phối.
- Điểm hiện tại của những người chơi còn quyền thi đấu.
- Số quyền bỏ qua còn lại.
- Số lượt câu hỏi đã hoàn thành.

Người chơi bị loại nhận được thông báo kết quả cá nhân và không được nhận các câu hỏi tiếp theo.

Sau thời gian công bố kết quả, hệ thống chuyển sang lượt tiếp theo, công bố người chơi chính mới hoặc kết thúc cuộc thi tùy theo kết quả.

## 6. Quy định loại người chơi

- Người chơi phụ trả lời đúng được cộng thêm 10 điểm và tiếp tục tham gia cuộc thi.
- Người chơi phụ trả lời sai hoặc không trả lời đúng thời hạn bị loại trực tiếp khỏi cuộc thi.
- Người chơi chính trả lời sai hoặc không trả lời đúng thời hạn cũng bị loại trực tiếp khỏi cuộc thi.
- Người chơi bị loại sẽ mang về 0 điểm, bất kể số điểm đã tích lũy trước đó.
- Server cập nhật trạng thái người chơi thành đã bị loại ngay sau khi xử lý kết quả lượt chơi.
- Người chơi bị loại được hiển thị thông báo bị loại, đáp án đúng và số điểm mang về là 0.
- Sau 5 giây hiển thị kết quả lượt chơi, hệ thống tự động đưa người chơi bị loại về trang chủ.
- Người chơi bị loại không được tiếp tục nhận câu hỏi, gửi câu trả lời, trò chuyện trong trận hoặc theo dõi diễn biến cuộc thi.
- Người chơi bị loại không được quay lại trận đấu hiện tại, kể cả khi đăng xuất và đăng nhập lại.
- Người chơi bị loại có thể tham gia trận đấu khác nếu hệ thống có trận đấu đang mở.
- Thông tin của người chơi bị loại vẫn được lưu trong cơ sở dữ liệu và nhật ký trận đấu.

Quy định loại người chơi phụ trả lời sai được áp dụng trong cả ba trường hợp người chơi chính trả lời đúng, trả lời sai hoặc sử dụng quyền bỏ qua.

Quy định loại người chơi không áp dụng đối với câu hỏi lựa chọn người chơi chính ban đầu.

## 7. Trường hợp người chơi chính trả lời đúng

Khi người chơi chính trả lời đúng câu hỏi:

- Người chơi chính được cộng thêm 10 điểm cho câu trả lời đúng.
- Người chơi chính được cộng thêm 10 điểm tương ứng với mỗi người chơi phụ trả lời sai.
- Những người chơi phụ trả lời đúng được cộng thêm 10 điểm.
- Những người chơi phụ trả lời sai bị loại trực tiếp và mang về 0 điểm.
- Người chơi chính tiếp tục giữ nguyên vai trò.
- Số quyền bỏ qua còn lại không thay đổi.
- Số lượt chơi tăng thêm 1.
### 7.1. Công thức tính điểm

Quy ước:

- P: Điểm hiện tại của người chơi chính.
- W: Số người chơi phụ trả lời sai.
- S: Điểm hiện tại của một người chơi phụ trả lời đúng.

Điểm mới của người chơi chính:

`P_mới = P + 10 + W × 10`

Điểm mới của mỗi người chơi phụ trả lời đúng:

`S_mới = S + 10`

### 7.2. Ví dụ

Người chơi chính hiện có 100 điểm. Trong lượt chơi có 20 người chơi phụ, gồm:

- 12 người trả lời đúng.
- 8 người trả lời sai.

Người chơi chính được cộng:

`10 + 8 × 10 = 90 điểm.`

Điểm mới của người chơi chính:

`100 + 90 = 190 điểm.`

Mỗi người chơi phụ trả lời đúng được cộng thêm 10 điểm. Tám người chơi phụ trả lời sai bị loại và mang về 0 điểm.

### 7.3. Điều kiện tiếp tục hoặc kết thúc

- Nếu vẫn còn người chơi phụ và chưa hoàn thành 20 lượt, cuộc thi tiếp tục.
- Nếu toàn bộ người chơi phụ bị loại, người chơi chính giành chiến thắng và mang về toàn bộ số điểm hiện có.
- Nếu đã hoàn thành lượt thứ 20 và vẫn còn người chơi phụ, cuộc thi kết thúc. Tất cả người chơi còn quyền thi đấu được mang về số điểm hiện có.
## 8. Trường hợp người chơi chính trả lời sai

Người chơi chính được tính là trả lời sai khi:

- Xác nhận đáp án không chính xác.
- Không trả lời hoặc sử dụng quyền bỏ qua trong vòng 30 giây.
- Mất kết nối và không gửi được câu trả lời hoặc yêu cầu bỏ qua hợp lệ trước khi hết thời gian.

Khi người chơi chính trả lời sai:

- Người chơi chính bị loại trực tiếp khỏi cuộc thi và mang về 0 điểm.
- Những người chơi phụ trả lời sai cũng bị loại và mang về 0 điểm.
- Những người chơi phụ trả lời đúng được cộng thêm 10 điểm.
- Toàn bộ số điểm hiện tại của người chơi chính được cộng với số người chơi phụ trả lời sai nhân với 10.
- Tổng số điểm này được chia đều cho những người chơi phụ trả lời đúng.
- Nếu số điểm không chia hết, lấy phần nguyên và bỏ phần dư.
### 8.1. Công thức tính điểm

Quy ước:

- P: Điểm hiện tại của người chơi chính.
- W: Số người chơi phụ trả lời sai.
- C: Số người chơi phụ trả lời đúng.
- S: Điểm hiện tại của một người chơi phụ trả lời đúng.

Tổng điểm cần phân phối:

`D = P + W × 10`

Điểm phân phối cho mỗi người chơi phụ trả lời đúng, với C > 0:

`A = floor(D / C)`

Điểm mới của mỗi người chơi phụ trả lời đúng:

`S_mới = S + 10 + A`

Trong đó floor là phép lấy phần nguyên sau khi chia.

### 8.2. Ví dụ

Người chơi chính có 150 điểm. Trong lượt chơi có 10 người chơi phụ, gồm:

- 4 người trả lời đúng.
- 6 người trả lời sai.

Tổng điểm cần phân phối:

`150 + 6 × 10 = 210 điểm.`

Mỗi người chơi phụ trả lời đúng nhận được:

`210 / 4 = 52 điểm, dư 2 điểm.`

Hai điểm dư bị loại bỏ.

Tổng điểm cộng thêm của mỗi người chơi phụ trả lời đúng:

`10 + 52 = 62 điểm.`

Người chơi chính và 6 người chơi phụ trả lời sai bị loại, mang về 0 điểm.

### 8.3. Có từ hai người chơi phụ trả lời đúng trở lên

- Server xác định người chơi phụ trả lời đúng nhanh nhất trong lượt chơi đó.
- Người chơi này được lựa chọn làm người chơi chính mới.
- Server công bố số thứ tự và thông tin của người chơi chính mới.
- Người chơi chính mới giữ nguyên số điểm đã tích lũy sau khi phân phối điểm.
- Người chơi chính mới được cấp 1 quyền bỏ qua câu hỏi.
- Bộ đếm lượt chơi được đặt lại về 0.
- Hệ thống công bố người chơi chính mới trong 5 giây.
- Cuộc thi tiếp tục với một chu kỳ tối đa 20 lượt câu hỏi mới.

Không tổ chức thêm câu hỏi lựa chọn người chơi chính trong trường hợp này.

### 8.4. Chỉ còn một người chơi phụ trả lời đúng

- Người chơi phụ duy nhất trả lời đúng được cộng thêm 10 điểm.
- Người chơi này nhận toàn bộ số điểm cần phân phối.
- Server công bố người chơi này trở thành người chơi chính mới.
- Do không còn người chơi phụ nào khác, người chơi chính mới giành chiến thắng ngay lập tức.
- Người chiến thắng mang về toàn bộ số điểm sau khi hoàn thành việc tính điểm.
- Cuộc thi kết thúc.
### 8.5. Không có người chơi phụ nào trả lời đúng

- Tất cả người chơi đều bị loại.
- Không thực hiện phân phối điểm.
- Cuộc thi kết thúc và không có người chiến thắng.
- Tất cả người chơi mang về 0 điểm.
## 9. Trường hợp người chơi chính sử dụng quyền bỏ qua

### 9.1. Quy định sử dụng

- Mỗi người chơi khi được lựa chọn làm người chơi chính được cấp 1 quyền bỏ qua câu hỏi.
- Quyền bỏ qua chỉ được sử dụng trong thời gian trả lời 30 giây.
- Người chơi chính chỉ được sử dụng quyền bỏ qua khi chưa xác nhận đáp án.
- Sau khi xác nhận sử dụng quyền bỏ qua, người chơi chính không được gửi đáp án cho câu hỏi đó.
- Sau khi sử dụng, số quyền bỏ qua còn lại bằng 0.
- Quyền bỏ qua không được khôi phục khi chuyển sang câu hỏi tiếp theo.
- Người chơi chính vẫn giữ nguyên vai trò sau khi sử dụng quyền bỏ qua.
- Câu hỏi được bỏ qua vẫn được tính là một lượt trong giới hạn 20 lượt câu hỏi.
- Server tiếp tục chờ những người chơi phụ hoàn thành việc trả lời trước khi xử lý kết quả.
### 9.2. Quy định tính điểm

- Người chơi chính bị trừ một nửa số điểm hiện có.
- Nếu điểm hiện tại là số lẻ, số điểm bị trừ được lấy phần nguyên.
- Người chơi chính không được cộng thêm 10 điểm trong lượt này.
- Người chơi phụ trả lời đúng được cộng thêm 10 điểm.
- Người chơi phụ trả lời sai bị loại trực tiếp và mang về 0 điểm.
- Số điểm bị trừ của người chơi chính được cộng với số người chơi phụ trả lời sai nhân với 10.
- Tổng số điểm này được chia đều cho những người chơi phụ trả lời đúng.
- Nếu phép chia không chia hết, hệ thống lấy phần nguyên và bỏ phần dư.
- Số lượt chơi tăng thêm 1.
### 9.3. Công thức tính điểm

Quy ước:

- P: Điểm hiện tại của người chơi chính.
- W: Số người chơi phụ trả lời sai.
- C: Số người chơi phụ trả lời đúng.
- S: Điểm hiện tại của một người chơi phụ trả lời đúng.

Điểm bị trừ của người chơi chính:

`L = floor(P / 2)`

Điểm còn lại của người chơi chính:

`P_mới = P − L`

Tổng điểm cần phân phối:

`D = L + W × 10`

Điểm phân phối cho mỗi người chơi phụ trả lời đúng, với C > 0:

`A = floor(D / C)`

Điểm mới của mỗi người chơi phụ trả lời đúng:

`S_mới = S + 10 + A`

### 9.4. Ví dụ

Người chơi chính hiện có 85 điểm và sử dụng quyền bỏ qua.

Trong lượt chơi có:

- 3 người chơi phụ trả lời đúng.
- 2 người chơi phụ trả lời sai.

Điểm người chơi chính bị trừ:

`floor(85 / 2) = 42 điểm.`

Điểm người chơi chính còn lại:

`85 − 42 = 43 điểm.`

Tổng điểm cần phân phối:

`42 + 2 × 10 = 62 điểm.`

Điểm phân phối cho mỗi người chơi phụ trả lời đúng:

`floor(62 / 3) = 20 điểm.`

Hai điểm dư bị loại bỏ.

Mỗi người chơi phụ trả lời đúng được cộng thêm:

`10 + 20 = 30 điểm.`

Hai người chơi phụ trả lời sai bị loại và mang về 0 điểm.

### 9.5. Không có người chơi phụ nào trả lời đúng

Nếu người chơi chính sử dụng quyền bỏ qua và toàn bộ người chơi phụ trả lời sai:

- Người chơi chính vẫn bị trừ một nửa số điểm theo quy định.
- Tất cả người chơi phụ bị loại và mang về 0 điểm.
- Tổng số điểm cần phân phối không được phân phối cho bất kỳ người chơi nào.
- Người chơi chính giành chiến thắng.
- Người chơi chính mang về số điểm còn lại sau khi bị trừ.
- Cuộc thi kết thúc.
## 10. Quy định về số lượt câu hỏi

### 10.1. Giới hạn lượt chơi

- Sau khi lựa chọn được người chơi chính, cuộc thi bắt đầu một chu kỳ tối đa 20 lượt câu hỏi.
- Các câu hỏi dùng để lựa chọn người chơi chính ban đầu không được tính vào chu kỳ này.
- Mỗi câu hỏi đã hoàn thành việc xử lý kết quả được tính là một lượt chơi.
- Câu hỏi mà người chơi chính sử dụng quyền bỏ qua vẫn được tính vào số lượt chơi.
- Khi người chơi chính trả lời đúng hoặc sử dụng quyền bỏ qua, bộ đếm lượt chơi tiếp tục tăng.
- Khi người chơi chính trả lời sai và lựa chọn được người chơi chính mới, bộ đếm lượt chơi được đặt lại về 0.
- Điểm số của những người chơi còn quyền thi đấu không bị đặt lại.
- Người chơi chính mới được cấp 1 quyền bỏ qua.
- Người chơi đã bị loại không được quay lại cuộc thi.
### 10.2. Hoàn thành lượt thứ 20

Nếu tại lượt thứ 20, người chơi chính trả lời đúng hoặc sử dụng quyền bỏ qua và vẫn còn người chơi phụ trả lời đúng:

- Server hoàn thành việc tính điểm của lượt thứ 20.
- Cuộc thi kết thúc.
- Người chơi chính được mang về toàn bộ số điểm hiện có.
- Những người chơi phụ còn quyền thi đấu được mang về toàn bộ số điểm hiện có.
- Những người chơi đã bị loại mang về 0 điểm.
### 10.3. Người chơi chính trả lời sai tại lượt thứ 20

- Server vẫn xử lý việc loại người chơi và phân phối điểm theo luật.
- Nếu còn từ hai người chơi phụ trả lời đúng trở lên, hệ thống lựa chọn người chơi chính mới và bắt đầu một chu kỳ 20 lượt mới.
- Nếu chỉ còn một người chơi phụ trả lời đúng, người chơi đó giành chiến thắng ngay lập tức.
- Nếu không còn người chơi phụ trả lời đúng, cuộc thi kết thúc và không có người chiến thắng.

Giới hạn 20 lượt câu hỏi được áp dụng cho từng chu kỳ của người chơi chính, không phải giới hạn tổng số câu hỏi của toàn bộ trận đấu.

## 11. Quy định quản lý và phân phối điểm

- Tất cả người chơi bắt đầu trận đấu với 0 điểm.
- Điểm số được lưu trữ dưới dạng số nguyên không âm.
- Không sử dụng điểm thập phân.
- Khi chia điểm, hệ thống sử dụng phép chia lấy phần nguyên.
- Phần dư của phép chia bị loại bỏ.
- Khi sử dụng quyền bỏ qua, số điểm bị trừ được tính bằng phép chia nguyên cho 2.
- Không thực hiện phép chia nếu không có người chơi nhận điểm.
- Điểm tích lũy của người chơi phụ bị loại không được sử dụng để thay thế khoản thưởng cố định 10 điểm cho mỗi người chơi phụ trả lời sai.
- Người chơi bị loại không được mang về số điểm đã tích lũy.
- Điểm tích lũy trong quá trình thi đấu và điểm thực tế mang về sau cuộc thi được quản lý riêng biệt.
- Server chịu trách nhiệm tính toán, lưu trữ và đồng bộ điểm số đến các client có quyền nhận dữ liệu trận đấu.
- Client không được tự ý thay đổi điểm số.
## 12. Quy định xử lý mất kết nối và thoát trận

### 12.1. Người chơi chính mất kết nối

- Server phát hiện và ghi nhận trạng thái mất kết nối.
- Người chơi chính được phép kết nối lại trong thời gian trả lời còn lại của mình.
- Đồng hồ đếm ngược không dừng và không được gia hạn.
- Nếu kết nối lại thành công, người chơi được khôi phục số thứ tự, vai trò, điểm số, quyền bỏ qua và trạng thái thi đấu.
- Nếu hết thời gian mà người chơi chính chưa gửi đáp án hoặc yêu cầu bỏ qua hợp lệ, người chơi chính được tính là trả lời sai.
- Hệ thống xử lý theo quy định đối với trường hợp người chơi chính trả lời sai.
### 12.2. Người chơi phụ mất kết nối

- Server ghi nhận trạng thái mất kết nối.
- Người chơi phụ được phép kết nối lại trong thời gian trả lời còn lại.
- Đồng hồ đếm ngược không dừng và không được gia hạn.
- Nếu hết 15 giây mà chưa gửi được câu trả lời hợp lệ, người chơi phụ được tính là trả lời sai và bị loại.
### 12.3. Mất kết nối sau khi xác nhận đáp án

- Nếu server đã tiếp nhận câu trả lời hợp lệ trước khi người chơi mất kết nối, câu trả lời đó vẫn được giữ nguyên.
- Kết quả đúng hoặc sai được xác định dựa trên câu trả lời đã được server lưu lại.
- Người chơi không bị tính là trả lời sai chỉ vì mất kết nối sau khi đã xác nhận đáp án.
- Quy định tương tự được áp dụng đối với yêu cầu bỏ qua hợp lệ của người chơi chính.
- Khi kết nối lại, người chơi không được gửi lại hoặc thay đổi đáp án đã xác nhận.
- Nếu người chơi đã bị loại trong thời gian mất kết nối, server từ chối yêu cầu quay lại trận đấu.
### 12.4. Người chơi chủ động thoát khỏi trận đấu

- Người chơi chủ động thoát khỏi trận đấu khi đang còn quyền thi đấu được xử lý tương tự trường hợp mất kết nối.
- Nếu người chơi chưa xác nhận đáp án, hệ thống tiếp tục chờ đến khi hết thời gian trả lời.
- Nếu người chơi đã xác nhận đáp án hợp lệ, đáp án đó vẫn được sử dụng để xác định kết quả.
- Người chơi chỉ được quay lại thi đấu nếu vẫn còn quyền tham gia cuộc thi.
- Người chơi đã bị loại không được quay lại trận đấu dưới bất kỳ vai trò nào.
## 13. Quy định về chức năng trò chuyện

- Người chơi có thể sử dụng chức năng trò chuyện khi chức năng này được mở.
- Chức năng trò chuyện được mở trong phòng chờ, thời gian công bố kết quả và sau khi kết thúc cuộc thi đối với những người vẫn còn trong phòng.
- Chức năng trò chuyện bị tạm khóa trong thời gian trả lời câu hỏi.
- Server từ chối các yêu cầu gửi tin nhắn trong thời gian chức năng trò chuyện bị khóa.
- Khi kết thúc giai đoạn trả lời, hệ thống tự động mở lại chức năng trò chuyện cho những người chơi còn quyền thi đấu.
- Người chơi bị loại không được gửi hoặc nhận tin nhắn trong trận đấu.
- Tin nhắn không được tác động đến thời gian, điểm số hoặc kết quả thi đấu.
- Server kiểm tra tính hợp lệ của tin nhắn trước khi chuyển tiếp.
## 14. Quy định về tài khoản và phiên đăng nhập

- Người chơi phải đăng ký tài khoản trước khi tham gia thi đấu.
- Thông tin đăng nhập được xác thực tại server.
- Mỗi tài khoản chỉ được phép có một phiên thi đấu hoạt động tại một thời điểm.
- Không cho phép một tài khoản tham gia cùng một trận đấu bằng nhiều thiết bị đồng thời.
- Không cho phép một tài khoản chiếm nhiều vị trí người chơi trong cùng một trận đấu.
- Server xác thực phiên đăng nhập trước khi chấp nhận các thao tác của người chơi.
- Khi kết nối lại, server phải xác minh đúng tài khoản và phiên thi đấu trước khi khôi phục trạng thái.
- Những yêu cầu không có phiên hợp lệ hoặc không đúng quyền hạn phải bị từ chối.
- Mật khẩu không được lưu dưới dạng văn bản thuần túy trong cơ sở dữ liệu.
- Việc bị loại khỏi trận đấu không làm mất tài khoản hoặc phiên đăng nhập của người chơi trên hệ thống.
## 15. Quy định quản lý ngân hàng câu hỏi

- Các câu hỏi được quản lý và cung cấp bởi server.
- Mỗi câu hỏi có nội dung, các phương án trả lời và đáp án đúng.
- Server chịu trách nhiệm lựa chọn câu hỏi cho từng lượt chơi.
- Client chỉ nhận nội dung câu hỏi và các phương án trả lời trong thời gian thi đấu.
- Đáp án đúng chỉ được công bố sau khi kết thúc giai đoạn trả lời.
- Ngân hàng câu hỏi phải có đủ dữ liệu để phục vụ nhiều chu kỳ thi đấu liên tiếp.
### 15.1. Trường hợp hết ngân hàng câu hỏi

Nếu server không còn câu hỏi phù hợp để tiếp tục cuộc thi:

- Server dừng việc tạo lượt chơi mới.
- Cuộc thi kết thúc với trạng thái riêng là hết ngân hàng câu hỏi.
- Không mặc định coi tất cả người chơi trả lời sai.
- Không mặc định loại những người chơi còn quyền thi đấu.
- Server lưu lại trạng thái, điểm số và diễn biến của cuộc thi.
- Hệ thống thông báo rõ nguyên nhân kết thúc cho những người chơi còn trong trận đấu.

MAIN và SUB còn quyền thi đấu mang về toàn bộ điểm tích lũy hiện tại. Người đã bị loại mang về 0 điểm.

Server không tự động phát lại câu hỏi đã dùng để kéo dài trận.

Hết ngân hàng câu hỏi là kết quả của việc không còn câu hỏi hợp lệ, khác với lỗi truy vấn database hoặc lỗi hệ thống. Quy tắc hết câu hỏi không tự động áp dụng cho lỗi kỹ thuật.

Xếp hạng theo điểm mang về giảm dần và áp dụng đồng hạng đúng mục 17. Không dùng tốc độ trả lời, thời gian đăng ký, user_id hoặc số thứ tự để phá đồng hạng.

## 16. Điều kiện kết thúc cuộc thi

### 16.1. Người chơi chính trả lời đúng và loại được toàn bộ người chơi phụ

- Người chơi chính giành chiến thắng.
- Người chơi chính mang về toàn bộ số điểm sau khi tính điểm lượt cuối.
- Tất cả người chơi bị loại mang về 0 điểm.
### 16.2. Người chơi chính bỏ qua và toàn bộ người chơi phụ trả lời sai

- Người chơi chính giành chiến thắng.
- Người chơi chính mang về số điểm còn lại sau khi bị trừ một nửa.
- Những người chơi phụ mang về 0 điểm.
### 16.3. Người chơi chính trả lời sai và chỉ còn một người chơi phụ trả lời đúng

- Người chơi phụ duy nhất trả lời đúng được chọn làm người chơi chính mới.
- Người chơi chính mới giành chiến thắng ngay lập tức.
- Người chiến thắng mang về toàn bộ số điểm sau khi nhận điểm thưởng và điểm phân phối.
- Những người chơi bị loại mang về 0 điểm.
### 16.4. Hoàn thành chu kỳ 20 lượt câu hỏi

Nếu người chơi chính hoàn thành chu kỳ 20 lượt mà không bị loại:

- Cuộc thi kết thúc sau khi hoàn thành việc tính điểm.
- Người chơi chính được mang về toàn bộ số điểm hiện có.
- Những người chơi phụ còn quyền thi đấu được mang về toàn bộ số điểm hiện có.
- Những người chơi đã bị loại mang về 0 điểm.
- Thứ hạng chung cuộc được xác định hoàn toàn dựa trên số điểm mang về.
### 16.5. Tất cả người chơi trả lời sai

- Cuộc thi kết thúc.
- Không có người chiến thắng.
- Tất cả người chơi mang về 0 điểm.
- Hệ thống hiển thị thông báo không có người chiến thắng trước khi đưa những người chơi bị loại về trang chủ.
### 16.6. Hết ngân hàng câu hỏi

- Cuộc thi kết thúc với trạng thái hết ngân hàng câu hỏi.
- Hệ thống thông báo nguyên nhân kết thúc và lưu lại trạng thái trận đấu.
- Không sử dụng trạng thái tất cả người chơi trả lời sai để thay thế.

Điểm mang về và thứ hạng được xác định theo mục 15.1 và mục 17.
## 17. Bảng xếp hạng chung cuộc

### 17.1. Công bố kết quả

Sau khi cuộc thi kết thúc, server tổng hợp số điểm thực tế mà mỗi người chơi mang về và xây dựng bảng xếp hạng chung cuộc.

Bảng xếp hạng hiển thị:

- Thứ hạng.
- Số thứ tự người chơi trong trận đấu.
- Tên người chơi.
- Vai trò khi kết thúc cuộc thi.
- Số điểm mang về.
### 17.2. Quy tắc xếp hạng

- Người chơi được sắp xếp theo số điểm mang về từ cao xuống thấp.
- Người chơi mang về 0 điểm không được hiển thị trong bảng xếp hạng.
- Những người chơi có cùng số điểm được xếp cùng thứ hạng.
- Thứ hạng của một người chơi bằng số người có điểm cao hơn người đó cộng với 1.
- Thứ hạng tiếp theo được xác định dựa trên số lượng người chơi đứng trước.
- Không sử dụng tốc độ trả lời để phân biệt thứ hạng giữa những người chơi bằng điểm.
- Không ưu tiên thứ hạng dựa trên vai trò người chơi chính hay người chơi phụ.
- Người chơi phụ có số điểm mang về cao hơn người chơi chính được xếp hạng cao hơn.
- Nếu có nhiều người cùng đạt số điểm cao nhất, những người đó được đồng hạng nhất.
### 17.3. Ví dụ bảng xếp hạng

| Thứ hạng | Số người chơi | Vai trò cuối trận | Điểm mang về |
| --- | --- | --- | --- |
| 1 | 25 | Người chơi phụ | 850 |
| 2 | 08 | Người chơi chính | 700 |
| 3 | 36 | Người chơi phụ | 500 |
| 4 | 12 | Người chơi phụ | 350 |
| 5 | 45 | Người chơi phụ | 200 |
| 5 | 72 | Người chơi phụ | 200 |
| 7 | 91 | Người chơi phụ | 180 |

Hai người chơi có cùng 200 điểm được xếp cùng thứ hạng 5. Người có điểm thấp hơn tiếp theo được xếp hạng 7.

### 17.4. Trường hợp tất cả người chơi mang về 0 điểm

- Bảng xếp hạng không hiển thị người chơi nào.
- Hệ thống hiển thị thông báo không có người chơi đạt điểm mang về.
- Trạng thái có người chiến thắng hay không được xác định riêng theo điều kiện kết thúc cuộc thi.
### 17.5. Lưu trữ kết quả

- Kết quả trận đấu được lưu vào cơ sở dữ liệu.
- Server gửi kết quả chung cuộc đến những người chơi còn trong trận đấu.
- Người chơi đã bị loại có thể xem lại kết quả trong lịch sử thi đấu sau khi cuộc thi kết thúc.
- Việc xem lịch sử thi đấu không đồng nghĩa với việc được theo dõi trực tiếp trận đấu đang diễn ra.
### 17.6. Bảng xếp hạng tổng

Tổng điểm người chơi = Tổng điểm mang về của người chơi trong các trận đấu đã kết thúc hợp lệ.

Xếp hạng theo tổng điểm giảm dần. Người bằng tổng điểm đồng hạng, với thứ hạng bằng 1 cộng số người có tổng điểm cao hơn. Không dùng tiêu chí phá đồng hạng.

Không cộng điểm tích lũy của trận đang diễn ra hoặc điểm của trận chưa kết thúc hợp lệ. Người bị loại chỉ đóng góp điểm mang về bằng 0.

Mỗi kết quả trận chỉ được tính một lần. Kết quả đã lưu phải tồn tại sau khi server khởi động lại.

Ví dụ bảng xếp hạng tổng:

| Người chơi | Trận 1 | Trận 2 | Trận 3 | Tổng điểm | Hạng |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 120 | 80 | 0 | 200 | 1 |
| B | 100 | 50 | 50 | 200 | 1 |
| C | 0 | 70 | 90 | 160 | 3 |
| D | 50 | 30 | 0 | 80 | 4 |

## 18. Quy định xử lý đồng thời và đồng bộ hệ thống

- Server là thành phần duy nhất có quyền quyết định trạng thái và kết quả thi đấu.
- Server xác định thứ tự trả lời dựa trên thứ tự tiếp nhận các câu trả lời hợp lệ.
- Không sử dụng thời gian trên thiết bị của người chơi để xác định người trả lời nhanh nhất.
- Mỗi người chơi chỉ được gửi một câu trả lời hợp lệ cho mỗi câu hỏi.
- Server từ chối các câu trả lời trùng lặp, quá thời hạn hoặc không thuộc lượt chơi hiện tại.
- Server kiểm tra quyền hạn trước khi chấp nhận yêu cầu sử dụng quyền bỏ qua.
- Người chơi đã xác nhận đáp án không được sử dụng quyền bỏ qua trong cùng lượt.
- Người chơi đã xác nhận bỏ qua không được tiếp tục gửi đáp án.
- Mỗi lượt chơi chỉ được thực hiện tính điểm và thay đổi trạng thái một lần.
- Server phải đảm bảo tính nhất quán khi nhiều người chơi gửi yêu cầu đồng thời.
- Các thay đổi về điểm số, vai trò và trạng thái phải được đồng bộ đến client có quyền nhận dữ liệu.
- Client không được tự quyết định kết quả trả lời, thời gian kết thúc, điểm số hoặc người chiến thắng.
- Server không gửi đáp án đúng hoặc kết quả trả lời của người chơi khác trước khi kết thúc giai đoạn trả lời.
- Server phải thu hồi quyền truy cập dữ liệu trận đấu của người chơi đã bị loại.
- Không chỉ ẩn giao diện thi đấu ở client mà phải thực hiện kiểm tra quyền truy cập tại server.
## 19. Ghi nhật ký hoạt động

### 19.1. Hoạt động tài khoản và kết nối

- Đăng ký tài khoản.
- Đăng nhập và đăng xuất.
- Tạo và kết thúc phiên đăng nhập.
- Kết nối, mất kết nối và kết nối lại.
- Từ chối kết nối khi đạt giới hạn.
- Tham gia hoặc rời khỏi trận đấu.
- Cấp số thứ tự cho người chơi.
- Từ chối yêu cầu tham gia trận đấu đang diễn ra.
### 19.2. Hoạt động thi đấu

- Bắt đầu đếm ngược.
- Bắt đầu cuộc thi.
- Gửi câu hỏi lựa chọn người chơi chính.
- Công bố người chơi chính.
- Bắt đầu lượt câu hỏi.
- Tiếp nhận câu trả lời.
- Hết thời gian trả lời.
- Kết quả trả lời đúng hoặc sai.
- Sử dụng quyền bỏ qua.
- Thay đổi điểm số.
- Phân phối điểm.
- Loại người chơi.
- Thu hồi quyền tham gia trận đấu.
- Từ chối yêu cầu quay lại của người chơi đã bị loại.
- Thay đổi người chơi chính.
- Bắt đầu chu kỳ 20 lượt mới.
- Công bố kết quả từng lượt.
### 19.3. Hoạt động kết thúc cuộc thi

- Kết thúc cuộc thi.
- Nguyên nhân kết thúc.
- Công bố người chiến thắng.
- Tổng hợp điểm mang về.
- Công bố bảng xếp hạng.
- Lưu trữ kết quả vào cơ sở dữ liệu.

Nhật ký hoạt động phục vụ quản lý hệ thống, kiểm thử, xử lý lỗi và đối chiếu kết quả thi đấu.

Không ghi mật khẩu hoặc thông tin xác thực nhạy cảm vào nhật ký.

## 20. Bảng thông số cấu hình trò chơi

| Thông số | Giá trị |
| --- | --- |
| Số người chơi tối thiểu | 2 |
| Số người chơi tối đa | 100 |
| Khoảng số thứ tự người chơi | 1–100 |
| Điểm khởi đầu | 0 điểm |
| Thời gian đếm ngược bắt đầu | 10 giây |
| Thời gian câu hỏi chọn người chơi chính | 15 giây |
| Thời gian công bố người chơi chính | 5 giây |
| Thời gian trả lời của người chơi phụ | 15 giây |
| Thời gian trả lời của người chơi chính | 30 giây |
| Thời gian hiển thị kết quả mỗi lượt | 5 giây |
| Thời gian công bố người chơi chính mới | 5 giây |
| Điểm thưởng trả lời đúng | 10 điểm |
| Điểm thưởng tương ứng mỗi người phụ sai | 10 điểm |
| Quyền bỏ qua mỗi người chơi chính | 1 lần |
| Tỷ lệ điểm bị trừ khi bỏ qua | 50%, lấy phần nguyên |
| Số lượt tối đa mỗi chu kỳ | 20 |
| Điểm mang về của người bị loại | 0 điểm |
| Quy tắc phân phối điểm | Chia nguyên, bỏ phần dư |
| Thời gian kết nối lại | Thời gian trả lời còn lại |
| Phiên thi đấu đồng thời mỗi tài khoản | 1 |
| Chế độ khán giả | Không hỗ trợ |
| Tham gia khi trận đang diễn ra | Không cho phép |
| Người chơi bị loại | Thoát trận, trở về trang chủ |
| Trò chuyện trong thời gian trả lời | Tạm khóa |
| Cách xếp hạng | Giảm dần theo điểm, cho phép đồng hạng |

Các thông số trò chơi được quản lý tập trung trong cấu hình của server để thuận tiện cho quá trình triển khai, kiểm thử, bảo trì và điều chỉnh hệ thống.
