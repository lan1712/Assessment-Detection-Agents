# Báo cáo Kết quả PoC: W23-TV6-02 — Processing Pipeline PoC (Schema-Aligned)

## 1. Kiến trúc & Mức độ Tương thích Schema

Bản PoC mô phỏng luồng xử lý bất đồng bộ trên **3 queues (BullMQ + Redis)** và **4 stages** (`JUDGE`, `STATIC`, `SIMILARITY`, `ASSESS`), được thiết kế bám sát trực tiếp các ràng buộc trong `schema.prisma` và `schema_bootstrap_REVIEW.sql` (bản `REVIEW ONLY`):

* **Phân bổ 3 Queues:**
  * `w23-q1-judge`: Xử lý stage `JUDGE` (sử dụng contract fixture OpenAPI 1.1 RC1 từ `W23-TV1-02`), ghi kết quả vào bảng `sandbox_results`.
  * `w23-q2-static`: Xử lý stage `STATIC`, ghi kết quả vào bảng `code_metrics`.
  * `w23-q3-similarity-assess`: Xử lý stage `SIMILARITY` (ghi vào `similarity_results`) và điều phối stage chốt hạ `ASSESS` (chỉ tạo bản ghi `evaluations` khi có AI assessor trả kết quả hợp lệ).
* **Tuân thủ Ràng buộc Database (`schema_bootstrap_REVIEW.sql`):**
  * **`ck_jobs_1` (Phân tách khóa ngoại theo stage):** Stage `SIMILARITY` gắn với `scan_batch_id` (`submission_id = null`), trong khi `JUDGE`, `STATIC`, `ASSESS` gắn với `submission_id` (`scan_batch_id = null`).
  * **`uq_jobs_1` & `BigInt` `fencing_token`:** Mỗi stage là một row độc lập trong bảng `jobs` với `job_key` duy nhất (`<STAGE>:<ID>:gen1`), chống trùng lặp (`DUPLICATE_IGNORED`) và kiểm tra `fencing_token` kiểu `BigInt`.
  * **`ck_jobs_5` & `ck_jobs_6` (Điều kiện mở cổng `ASSESS`):** Chỉ khởi tạo job `ASSESS` khi đủ cả 3 evidence hợp lệ (`sandbox_results`, `code_metrics`, `similarity_results`), đúng submission, source và scan member, tự động sinh `input_snapshot_sha256` (bao toàn bộ nội dung evidence, được kiểm lại trước khi gọi assessor) và khởi tạo đầy đủ `budget_limit_json`, `budget_usage_json`, `budget_reserved_json`, `repair_rounds_used = 0`.
  * **Xử lý thiếu evidence & lỗi (`assessment_blocker_json`):** Khi thiếu evidence hoặc gặp lỗi (`JUDGE_UNAVAILABLE`), hệ thống cập nhật lý do vào `submissions.assessment_blocker_json`; riêng stage `FAILED` thì khóa vĩnh viễn việc tạo job `ASSESS`.
  * **Kiểm tra Judge response:** đối chiếu 9 field identity với request, kiểm `test_results` đủ đúng `test_case_id` và khớp số liệu tổng hợp, kiểm `ck_sandbox_results_*`. Response không đạt bị từ chối, không lưu evidence.

---

## 2. Bằng chứng Thực thi & Kiểm thử

* **Thư mục làm việc:** `local-evidence/redis-bullmq-test/` (`pipeline-poc.mjs`, `test-pipeline.mjs`)
* **Môi trường của lần chạy dưới đây:** Linux (không phải Windows), Node.js `v24.23.0`, BullMQ `6.7.13`, `ioredis` `6.1.1`, Redis `7.0.15` local.
* **Lệnh thực thi:** `node --test test-pipeline.mjs`
* **Kết quả:** 47/47 PASS (46 test case và 1 test cha), 0 failed, `EXIT_CODE: 0`.

| Nhóm | Số case |
|---|---|
| 5 response fixture của contract | 5 |
| Sai/thiếu identity, response đúng đến sau response sai | 20 |
| `test_results` không đầy đủ hoặc không khớp | 8 |
| Vi phạm constraint `sandbox_results` | 3 |
| Thiếu evidence, trùng JUDGE, lỗi kỹ thuật | 4 |
| `ASSESS`: trùng lặp, gate, snapshot, assessor | 5 |
| Khóa tuần tự sau tác vụ lỗi | 1 |

Điểm AI trong test là giá trị giả từ mock assessor, không phải kết quả chấm.

## 3. Log chạy test (trích dòng kết quả)

Log đầy đủ gồm console log và hash fixture: `W23-TV6-02-test-run.log`.

