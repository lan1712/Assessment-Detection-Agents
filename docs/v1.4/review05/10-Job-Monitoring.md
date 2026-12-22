# Job Monitoring · Review 04 · #109

Bản đề xuất cho TV2, TV6 và TV5. Batch hiển thị tiến độ cả đợt. Gradebook hiển thị kết quả từng bài. Job Monitoring giải thích bước xử lý và trạng thái phục hồi. Không mở thao tác retry trên giao diện ở phiên bản này.

## API và quyền

`GET /api/v2/deliveries/{delivery_id}/jobs?stage=JUDGE&state=QUEUED&language=cpp&limit=25`

- Chỉ giảng viên sở hữu lớp. Lấy danh tính từ phiên đăng nhập. Kiểm quyền trước khi chạy SQL, trả 401 nếu chưa đăng nhập, 403 nếu sai vai trò và 404 nếu không thấy delivery trong phạm vi được phép. Chủ lớp chưa chốt batch nhận HTTP 200 với {"items":[]}.
- [Truy vấn nội bộ](05-jobs.review.sql) dùng ?1 là ID giảng viên, ?2 delivery, ?3 stage, ?4 state, ?5 language. Bộ lọc bỏ trống truyền NULL. ?6 và ?7 là stage và id cuối trang trước hoặc hai chuỗi rỗng ở trang đầu. ?8 là limit + 1. Mặc định 25, cho phép 1–100. Trả tối đa limit dòng. Chỉ trả next_cursor nếu có dòng dư, lấy mốc từ dòng cuối **đã trả**. Cursor phải gắn với delivery và bộ lọc, xác thực tại BE. Sai tham số hoặc cursor trả 400 INVALID_REQUEST.
- Sắp xếp tăng theo stage rồi id. Đây là danh sách đang thay đổi. Khi refresh, đọc lại từ trang đầu. Chỉ lấy generation mới nhất. Mỗi ngôn ngữ một job SIMILARITY nếu đã tạo, không nhân theo số bài. Job từng bài có submission_id. Loại RUN thử và TEST_GEN.
- [Ví dụ phản hồi](Job-examples.json) dùng dữ liệu synthetic. Chỉ trả các trường được cho phép trong DeliveryJob. Giữ kín lease_owner, fence, job_key, error_code, log, evidence_json, bài làm, test ẩn và đáp án Viva. Giới hạn này cũng áp dụng cho thông báo lỗi.

## Mã lỗi và hành động

[Danh mục nội bộ](Job-errors.json) ánh xạ error_code sang mã an toàn. Không gửi nguyên văn lỗi dịch vụ. Lỗi chưa phân loại được ghi WORKER_ERROR. Nội dung gợi ý dưới đây dành cho FE.

| error_code nội bộ | Mã công khai | Thông báo | Có thể thử lại |
|---|---|---|---|
| JUDGE_TIMEOUT | JUDGE_UNAVAILABLE | Judge phản hồi quá hạn | Có điều kiện |
| JUDGE_UNAVAILABLE | JUDGE_UNAVAILABLE | Chưa kết nối được Judge | Có điều kiện |
| STATIC_TIMEOUT | STATIC_UNAVAILABLE | Phân tích tĩnh quá hạn | Có điều kiện |
| SIMILARITY_PROVIDER_ERROR | SIMILARITY_UNAVAILABLE | Dịch vụ so sánh gặp lỗi | Có điều kiện |
| AI_RATE_LIMIT | AI_LIMIT_REACHED | AI đạt giới hạn | Có điều kiện |
| FREE_TIER_UNVERIFIED | AI_ACCESS_UNVERIFIED | Chưa xác minh quyền dùng AI miễn phí | Không |
| AI_OUTCOME_UNKNOWN | AI_RESULT_UNCONFIRMED | Cần đối soát kết quả AI trước khi chạy lại | Không |
| SYNTHETIC_SAMPLE_REQUIRED | INPUT_REVIEW_REQUIRED | Cần kiểm tra dữ liệu mẫu | Không |
| LEASE_EXPIRED | PROCESSING_INTERRUPTED | Worker mất quyền xử lý | Có điều kiện |
| INVALID_EVIDENCE | EVIDENCE_INVALID | Bằng chứng không hợp lệ | Không |
| WORKER_STORAGE_UNAVAILABLE | STORAGE_UNAVAILABLE | Kho lưu trữ tạm gián đoạn | Có điều kiện |
| WORKER_ERROR | PROCESSING_ERROR | Lỗi xử lý cần kiểm tra | Không |

| Trạng thái | recovery_action | Trường đi kèm | Cách hiển thị |
|---|---|---|---|
| QUEUED lần đầu, RUNNING, SUCCEEDED | NONE | Bỏ cả ba trường lỗi và lịch | Đang chờ, đang chạy hoặc hoàn tất |
| QUEUED đã lên lịch lại | AUTO_RETRY | reason_code, next_retry_at | Cho xem lý do và giờ thử lại |
| FAILED hoặc BLOCKED | CONTACT_SUPPORT | blocker_code | Hiện nguyên nhân và mã job để báo vận hành |

Tài chỉ lên lịch lại nếu thao tác an toàn, còn lượt và ngân sách, xác định được kết quả lần trước và có thời điểm chạy tiếp. Đổi available_at từ Unix giây sang next_retry_at UTC theo RFC 3339. Hết lượt hoặc kết quả AI không rõ thì BLOCKED. Không tự gọi lại AI hoặc đổi sang Mock. HTTP 429/503 khi đọc API chỉ phản ánh yêu cầu đọc. WA, CE là kết quả chấm. NO_PEER đi tiếp ASSESS với risk null và duyệt tay theo [chính sách](09-Publication.md).

Gradebook chỉ hiện một blocker_code nếu có lỗi chặn liên quan đến bài. Chọn theo thứ tự JUDGE, STATIC, SIMILARITY cùng ngôn ngữ, ASSESS, VIVA. Job Monitoring vẫn liệt kê đầy đủ. Giữ điểm thủ công và chờ Viva dùng trạng thái nghiệp vụ riêng.

## Vòng đời lease

TV6 tạo ID ngẫu nhiên cho lần gọi Worker, không chứa thông tin người dùng. [Lệnh nhận job](05-API.md) dùng ?1 số giây lease dương, ?2 job ID, ?3 generation, ?4 owner. Chỉ RUNNING có owner và hạn lease. Ghi log nội bộ job_id, generation, fence, owner, thời gian và sự kiện nhận, hết hạn hoặc kết thúc để truy vết sau khi xóa owner.

Gia hạn và kết thúc phải khớp id, generation, fence, owner, RUNNING, lease còn hạn và chưa có generation mới. Cập nhật 0 dòng thì bỏ kết quả. Khi hết hạn, bộ thu hồi kiểm tra cùng bộ định danh và lease_until <= unixepoch() trước khi chuyển QUEUED hoặc BLOCKED. Xóa cả owner và hạn trong cùng lệnh khi rời RUNNING. Lần claim tiếp theo tăng fence. Không cho Worker cũ ghi điểm.

## Cần duyệt trước khi triển khai

TV2 xác nhận quyền, cursor và ưu tiên mã chặn. TV6 xác nhận danh mục lỗi và điều kiện phục hồi. TV5 xác nhận thông báo, lọc, tải lại và trang rỗng. Test hiện tại kiểm tra hợp đồng và SQL cục bộ. Cần test HTTP thật với người dùng khác lớp, cursor bị sửa, hai Worker cạnh tranh và tình huống mất phản hồi AI trước khi nghiệm thu.
