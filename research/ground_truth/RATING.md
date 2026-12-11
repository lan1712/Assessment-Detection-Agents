# Chấm độc lập cho bộ synthetic W23

Các đường dẫn `templates/` dưới đây tính từ thư mục Offline Toolkit mà TV4 được cấp riêng. Mỗi người chấm lưu bản điền trong thư mục riêng của nhóm.

TV4 chọn đúng phiên bản manifest, source, kết quả test và rubric đã được phép cho từng sample_id. Ghi digest của rubric, test set và evidence cùng bản bàn giao riêng. Khi digest còn là placeholder hoặc chưa xác nhận quyền sử dụng, đánh dấu chờ và dừng chấm mẫu đó.

1. Với mỗi tiêu chí của rubric, ghi criterion_key, mô tả, điểm tối đa và loại evidence mà hai người chấm được xem. Hai người dùng cùng một bản. Với correctness, đối chiếu kết quả test và quy tắc tính điểm đã duyệt.
2. Mỗi người dùng một bản riêng của `templates/ground_truth_individual.csv`. Chấm từng tiêu chí, ghi ID người chấm, thời điểm và trạng thái blind_to_ai trung thực. Giữ riêng hai bản đến khi cả hai đã nộp. Hai người chưa được xem đầu ra A/B/C hoặc điểm của nhau.
3. Nếu thiếu bản chấm, tiêu chí hoặc evidence, ghi **missing** trong nhật ký riêng và để trống điểm. Bản ghi sai mẫu/rubric, trùng người chấm, ngoài thang hoặc mất tính độc lập là **invalid**. Ghi nguyên nhân và giữ lịch sử khi yêu cầu chấm lại. Số 0 chỉ dùng khi người chấm thực sự cho 0.
4. Đối chiếu hai bản theo sample_id và criterion_key. Ghi điểm thống nhất, lý do (kể cả khi hai người đồng ý), hai reviewer ID và bằng chứng phê duyệt thực tế vào `templates/ground_truth_consensus.csv`. Chênh lệch chưa giải quyết vẫn chờ, không lấy trung bình tự động.
5. Dùng kết quả đã được duyệt để điền `templates/ground_truth.json` ở nơi lưu riêng. TV4 kiểm đủ tiêu chí, danh tính hai người khác nhau, giới hạn điểm và lý do consensus trước khi giao cho người chạy evaluation. Giữ bản chấm và metadata phê duyệt ngoài Git.

### Phiếu cấu hình rubric (điền riêng trước khi chấm)

| Sample hoặc nhóm mẫu | Phiên bản / digest rubric | criterion_key | Mô tả tiêu chí và quy tắc chấm | Điểm tối đa | Evidence được phép |
|---|---|---|---|---:|---|
| | | | | | |

Reviewer cho #14 là lan1712 và huytpd1501. Bảng trống là mẫu bàn giao, chưa có consensus hay phê duyệt thực tế.
