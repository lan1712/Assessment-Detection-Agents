# Codentity AI · D1 v1.4 · Review 2
## Cách đọc
Ba bảng demo_* giữ nguyên từ staging #116. Hai tệp 01 và 02 đề xuất 21 bảng nghiệp vụ và các ràng buộc để thử cục bộ. ID tài khoản từ demo_users.id, vai trò từ demo_slots.role qua username. Không sao chép khóa, phiên hoặc nội dung MySQL. Với tài khoản ngoài demo phải duyệt lại cơ chế định danh trước khi chuyển.

```mermaid
erDiagram
 demo_slots ||--o| demo_users : activates
 demo_users ||--o| demo_sessions : authenticates
 demo_users ||--o{ classes : teaches
 classes ||--o{ members : contains
 demo_users ||--o{ members : joins
 demo_users ||--o{ assessments : authors
 assessments ||--o{ revisions : versions
 revisions ||--o{ languages : permits
 revisions ||--o{ criteria : scores
 revisions ||--o{ tests : checks
 classes ||--o{ deliveries : receives
 revisions ||--o{ deliveries : assigned
 deliveries ||--o{ recipients : scopes
 demo_users ||--o{ recipients : eligible
 recipients ||--o{ runs : tries
 recipients ||--o| submissions : submits
 deliveries ||--o| batches : closes
 batches ||--|{ scans : partitions
 scans ||--|{ frozen : groups
 submissions ||--o| frozen : snapshots
 frozen ||--o{ pairs : left
 frozen ||--o{ pairs : right
 frozen ||--o| evaluations : assessed
 evaluations ||--o{ viva : asks
 evaluations ||--o{ decisions : publishes
 submissions o|--o{ jobs : processes
 scans o|--o{ jobs : compares
 revisions o|--o{ jobs : generates
 runs o|--o{ jobs : executes
 demo_users ||--o{ requests : retries
 demo_users o|--o{ events : audits
```

## Quy ước dữ liệu
- ID mới là UUID chữ thường. Mã sinh viên là chuỗi. Thời gian nghiệp vụ lưu giây UTC theo đồng hồ DB, trả RFC 3339. Các trường phiên cũ giữ nguyên định dạng của auth v1.
- Điểm 7.25 lưu 725, tổng rubric 1000. Tỷ lệ 68.50% lưu 6850. Khi đọc API chia 100. Chặn dữ liệu quá hai chữ số thập phân tại API, kiểm tra số nguyên an toàn trước bind. Không dùng số 0 cho kết quả thiếu.
- revision_id chỉ phiên bản đề đã duyệt, deliveries.revision là bộ đếm khi thay lịch, danh sách hoặc nhận bài. evaluations.revision riêng cho giữ và công bố. generation riêng cho thế hệ job. Không hoán đổi bốn giá trị.
- TV2 xác minh quyền ở mỗi truy vấn. TV6 chỉ nhận tham chiếu nội bộ. Judge nhận dữ liệu cần chạy, không nhận quyền D1. Mỗi kết quả gắn với ID bài, mã băm nội dung, phiên bản cấu hình và nguồn. Không ghi source, mã tham gia, token hay đáp án vào log.
- tests chứa ca PUBLIC và HIDDEN. Chỉ trả PUBLIC đã chọn, đã kiểm chứng của đề đã duyệt cho Student. Mẫu, rubric và test đã duyệt bất biến. Tạo revision mới khi cần sửa. Phải rà soát HTML và kiểm chứng đầu ra độc lập trước duyệt.
- Dữ liệu cặp lưu theo batch và ngôn ngữ, đưa ID nhỏ hơn về trái và đổi cả vùng dòng tương ứng. Tính max từ hai chiều. Với nhóm một bài báo UNAVAILABLE. Thiếu chi tiết báo PARTIAL, không suy đoán risk. Bằng chứng theo bài nằm trong kết quả job, không suy diễn từ cặp.
- jobs.evidence_json và evaluations.breakdown_json là dữ liệu nội bộ cần kiểm theo schema của từng công cụ. JSON hợp lệ về cú pháp chưa đủ để ghi điểm. Lưu thông tin nguồn mô phỏng, không đặt khóa vào bảng.

## Các thao tác cần cùng rà
| Sự kiện | Quy tắc ghi và xử lý tranh chấp |
|---|---|
| Giao đề | Một delivery cho mỗi lớp. Hợp nhất thành viên và MSSV theo user_id, đánh dấu BOTH khi trùng. DIRECT chỉ cấp quyền trên lần giao đó. Đề xuất chụp danh sách tại khi giao, không tự đổi bài cũ nếu thành viên bị gỡ. |
| Nộp bài | Kiểm tra quyền và mẫu trên API. Cùng batch ghi submission với accepted_at = unixepoch(), bản ghi chống lặp, JUDGE và STATIC nếu đủ điều kiện. Trigger tăng revision. Hai ngôn ngữ dùng cùng khóa duy nhất. |
| Chốt | Xem trước trả revision. Xác nhận có điều kiện theo chủ lớp, revision, trạng thái và tập bài. AUTO và Grade Now đi cùng đường ghi. MANUAL hết hạn đóng nhận bài, vẫn cho chốt sau đó. |
| Bất biến snapshot | Tính hash từ danh sách sắp theo ID với hash nguồn và phiên bản đề. Ghi batches bằng ID mới, scans theo ngôn ngữ và frozen cho từng bài. Phải đối chiếu đủ số bài. Mọi lệnh cùng D1 batch phải phụ thuộc lần ghi thắng. |
| Duyệt | Ghi decisions từ đúng revision và đúng chủ lớp hoặc AUTO nội bộ theo chính sách. Cùng batch ghi events. Ghi giữ tăng revision nếu chưa có quyết định. Thao tác ghi trước thắng. Cấm UPDATE và DELETE quyết định đã công bố. |

