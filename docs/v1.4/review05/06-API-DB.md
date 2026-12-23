# Ma trận API và bảng nghiệp vụ

Đường dẫn tương đối dưới /api/v2. Tất cả yêu cầu bearer. Bảng liệt kê dữ liệu chính. Quyền sở hữu, đối tượng nhận bài và khóa chống lặp kiểm tra thêm theo 05-API.md.

| Task | Vai trò | Thao tác | Ý nghĩa | HTTP | Bảng chính |
|---|---|---|---|---|---|
| #103 | LECTURER | GET /revisions | Tra cứu phiên bản đề của tôi | 200 | assessments revisions languages criteria |
| #103 | LECTURER | POST /revisions | Tạo phiên bản đề | 201 | assessments revisions languages criteria |
| #103 | STUDENT | POST /deliveries/{delivery_id}/submissions | Nộp chính thức | 201 | submissions recipients deliveries languages jobs |
| #105 | LECTURER | DELETE /revisions/{revision_id}/tests/{test_id} | Xóa test nháp | 200 | revisions tests jobs |
| #105 | LECTURER | GET /revisions/{revision_id}/tests | Xem test và tình trạng sinh | 200 | revisions tests jobs |
| #105 | LECTURER | POST /revisions/{revision_id}/approve | Chốt các ca đã kiểm chứng | 200 | revisions tests jobs |
| #105 | LECTURER | POST /revisions/{revision_id}/test-drafts | Sinh hoặc sinh thêm test | 202 | revisions tests jobs |
| #106 | LECTURER | GET /classes | Các lớp tôi dạy | 200 | classes members recipients |
| #106 | LECTURER | GET /classes/{class_id}/deliveries | Lịch giao của lớp | 200 | deliveries recipients classes members revisions |
| #106 | LECTURER | GET /classes/{class_id}/members | Danh sách thành viên đang học | 200 | classes members recipients |
| #106 | LECTURER | PATCH /classes/{class_id} | Sửa tên lớp | 200 | classes members recipients |
| #106 | LECTURER | POST /classes | Tạo lớp | 201 | classes members recipients |
| #106 | LECTURER | POST /classes/{class_id}/join-code | Cấp mã lớp | 200 | classes members recipients |
| #106 | LECTURER | POST /classes/{class_id}/members | Thêm hoặc gỡ MSSV | 200 | classes members recipients |
| #106 | LECTURER | POST /deliveries | Giao một lớp, lặp cho từng lớp | 201 | deliveries recipients classes members revisions |
| #106 | STUDENT | GET /deliveries/me | Liệt kê đề được giao | 200 | deliveries recipients classes members revisions |
| #106 | STUDENT | POST /classes/join | Tham gia lớp | 200 | classes members recipients |
| #107 | STUDENT | GET /deliveries/{delivery_id} | Xem đề và test công khai | 200 | deliveries recipients revisions languages tests |
| #108 | STUDENT | GET /deliveries/{delivery_id}/runs/{run_id} | Xem lượt chạy của mình | 200 | runs jobs |
| #108 | STUDENT | POST /deliveries/{delivery_id}/runs | Chạy thử | 202 | runs jobs |
| #109 | LECTURER | GET /deliveries/{delivery_id}/jobs | Xem tiến trình chấm | 200 | classes deliveries batches scans frozen jobs |
| #109 | LECTURER | GET /deliveries/{delivery_id}/batch | Theo dõi đợt chấm của lần giao | 200 | deliveries batches scans frozen jobs |
| #109 | LECTURER | GET /deliveries/{delivery_id}/grade-preview | Xem trước chốt lớp | 200 | deliveries batches scans frozen jobs |
| #109 | LECTURER | PATCH /deliveries/{delivery_id}/schedule | Sửa hạn trước khi chốt | 200 | deliveries batches scans frozen jobs |
| #109 | LECTURER | POST /deliveries/{delivery_id}/grade-now | Chốt lớp và kích hoạt chấm | 202 | deliveries batches scans frozen jobs |
| #110 | LECTURER | GET /deliveries/{delivery_id}/submissions/{submission_id}/pairs | Xem cặp khớp cùng nhóm | 200 | pairs scans frozen submissions |
| #110 | LECTURER | GET /deliveries/{delivery_id}/submissions/{submission_id}/source | Xem mã trong phạm vi lớp | 200 | pairs scans frozen submissions |
| #111 | LECTURER | GET /deliveries/{delivery_id}/submissions/{submission_id}/viva | Xem câu hỏi riêng | 200 | viva evaluations |
| #112 | LECTURER | GET /deliveries/{delivery_id}/gradebook | Theo dõi kết quả theo lớp | 200 | evaluations decisions events submissions jobs |
| #112 | LECTURER | POST /deliveries/{delivery_id}/submissions/{submission_id}/hold | Giữ hoặc gỡ giữ | 200 | evaluations decisions events submissions jobs |
| #112 | LECTURER | POST /deliveries/{delivery_id}/submissions/{submission_id}/review | Duyệt và công bố | 200 | evaluations decisions events submissions jobs |
| #113 | STUDENT | GET /deliveries/{delivery_id}/result/me | Xem kết quả của mình | 200 | submissions evaluations decisions |

## Review 03
Gradebook, review và pairs đối chiếu cả scans và frozen. result/me đọc current_publications. Quyết định mới được thêm vào decisions theo revision. Xem 09-Publication.md.

## Review 04 · Theo dõi tác vụ

[Quy tắc và ánh xạ lỗi](10-Job-Monitoring.md) áp dụng cho [truy vấn tham khảo](05-jobs.review.sql). Lọc theo chủ lớp qua classes → deliveries → batches. Lấy job từng bài qua frozen.submission_id và job Similarity theo batch_id cùng language. Chỉ dùng generation mới nhất của job_key. Không thêm bảng. jobs.lease_owner và lease_until cùng có giá trị khi RUNNING và cùng NULL ở trạng thái khác. Chỉ ghi mã nội bộ trong danh mục đã thống nhất. Không trả trực tiếp hàng SQL cho trình duyệt.

## Review 05 · Auto Publish

Áp dụng [quy tắc Review 05](09-Publication.md) cho Gradebook và result/me. Dùng auto_eligible, waiting_deadline và publication_candidates trong cùng truy vấn có kiểm tra quyền. Chỉ current_publications cho phép hiển thị điểm đã công bố. Khi chờ hạn, result/me chỉ trả `{"status":"WAITING_DEADLINE"}`. Dùng Cache-Control no-store. FE có thể tải lại khi tới hạn, không tự công bố hoặc mở điểm bằng đồng hồ trình duyệt.
