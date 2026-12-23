# API Contract v1.4 — Bản thảo trao đổi
## Phạm vi và tương thích
[OpenAPI 3.0.3](OpenAPI-v1.4.json) định nghĩa 32 thao tác đề xuất dưới /api/v2. Đây là phần thay đổi, không phải danh sách endpoint đang chạy. Giữ nguyên đăng nhập, refresh và đường dẫn /api/v1 cũ cho luồng cũ. Không thay API liên nhóm. Dùng access token hợp lệ, kiểm tra vai trò, người sở hữu và phạm vi tại từng tài nguyên con.

## Theo dõi tác vụ · Review 04

[Job Monitoring](10-Job-Monitoring.md) quy định quyền, phân trang, trường trả về và cách xử lý lỗi. Dùng [Job-errors.json](Job-errors.json) trong backend. Gradebook chỉ nhận blocker_code công khai khi bị chặn. Job Monitoring tách reason_code đang đợi thử lại khỏi blocker_code.

## Danh mục dự kiến
| Đường dẫn tương đối | Vai trò | Mục đích | HTTP |
|---|---|---|---|
| GET /revisions | GV | Tra cứu phiên bản đề của tôi | 200 |
| POST /revisions | GV | Tạo phiên bản đề | 201 |
| POST /deliveries/{delivery_id}/submissions | SV | Nộp chính thức | 201 |
| DELETE /revisions/{revision_id}/tests/{test_id} | GV | Xóa test nháp | 200 |
| GET /revisions/{revision_id}/tests | GV | Xem test và tình trạng sinh | 200 |
| POST /revisions/{revision_id}/approve | GV | Chốt các ca đã kiểm chứng | 200 |
| POST /revisions/{revision_id}/test-drafts | GV | Sinh hoặc sinh thêm test | 202 |
| GET /classes | GV | Các lớp tôi dạy | 200 |
| GET /classes/{class_id}/deliveries | GV | Lịch giao của lớp | 200 |
| GET /classes/{class_id}/members | GV | Danh sách thành viên đang học | 200 |
| PATCH /classes/{class_id} | GV | Sửa tên lớp | 200 |
| POST /classes | GV | Tạo lớp | 201 |
| POST /classes/{class_id}/join-code | GV | Cấp mã lớp | 200 |
| POST /classes/{class_id}/members | GV | Thêm hoặc gỡ MSSV | 200 |
| POST /deliveries | GV | Giao một lớp, lặp cho từng lớp | 201 |
| GET /deliveries/me | SV | Liệt kê đề được giao | 200 |
| POST /classes/join | SV | Tham gia lớp | 200 |
| GET /deliveries/{delivery_id} | SV | Xem đề và test công khai | 200 |
| GET /deliveries/{delivery_id}/runs/{run_id} | SV | Xem lượt chạy của mình | 200 |
| POST /deliveries/{delivery_id}/runs | SV | Chạy thử | 202 |
| GET /deliveries/{delivery_id}/jobs | GV | Theo dõi job theo lần giao | 200 |
| GET /deliveries/{delivery_id}/batch | GV | Theo dõi đợt chấm của lần giao | 200 |
| GET /deliveries/{delivery_id}/grade-preview | GV | Xem trước chốt lớp | 200 |
| PATCH /deliveries/{delivery_id}/schedule | GV | Sửa hạn trước khi chốt | 200 |
| POST /deliveries/{delivery_id}/grade-now | GV | Chốt lớp và kích hoạt chấm | 202 |
| GET /deliveries/{delivery_id}/submissions/{submission_id}/pairs | GV | Xem cặp khớp cùng nhóm | 200 |
| GET /deliveries/{delivery_id}/submissions/{submission_id}/source | GV | Xem mã trong phạm vi lớp | 200 |
| GET /deliveries/{delivery_id}/submissions/{submission_id}/viva | GV | Xem câu hỏi riêng | 200 |
| GET /deliveries/{delivery_id}/gradebook | GV | Theo dõi kết quả theo lớp | 200 |
| POST /deliveries/{delivery_id}/submissions/{submission_id}/hold | GV | Giữ hoặc gỡ giữ | 200 |
| POST /deliveries/{delivery_id}/submissions/{submission_id}/review | GV | Duyệt và công bố | 200 |
| GET /deliveries/{delivery_id}/result/me | SV | Xem kết quả của mình | 200 |