**Lưu ý cho TV2 và TV6.** Một UPDATE không khớp có thể trả 0 dòng mà không phát sinh lỗi SQL. Dùng INSERT … SELECT có điều kiện tạo batches từ delivery hợp lệ trước, ràng buộc unique delivery_id. Chỉ cập nhật delivery và tạo tác vụ khi EXISTS đúng batch_id mới do server sinh. Không dùng lại ID lần trước. Không gọi mạng trong batch. Nếu snapshot không đủ phải làm giao dịch thất bại trước commit. Thử rollback và cạnh tranh thực trên D1 riêng sau duyệt. Không dùng SELECT FOR UPDATE.

## Phạm vi bảo vệ
Các trigger minh họa một phần bất biến. API chịu trách nhiệm xác thực, quỹ thời gian, idempotency, kiểm tra khóa vùng mã, giới hạn tệp, quyền đọc và chuyển trạng thái. Chỉ dùng câu lệnh tham số hóa. Không dùng INSERT OR REPLACE trên dữ liệu đã chốt. Giới hạn dung lượng, thời gian lưu lượt chạy, khôi phục từ bản sao và kiểm thử migration cần nghiệm thu riêng. Không tự động chuyển dữ liệu từ Web58.

## Câu lệnh tham chiếu cho #109
[03-close.review.sql](03-close.review.sql) là một câu lệnh có tham số dùng để kiểm thử, không chạy trong bước khởi tạo bảng. Chuỗi xử lý thống nhất như sau.

1. API kiểm tra vai trò và confirm_close, tra requests để xử lý việc gửi lại. Đọc revision và các cặp (id, source_sha256) theo thứ tự id của lần giao từ cùng một snapshot. Máy chủ tạo batch_id mới, tính digest và xác nhận revision khớp bản xem trước.
2. Bind lần lượt batch_id, delivery_id, revision, digest, lý do và lecturer_id từ phiên. Với lịch tự động, chỉ bộ xử lý nền được đặt AUTO và truyền NULL ở vị trí cuối. Cả hai dùng cùng câu INSERT … SELECT. Việc thay đổi danh sách bài hay người nhận làm tăng revision.
3. Trigger check_batch xác nhận trạng thái còn cho phép chốt và đếm bài. Sau khi có batch, materialize_batch đổi sang GRADING, tách scans theo ngôn ngữ, ghi frozen và đối chiếu số lượng ngay trong cùng câu ghi. Lỗi ở bất kỳ bước nào phải hủy câu ghi. Với MANUAL đã CLOSED, deliveries.closed_at giữ thời điểm ngừng nhận, batches.closed_at là thời điểm chốt đợt.
4. Trong bản triển khai sau duyệt, đưa câu lệnh vào D1 batch cùng các lệnh ghi requests, events và job phụ thuộc ID vừa tạo. Không gọi dịch vụ ngoài. API chỉ trả 202 sau khi batch thành công. Phiên bản tham chiếu chưa tạo job hay thực thi HTTP.
5. Nếu không trả dòng, kiểm tra lại quyền và khóa chống lặp trước khi phân biệt ALREADY_FROZEN, NO_SUBMISSIONS và STALE_PREVIEW. Không gọi tiếp Judge, không trả 202 giả. Nếu lớp chỉ có một bài trong một ngôn ngữ, nhóm quét đó là UNAVAILABLE và cần giảng viên xử lý theo chính sách đã duyệt.

**Phân công rà soát.** Nghĩa kiểm đường ghi, dữ liệu phản hồi, quyền chủ lớp và phát lại. Tài kiểm đóng băng bài, thế hệ công việc và việc phục hồi. Hai bên cùng xác nhận chuẩn chuỗi dùng để tính snapshot_hash trước khi triển khai. Các giá trị digest rút gọn trong test chỉ dùng để kiểm tra liên kết.

## Review 03 · Nhật ký công bố
Khóa decisions là (submission_id, revision). Quyết định đầu dùng evaluations.revision. Từ lần tiếp theo, gradebook trả revision của quyết định mới nhất cộng một để ghi tiếp. Không ghi đè lịch sử. actor_id NULL chỉ dành cho AUTO. published_at là thời điểm ghi sự kiện kể cả thu hồi. current_publications chỉ chứa bản công bố còn hiệu lực.

## Review 04 · Theo dõi tác vụ

[Quy tắc và ánh xạ lỗi](10-Job-Monitoring.md) áp dụng cho [truy vấn tham khảo](05-jobs.review.sql). Lọc theo chủ lớp qua classes → deliveries → batches. Lấy job từng bài qua frozen.submission_id và job Similarity theo batch_id cùng language. Chỉ dùng generation mới nhất của job_key. Không thêm bảng. jobs.lease_owner và lease_until cùng có giá trị khi RUNNING và cùng NULL ở trạng thái khác. Chỉ ghi mã nội bộ trong danh mục đã thống nhất. Không trả trực tiếp hàng SQL cho trình duyệt.

## Review 05 · Auto Publish

Áp dụng [quy tắc Review 05](09-Publication.md) cho Gradebook và result/me. Dùng auto_eligible, waiting_deadline và publication_candidates trong cùng truy vấn có kiểm tra quyền. Chỉ current_publications cho phép hiển thị điểm đã công bố. Khi chờ hạn, result/me chỉ trả `{"status":"WAITING_DEADLINE"}`. Dùng Cache-Control no-store. FE có thể tải lại khi tới hạn, không tự công bố hoặc mở điểm bằng đồng hồ trình duyệt.