```text
date: 2026-12-10T11:46:01+07:00
os: Linux 6.18.44-fc-v1478
node: v24.23.0
bullmq: 6.7.13
ioredis: 6.1.1
redis: 7.0.15
fixtures: services/judge/tests/contract/fixtures/v1.1 (mac dinh, khong dat JUDGE_FIXTURES_DIR)

SHA-256
320990f0a82df70063b26120d835c5360c85435cc4fdbabe03dfe89705c12469  local-evidence/redis-bullmq-test/pipeline-poc.mjs
7a07a67e787ae5fee3b1f7092a754cb3fc1828f36c4359d8a520f863fbe32c3a  local-evidence/redis-bullmq-test/test-pipeline.mjs

  ✔ [CONTRACT] judge_response_ac.json -> AC 1/1, ASSESS chạy (82.663048ms)
  ✔ [CONTRACT] judge_response_wa.json -> WA 0/1, ASSESS chạy (33.018906ms)
  ✔ [CONTRACT] judge_response_ce.json -> CE 0/1, ASSESS chạy (32.039755ms)
  ✔ [CONTRACT] judge_response_multi.json -> WA 3/5, ASSESS chạy (32.196372ms)
  ✔ [CONTRACT] judge_response_python_ac.json -> AC 1/1, ASSESS chạy (30.409126ms)
  ✔ [WRONG ID] Submission khác nhận judge_response_ac.json -> chặn ASSESS (30.050838ms)
  ✔ [IDENTITY] Response sai schema_version -> không lưu evidence, không ASSESS (29.408443ms)
  ✔ [IDENTITY] Response thiếu schema_version -> không lưu evidence, không ASSESS (30.822402ms)
  ✔ [IDENTITY] Response sai job_id -> không lưu evidence, không ASSESS (28.056458ms)
  ✔ [IDENTITY] Response thiếu job_id -> không lưu evidence, không ASSESS (29.176156ms)
  ✔ [IDENTITY] Response sai submission_id -> không lưu evidence, không ASSESS (28.78088ms)
  ✔ [IDENTITY] Response thiếu submission_id -> không lưu evidence, không ASSESS (28.823849ms)
  ✔ [IDENTITY] Response sai generation -> không lưu evidence, không ASSESS (30.243106ms)
  ✔ [IDENTITY] Response thiếu generation -> không lưu evidence, không ASSESS (28.780704ms)
  ✔ [IDENTITY] Response sai fencing_token -> không lưu evidence, không ASSESS (28.908297ms)
  ✔ [IDENTITY] Response thiếu fencing_token -> không lưu evidence, không ASSESS (31.339771ms)
  ✔ [IDENTITY] Response sai source_sha256 -> không lưu evidence, không ASSESS (36.815088ms)
  ✔ [IDENTITY] Response thiếu source_sha256 -> không lưu evidence, không ASSESS (31.169283ms)
  ✔ [IDENTITY] Response sai test_set_hash -> không lưu evidence, không ASSESS (29.026884ms)
  ✔ [IDENTITY] Response thiếu test_set_hash -> không lưu evidence, không ASSESS (28.335379ms)
  ✔ [IDENTITY] Response sai resource_profile -> không lưu evidence, không ASSESS (29.431727ms)
  ✔ [IDENTITY] Response thiếu resource_profile -> không lưu evidence, không ASSESS (30.79909ms)
  ✔ [IDENTITY] Response sai deployment_epoch -> không lưu evidence, không ASSESS (30.39651ms)
  ✔ [IDENTITY] Response thiếu deployment_epoch -> không lưu evidence, không ASSESS (28.54865ms)
  ✔ [IDENTITY] Response đúng đến sau response sai -> ASSESS chạy (55.387038ms)
  ✔ [MISSING EVIDENCE] Thiếu SIMILARITY -> không tạo ASSESS (28.27379ms)
  ✔ [DUPLICATE JUDGE] Cùng job_key gửi lại -> bỏ qua (55.043033ms)
  ✔ [FAILURE] technical_error.json -> FAILED, khóa ASSESS kể cả khi response đúng đến sau (56.55253ms)
  ✔ [FAILURE] technical_error của job_id khác -> không làm hỏng job hiện tại (55.928078ms)
  ✔ [DUPLICATE ASSESS] 2 lần chạy đồng thời + message lặp -> đúng 1 evaluation (87.78125ms)
  ✔ [ASSESS GATE] Message/evidence bị lệch -> không tạo evaluation (37.641836ms)
  ✔ [NO AI] Chưa có assessor -> không tạo evaluations; có rồi gửi lại thì tạo (57.575662ms)
  ✔ [AI RESULT] Assessor trả thiếu ai_score -> không tạo evaluations (30.627683ms)
  ✔ [CONSTRAINT] passed_weight khác passed_count -> không lưu sandbox_results (29.189087ms)
  ✔ [CONSTRAINT] total_tests > 30 -> không lưu sandbox_results (28.339484ms)
  ✔ [CONSTRAINT] CE nhưng vẫn có test pass -> không lưu sandbox_results (28.915168ms)
  ✔ [TEST RESULTS] không có field test_results -> không ASSESS (28.593873ms)
  ✔ [TEST RESULTS] test_results = null -> không ASSESS (29.53093ms)
  ✔ [TEST RESULTS] test_results rỗng -> không ASSESS (28.545519ms)
  ✔ [TEST RESULTS] thiếu 1 trong 5 test -> không ASSESS (28.503952ms)
  ✔ [TEST RESULTS] lặp test_case_id -> không ASSESS (27.7705ms)
  ✔ [TEST RESULTS] test_case_id lạ -> không ASSESS (29.370303ms)
  ✔ [TEST RESULTS] số AC khác passed_tests -> không ASSESS (29.198528ms)
  ✔ [TEST RESULTS] overall AC nhưng có test WA -> không ASSESS (30.421069ms)
  ✔ [SNAPSHOT] Assessor nhận đúng nội dung đã hash; lệch thì không gọi assessor (32.670926ms)
  ✔ [LOCK] Một tác vụ lỗi không làm kẹt tác vụ xếp sau (0.634358ms)
✔ W23-TV6-02: Schema-Aligned Processing Pipeline PoC (1621.787914ms)
ℹ tests 47
ℹ suites 0
ℹ pass 47
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1820.424601
EXIT_CODE: 0
```