## Quy ước
- UUID cho ID nội bộ mới. MSSV là chuỗi, giữ số 0 đầu. Mọi POST yêu cầu Idempotency-Key mới cho mỗi ý định. Phạm vi khóa gồm người dùng, phương thức, đường dẫn và khóa. Hash nội dung dùng để đối chiếu. Không ghi token hoặc mã nguồn khi log.
- Mốc ISO 8601 có múi giờ. revision là số phiên bản để kiểm soát ghi đồng thời. Mỗi lớp nhận một delivery_id. Khi giao nhiều lớp, client hiển thị thành công hoặc lỗi theo từng lớp và chỉ thử lại lớp lỗi bằng khóa ban đầu.
- Trong một phiên bản, language duy nhất trong tập cpp, python. Tổng max_score bằng 10. Không chấp nhận test người dùng tự nhập. Giao bài chỉ sau duyệt. Sinh viên gửi một file multipart, editor cũng chuyển thành đúng một file. Mọi bộ test trên trang sinh viên chỉ gồm ca PUBLIC.
- Chỉ trả output cho RUN_CODE. Với RUN_TEST trả passed và total của test công khai. Khi chưa có kết quả thì không trả số giả. GET viva chỉ dùng khi sẵn sàng. DTO StudentResult không có nhánh trả câu hỏi, đáp án, lý do nội bộ hoặc điểm trước công bố.
- Xác nhận vấn đáp trực tiếp là bắt buộc khi high. Gỡ giữ không thay thế xác nhận. ADJUST cần private_reason. Chỉ teacher_feedback được chia sẻ cùng ai_feedback. Sau công bố chỉ chủ lớp được ghi thêm ADJUST hoặc REVOKE với lý do riêng và revision mới.

## Ví dụ Grade Now
GET /api/v2/deliveries/{delivery_id}/grade-preview
```json
{"delivery_id":"00000000-0000-4000-8000-000000000001","class_name":"Lớp A","title":"Tính tổng","revision":9,"received":35,"eligible":40,"will_close":true}
```
POST /api/v2/deliveries/{delivery_id}/grade-now. Gửi Idempotency-Key dạng UUID sau khi xác nhận.
```json
{"revision":9,"confirm_close":true}
```
HTTP 202 báo đã nhận đợt. Chưa có điểm tại thời điểm này.
```json
{"delivery_id":"00000000-0000-4000-8000-000000000001","batch_id":"00000000-0000-4000-8000-000000000002","accepted_count":35,"closed_at":"2026-12-19T08:00:00Z"}
```

## Lỗi dùng chung
| HTTP | Mã ví dụ | Phản ứng |
|---|---|---|
| 400 / 422 | INVALID_REQUEST, LANGUAGE_MISMATCH, TEST_NOT_APPROVED | Sửa dữ liệu. Không tạo tác vụ. |
| 401 / 403 / 404 | UNAUTHENTICATED, FORBIDDEN, NOT_FOUND | Xác thực hoặc dừng. Không tiết lộ tài nguyên ngoài lớp. |
| 409 | STALE_PREVIEW, ALREADY_FROZEN, NO_SUBMISSIONS, DUPLICATE_SUBMISSION, HELD, INCOMPLETE_EVIDENCE | Tải lại trạng thái. Không chốt lại âm thầm. |
| 429 / 503 | LIMIT_REACHED, SERVICE_UNAVAILABLE | Báo chờ, kiểm tra trạng thái trước khi thử lại. |
| 500 | INTERNAL_ERROR | Đối soát request_id, không trả stack trace. |

Mẫu lỗi gồm code, request_id và batch_id tùy chọn khi ALREADY_FROZEN. Không nhận diện trạng thái nghiệp vụ bằng chuỗi thông báo.

## Giao diện với nhóm 1.1
Theo bộ mẫu đã bàn giao, POST /api/v1/similarity/scans dùng X-API-Key, nhận 202 cùng scan_id và status. Worker lưu scan_id. GET /api/v1/similarity/scans/{scan_id} theo hợp đồng cũ của adapter local. Trên staging v1.4 dùng Mock, chưa gọi liên nhóm. processing tiếp tục chờ. failed ghi lỗi. done chỉ hợp lệ nếu có đúng một kết quả cho mỗi bài cùng ID sinh viên và không tự khớp.

