# Báo cáo Kết quả PoC: W23-TV6-02 — Processing Pipeline PoC (Schema-Aligned)

## 1. Kiến trúc & Mức độ Tương thích Schema

Bản PoC mô phỏng luồng xử lý bất đồng bộ trên **3 queues (BullMQ + Redis)** và **4 stages** (`JUDGE`, `STATIC`, `SIMILARITY`, `ASSESS`), được thiết kế bám sát trực tiếp các ràng buộc trong `schema.prisma` và `schema_bootstrap_REVIEW.sql` (bản `REVIEW ONLY`):

* **Phân bổ 3 Queues:**
  * `w23-q1-judge`: Xử lý stage `JUDGE` (sử dụng contract fixture OpenAPI 1.1 RC1 từ `W23-TV1-02`), ghi kết quả vào bảng `sandbox_results`.
  * `w23-q2-static`: Xử lý stage `STATIC`, ghi kết quả vào bảng `code_metrics`.
  * `w23-q3-similarity-assess`: Xử lý stage `SIMILARITY` (ghi vào `similarity_results`) và điều phối stage chốt hạ `ASSESS` (tạo bản ghi `evaluations`).
* **Tuân thủ Ràng buộc Database (`schema_bootstrap_REVIEW.sql`):**
  * **`ck_jobs_1` (Phân tách khóa ngoại theo stage):** Stage `SIMILARITY` gắn với `scan_batch_id` (`submission_id = null`), trong khi `JUDGE`, `STATIC`, `ASSESS` gắn với `submission_id` (`scan_batch_id = null`).
  * **`uq_jobs_1` & `BigInt` `fencing_token`:** Mỗi stage là một row độc lập trong bảng `jobs` với `job_key` duy nhất (`<STAGE>:<ID>:gen1`), chống trùng lặp (`DUPLICATE_IGNORED`) và kiểm tra `fencing_token` kiểu `BigInt`.
  * **`ck_jobs_5` & `ck_jobs_6` (Điều kiện mở cổng `ASSESS`):** Chỉ khởi tạo job `ASSESS` khi đủ cả 3 evidence hợp lệ (`sandbox_results`, `code_metrics`, `similarity_results`), tự động sinh `input_snapshot_sha256` và khởi tạo đầy đủ `budget_limit_json`, `budget_usage_json`, `budget_reserved_json`, `repair_rounds_used = 0`.
  * **Xử lý thiếu evidence & lỗi (`assessment_blocker_json`):** Khi thiếu evidence hoặc gặp lỗi (`JUDGE_UNAVAILABLE`), hệ thống cập nhật trực tiếp lý do vào `submissions.assessment_blocker_json` và khóa vĩnh viễn việc tạo job `ASSESS`.

---

## 2. Bằng chứng Thực thi & Kiểm thử