## 4. Ghi nhận Blocker & Phụ thuộc Tích hợp
Blocker hiện tại: Không có blocker cho phạm vi mock. Các giới hạn còn lại:

* Chưa có AI assessor thật; job `ASSESS` dừng ở `PENDING_DISPATCH` và PoC chưa tự gửi lại.
* Khóa in-memory chỉ có tác dụng trong một process.
* `uq_jobs_1` chỉ cho một job `SIMILARITY` mỗi batch, còn PoC đang tạo theo từng submission.
* `technical_error.json` không mang identity đầy đủ, chỉ kiểm được `job_id` từ queue message.
* Chưa chạy trên MySQL 8.4; trạng thái đang mock trên Redis.

Ghi chú tích hợp giai đoạn sau: Đã đồng bộ cấu trúc dữ liệu mô phỏng với bản schema.prisma (REVIEW ONLY). Sau khi G0 được thông qua và Prisma Client được generate chính thức trong @codentity/backend, lớp lưu trữ trạng thái tạm trên Redis sẽ được chuyển sang transaction MySQL thật trên các model Jobs, SandboxResults, CodeMetrics, SimilarityResults, và Evaluations.

## 5. Checklist Nghiệm thu (Definition of Done)
[x] Mock flow 4 stages (JUDGE, STATIC, SIMILARITY, ASSESS) trên 3 queues BullMQ.

[x] Đảm bảo ASSESS chỉ được tạo khi đủ 3/3 evidence hợp lệ và thỏa mãn ck_jobs_1, ck_jobs_5.

[x] Kiểm thử đầy đủ các trường hợp thiếu evidence, trùng lặp (uq_jobs_1) và lỗi kỹ thuật (JUDGE_UNAVAILABLE).

[x] Ghi nhận đầy đủ lệnh chạy, log chuyển đổi trạng thái và EXIT_CODE: 0.

[ ] Chờ Reviewer xác nhận trực tiếp trước khi đóng ticket W23-TV6-02.
## 6. Job mẫu của buildJobRecord()
{
  "id": "11111111-1111-4111-8111-111111111111",
  "job_key": "JUDGE:22222222-2222-4222-8222-222222222222:gen1",
  "stage": "JUDGE",
  "submission_id": "22222222-2222-4222-8222-222222222222",
  "scan_batch_id": null,
  "state": "QUEUED",
  "generation": 1,
  "attempts_used": 0,
  "retry_budget": 3,
  "fencing_token": "1",
  "last_error_code": null,
  "last_error_message": null,
  "attempt_log": [],
  "created_at": "2026-12-10T07:15:00.000Z",
  "updated_at": "2026-12-10T07:15:00.000Z",
  "input_snapshot_json": null,
  "input_snapshot_sha256": null,
  "budget_limit_json": null,
  "budget_usage_json": null,
  "budget_reserved_json": null,
  "repair_rounds_used": null,
  "execution_epoch": "44444444-4444-4444-8444-444444444444",
  "recovery_json": {}
}