- Duy trì assignment_id, language, template_code và submissions theo mẫu. Lưu riêng ánh xạ delivery_id + language + scan_id ở nhóm 1.2. Không tự đổi nghĩa assignment_id.
- Mẫu done trả max_similarity, matched_with_submission_id, matched_lines, ai_explanation, risk_level và report_url theo bài. Chỉ lấy các cặp có căn cứ. GET pairs là giao diện nội bộ nhóm 1.2, dùng quy tắc [D3](08-Similarity.md).
- Nếu có dữ liệu từng cặp, adapter chuyển thành DTO Pair. Nếu chỉ có kết quả cực đại, dùng PARTIAL khi chưa đủ cặp. Không coi thiếu chi tiết cặp là thiếu bằng chứng chấm nếu dữ liệu theo bài vẫn hợp lệ. Không tự tạo kết quả khi scan chưa xong hoặc thiếu bằng chứng bắt buộc.
- Mẫu kiểm thử nằm trong [Mock-R09.json](Mock-R09.json). Dùng từng phần tử responses_by_submission để mô phỏng GET pairs. Không dùng cả tệp làm phản hồi API 1.1. Giữ hợp đồng Judge và Harness hiện hành.

## Bổ sung Review 2 · Điểm nối TV2 và TV6
Xem [ma trận 32 thao tác](06-API-DB.md). Sáu GET mới đề xuất cho giảng viên gồm /classes, /classes/{class_id}/members, /revisions, /classes/{class_id}/deliveries, /deliveries/{delivery_id}/batch và /deliveries/{delivery_id}/jobs. Danh sách ở bản này dùng quy mô lớp demo. Chốt phân trang trước khi tăng quy mô. Gradebook bổ sung định danh sinh viên, trạng thái giữ, mã chặn và tỷ lệ tối đa nếu có. Tạo phiên bản trả thêm assessment_id để tái sử dụng đề.

### Quyền và định dạng
- Auth staging giữ POST register, login, refresh, logout và GET me dưới /api/v1/auth. Giữ cookie refresh cùng origin và access token trong bộ nhớ. API v1 đang bọc success/data. Các phản hồi v2 trả trực tiếp DTO JSON theo OpenAPI, lỗi trả Error. Frontend chọn bộ giải mã theo phiên bản. Không gửi cookie hoặc bearer của người dùng tới Judge.
- Kiểm tra user_id từ phiên trước, sau đó đối chiếu chủ lớp, chủ đề hoặc recipients và quan hệ với ID con. Student không truyền student_id để xem kết quả. Sai vai trò trả 403, tài nguyên ngoài phạm vi trả 404. Danh sách chưa có dữ liệu trả 200 cùng mảng rỗng khi thực sự đã truy vấn.
- POST cùng actor, phương thức, đường dẫn thực và Idempotency-Key chỉ có một tác dụng. So sánh body_hash đã chuẩn hóa, với tệp dùng ngôn ngữ và hash nguồn. Cùng nội dung trả lại ID nghiệp vụ, khác nội dung trả 409 IDEMPOTENCY_CONFLICT. Không phát lại thông tin riêng nếu quyền bị thu hồi. Mã tham gia chỉ hiển thị một lần, nếu mất thì cấp lại bằng ý định mới.
- API kiểm tra vai trò thật khi thêm thành viên, số thứ tự dòng từ 1, tổng rubric, ngôn ngữ duy nhất, UTF-8 và vùng khóa. Thống nhất 1 file tối đa 256 KiB theo PoC để rà. Kiểm tra cả đường nộp từ IDE. Test nháp chỉ do Mock sinh trong staging, giảng viên xem, xóa, sinh thêm, chọn test_ids đã kiểm chứng. Không nhận expected_output do sinh viên gửi.
- RUN_CODE chỉ trả output sau khi xong. RUN_TEST chỉ trả passed và total. Chạy thử không phát sinh submission hoặc ASSESS. Nếu đã quá hạn lưu run, không trả lại mã cũ.

### Theo dõi sau Grade Now
Đọc GET /deliveries/{delivery_id}/batch theo vai trò Lecturer. Nếu chưa có đợt trả 404. Đang chạy báo GRADING. Có lỗi chặn báo BLOCKED. Khi đã chấm xong nhưng còn chờ giảng viên báo AWAITING_REVIEW. Chỉ COMPLETED khi mọi bài đã nhận được công bố. Đếm blocked theo số bài khác nhau. Tải lại trang dùng GET, không lặp POST.

```json
{"batch":{"delivery_id":"00000000-0000-4000-8000-000000000001","batch_id":"00000000-0000-4000-8000-000000000002","accepted_count":35,"closed_at":"2026-12-19T08:00:00Z"},"status":"AWAITING_REVIEW","published":32,"blocked":0}
```