* **Thư mục làm việc:** `local-evidence/redis-bullmq-test/` (`pipeline-poc.mjs`, `test-pipeline.mjs`)
* **Môi trường:** Node.js `v24.23.0`, BullMQ `6.7.13`, `ioredis` `6.1.1`, Redis local.
* **Lệnh thực thi:**
  ```powershell
  node --test test-pipeline.mjs; Write-Host "EXIT_CODE: $LASTEXITCODE"
  Kết quả: 5/5 tests PASS, 0 failed, EXIT_CODE: 0.
## 3. Chi tiết Console Log (Stage Transitions & Edge Cases)
Plaintext
--- TEST 1: HAPPY CASE (SCHEMA-ALIGNED) ---
[Sub 11111111] INIT_JOBS -> Created 3 rows in 'jobs' table (JUDGE, STATIC, SIMILARITY) with state=QUEUED
[Sub 11111111] [JOB_SUCCEEDED] Stage JUDGE -> state=SUCCEEDED | Evidence saved to DB table
[Sub 11111111] [GATE_HOLD] Thieu evidence (STATIC, SIMILARITY) -> Chua tao job ASSESS
[Sub 11111111] [JOB_SUCCEEDED] Stage STATIC -> state=SUCCEEDED | Evidence saved to DB table
[Sub 11111111] [GATE_HOLD] Thieu evidence (SIMILARITY) -> Chua tao job ASSESS
[Sub 11111111] [JOB_SUCCEEDED] Stage SIMILARITY -> state=SUCCEEDED | Evidence saved to DB table
[Sub 11111111] [GATE_OPEN] Du 3/3 evidence (sandbox_results, code_metrics, similarity_results) -> Created ASSESS job (sha256=7ef011fec606...)
[Sub 11111111] [ASSESS_SUCCEEDED] Created 'evaluations' record (id=bd9c32ab, status=PENDING_REVIEW)

--- TEST 2: MISSING EVIDENCE (2/3) ---
▶ W23-TV6-02: Schema-Aligned Processing Pipeline PoC
  ✔ 1. [HAPPY CASE] Đủ 3 evidence -> Tạo ASSESS job (ck_jobs_5) & bản ghi evaluations (OFFICIAL) (660.5624ms)
[Sub 22222222] INIT_JOBS -> Created 2 rows in 'jobs' table (JUDGE, STATIC) with state=QUEUED
[Sub 22222222] [JOB_SUCCEEDED] Stage JUDGE -> state=SUCCEEDED | Evidence saved to DB table
[Sub 22222222] [GATE_HOLD] Thieu evidence (STATIC, SIMILARITY) -> Chua tao job ASSESS
[Sub 22222222] [JOB_SUCCEEDED] Stage STATIC -> state=SUCCEEDED | Evidence saved to DB table
[Sub 22222222] [GATE_HOLD] Thieu evidence (SIMILARITY) -> Chua tao job ASSESS

--- TEST 3: DUPLICATE JOB_KEY ---
  ✔ 2. [MISSING EVIDENCE] Thiếu SIMILARITY -> Giữ assessment_blocker_json & không tạo job ASSESS (511.3285ms)
[Sub 33333333] INIT_JOBS -> Created 2 rows in 'jobs' table (JUDGE, STATIC) with state=QUEUED
[Sub 33333333] [JOB_SUCCEEDED] Stage JUDGE -> state=SUCCEEDED | Evidence saved to DB table
[Sub 33333333] [GATE_HOLD] Thieu evidence (STATIC, SIMILARITY) -> Chua tao job ASSESS
[Sub 33333333] [JOB_SUCCEEDED] Stage STATIC -> state=SUCCEEDED | Evidence saved to DB table
[Sub 33333333] [GATE_HOLD] Thieu evidence (SIMILARITY) -> Chua tao job ASSESS
[Sub 33333333] [DUPLICATE_IGNORED] job_key=JUDGE:33333333-0003-4111-8111-111111111111:gen1 da o trang thai SUCCEEDED (dup_count=1)
[Sub 33333333] [DUPLICATE_IGNORED] job_key=JUDGE:33333333-0003-4111-8111-111111111111:gen1 da o trang thai SUCCEEDED (dup_count=2)

--- TEST 4: STAGE FAILURE (JUDGE_UNAVAILABLE) ---
  ✔ 3. [DUPLICATE] Trùng lặp job_key (uq_jobs_1) -> Bỏ qua an toàn (720.1711ms)
[Sub 44444444] INIT_JOBS -> Created 3 rows in 'jobs' table (JUDGE, STATIC, SIMILARITY) with state=QUEUED
[Sub 44444444] [JOB_FAILED] Stage JUDGE -> state=FAILED (JUDGE_UNAVAILABLE). Updated submissions.assessment_blocker_json!
[Sub 44444444] [JOB_SUCCEEDED] Stage STATIC -> state=SUCCEEDED | Evidence saved to DB table
[Sub 44444444] [GATE_BLOCKED] Ton tai stage FAILED -> Khong tao job ASSESS
[Sub 44444444] [JOB_SUCCEEDED] Stage SIMILARITY -> state=SUCCEEDED | Evidence saved to DB table
[Sub 44444444] [GATE_BLOCKED] Ton tai stage FAILED -> Khong tao job ASSESS
  ✔ 4. [FAILURE] Stage JUDGE FAILED -> Ghi assessment_blocker_json & khóa vĩnh viễn ASSESS (611.5538ms)
✔ W23-TV6-02: Schema-Aligned Processing Pipeline PoC (2527.4541ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3957.4191
EXIT_CODE: 0
## 4. Ghi nhận Blocker & Phụ thuộc Tích hợp
Blocker hiện tại: Không có blocker cản trở việc hoàn thành bản PoC này.

Ghi chú tích hợp giai đoạn sau: Đã đồng bộ cấu trúc dữ liệu mô phỏng với bản schema.prisma (REVIEW ONLY). Sau khi G0 được thông qua và Prisma Client được generate chính thức trong @codentity/backend, lớp lưu trữ trạng thái tạm trên Redis sẽ được chuyển sang transaction MySQL thật trên các model Jobs, SandboxResults, CodeMetrics, SimilarityResults, và Evaluations.

## 5. Checklist Nghiệm thu (Definition of Done)
[x] Mock flow 4 stages (JUDGE, STATIC, SIMILARITY, ASSESS) trên 3 queues BullMQ.

[x] Đảm bảo ASSESS chỉ được tạo khi đủ 3/3 evidence hợp lệ và thỏa mãn ck_jobs_1, ck_jobs_5.

[x] Kiểm thử đầy đủ các trường hợp thiếu evidence, trùng lặp (uq_jobs_1) và lỗi kỹ thuật (JUDGE_UNAVAILABLE).

[x] Ghi nhận đầy đủ lệnh chạy, log chuyển đổi trạng thái và EXIT_CODE: 0.

[ ] Chờ Reviewer xác nhận trực tiếp trước khi đóng ticket W23-TV6-02.