### Hợp đồng nội bộ với bộ xử lý nền
| Việc | Tham chiếu | Điều kiện và kết quả |
|---|---|---|
| TEST_GEN | revision_id | Đề nháp, lưu ứng viên chưa duyệt. Không nhập đè phiên bản đã đóng. |
| RUN | run_id | Kiểm tra thời hạn và sandbox. Không dùng test ẩn. |
| JUDGE, STATIC | submission_id | Chỉ dùng đúng hash nguồn và cấu hình đã duyệt. Nếu thực hiện trước hạn phải kiểm tra lại khi chốt. |
| SIMILARITY | batch_id + language | Lấy đúng frozen theo nhóm, không quét chéo lớp. Dùng Mock ghi nhãn. Không lặp polling dài trong HTTP. |
| ASSESS | submission_id | Cần snapshot và đủ bằng chứng. Ghi đề xuất và chi tiết tiêu chí. Thiếu bằng chứng bắt buộc thì chặn công bố. |
| VIVA | submission_id | High tạo 2–3 câu kèm đáp án cho giảng viên, giữ đến khi xác minh trực tiếp. |

Một backend xử lý HTTP và scheduled. Không mở endpoint nhận job công khai. TV6 dùng job_key xác định từ stage và ID đích, generation cho lần xử lý mới. Mỗi lần nhận việc tăng fence và attempts. Khi lease hết hạn, chỉ thử lại thao tác an toàn còn ngân sách. Ghi mã lỗi và BLOCKED nếu vượt hạn mức hoặc không rõ kết quả gọi AI. Tách bước gọi dịch vụ ngoài khỏi giao dịch D1.

```sql
UPDATE jobs SET state='RUNNING', fence=fence+1, attempts=attempts+1, lease_until=unixepoch()+?1, lease_owner=?4, error_code=NULL
WHERE id=?2 AND generation=?3 AND state='QUEUED' AND available_at<=unixepoch()
  AND attempts<max_attempts
  AND NOT EXISTS (SELECT 1 FROM jobs newer WHERE newer.job_key=jobs.job_key AND newer.generation>jobs.generation)
RETURNING id, generation, fence, lease_owner, lease_until;
```

Điều kiện hoàn tất gồm ID, generation hiện hành, fence, lease_owner, RUNNING và lease_until > unixepoch(). Loại kết quả cũ nếu có generation mới hơn. Chỉ ghi đánh giá và bằng chứng khi chính lần nhận việc còn hiệu lực. Trả 0 dòng thì bỏ kết quả, không phát sinh công bố. Không tự chuyển sang Mock khi lỗi.

### Trạng thái điểm
Giữ thủ công và thiếu bằng chứng ưu tiên chặn. High cần Viva trực tiếp, không có hạn tự động. Medium chờ duyệt thủ công. Low tự công bố sau deadline theo điều kiện Review 05. Không tự chuyển điểm lỗi thành 0.

Ví dụ Student trước công bố chỉ nhận `{"status":"MEET_LECTURER"}`. Sau công bố có thể nhận `{"status":"PUBLISHED","final_score":7,"ai_feedback":"Đúng phép tính.","teacher_feedback":"Cần giải thích thêm cách đọc dữ liệu."}`. Không gửi điểm đề xuất, private_reason, câu hỏi, đáp án hoặc bằng chứng của bạn khác.



## Review 03 · Dùng lại POST review
KEEP giữ điểm đề xuất. ADJUST yêu cầu final_score và private_reason. REVOKE chỉ nhận decision, revision và private_reason. Khi thu hồi trả HTTP 200 với status REVOKED cho giảng viên. Client không được gửi AUTO. Xác thực chủ lớp, kiểm tra Idempotency-Key, trả 409 khi revision lỗi thời. Mỗi lần duyệt lại cần revision mới và kiểm tra lại điều kiện Viva.

Sau thu hồi, result/me chỉ trả status PENDING_REVIEW. Không trả điểm cũ, lý do riêng hoặc câu hỏi. Đặt Cache-Control no-store và xóa điểm cũ trên giao diện khi tải lại. Xem 09-Publication.md.

## Review 05 · Auto Publish

Áp dụng [quy tắc Review 05](09-Publication.md) cho Gradebook và result/me. Dùng auto_eligible, waiting_deadline và publication_candidates trong cùng truy vấn có kiểm tra quyền. Chỉ current_publications cho phép hiển thị điểm đã công bố. Khi chờ hạn, result/me chỉ trả `{"status":"WAITING_DEADLINE"}`. Dùng Cache-Control no-store. FE có thể tải lại khi tới hạn, không tự công bố hoặc mở điểm bằng đồng hồ trình duyệt.
