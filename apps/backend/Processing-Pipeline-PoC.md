# Báo cáo Kết quả PoC: W23-TV6-02 — Processing Pipeline PoC

* **Task ID:** `W23-TV6-02`
* **Độ ưu tiên:** `P0`
* **Ngày thực hiện:** `09/12/2026`
* **Thư mục làm việc:** `local-evidence/redis-bullmq-test/`
* **Trạng thái:** Đã hoàn tất chạy thử & kiểm thử (`EXIT_CODE: 0`), chờ Reviewer nghiệm thu.

---

## 1. Tổng quan Kiến trúc & Cơ chế Xử lý

Hệ thống mô phỏng (mock) luồng xử lý đánh giá bài nộp qua **3 hàng đợi (BullMQ Queues)** và **4 giai đoạn (Stages)** trên nền tảng Redis local, không phụ thuộc vào service thật:

### Phân bổ 3 Queues & 4 Stages
1. **Queue 1 (`w23-q1-judge`):** Xử lý giai đoạn `JUDGE` (sử dụng contract fixture OpenAPI 1.1 RC1 từ gói bàn giao `W23-TV1-02`).
2. **Queue 2 (`w23-q2-static`):** Xử lý giai đoạn `STATIC` (giả lập phân tích tĩnh AST & cảnh báo lint).
3. **Queue 3 (`w23-q3-similarity-assess`):** Đảm nhận giai đoạn `SIMILARITY` (giả lập kiểm tra độ tương đồng) **và** đóng vai trò điều phối giai đoạn tổng hợp cuối cùng `ASSESS`.

### Cơ chế Kiểm soát Trạng thái (State Machine & Gatekeeper)
* **Chống tranh chấp đồng thời (Concurrency / Race Condition):** Sử dụng khóa tuần tự (Mutex Lock) theo từng `job_id` khi cập nhật trạng thái vào Redis (`w23:poc:state:<job_id>`), đảm bảo không bị mất dữ liệu hoặc ghi đè sai khi 3 worker hoàn thành cùng một tích tắc.
* **Chống dữ liệu cũ & trùng lặp (Stale & Duplicate):**
  * Kiểm tra cặp `generation` và `fencing_token` để từ chối các message lỗi thời (`REJECT_STALE`).
  * Nếu một stage đã hoàn thành mà nhận lại message trùng lặp, hệ thống bỏ qua (`DUPLICATE_IGNORED`) và không cộng dồn sai số lượng evidence.
* **Chốt chặn kích hoạt `ASSESS` (Gatekeeper):**
  * Giai đoạn `ASSESS` **chỉ được mở khóa (`GATE_OPEN`)** khi Job hội tụ đủ **3/3 evidence hợp lệ** (`JUDGE`, `STATIC`, `SIMILARITY`).
  * Nếu bất kỳ stage nào trả về lỗi kỹ thuật (ví dụ: `JUDGE_UNAVAILABLE` theo schema `technical_error.json` của TV1), toàn bộ Job lập tức chuyển sang trạng thái `FAILED_BLOCKED` và khóa vĩnh viễn việc gọi `ASSESS`.

---

## 2. Môi trường & Bằng chứng Thực thi (Execution Evidence)

* **Runtime & Dependencies:** Node.js `v24.23.0`, BullMQ `6.7.13`, ioredis `6.1.1`, Redis Server (local `127.0.0.1:6379`).
* **Các file mã nguồn PoC:**
  * `pipeline-poc.mjs`: Định nghĩa 3 queues, workers, logic khóa tuần tự và bộ điều phối chuyển trạng thái.
  * `test-pipeline.mjs`: Bộ kiểm thử tự động tích hợp (`node:test`) bao phủ 4 kịch bản cốt lõi theo Acceptance Criteria.

### Lệnh chạy kiểm thử
```powershell
node --test test-pipeline.mjs; Write-Host "EXIT_CODE: $LASTEXITCODE"
```

### Kết quả tổng hợp
* **Tổng số bài test:** `5` (1 suite chính + 4 subtests kịch bản)
* **Pass:** `5` | **Fail:** `0`
* **Exit Code:** `0`

---

## 3. Chi tiết Log Chuyển đổi Trạng thái & Các Kịch bản Test

Dưới đây là log thực tế thu được từ quá trình chạy kiểm thử tự động:

```text
--- TEST 1: HAPPY CASE (TV1/TV5 FIXTURE) ---
[Job 11111111] INIT -> Status: PENDING | Queuing stages: JUDGE, STATIC, SIMILARITY
[Job 11111111] [EVIDENCE_OK] Nhan duoc evidence hop le tu JUDGE
[Job 11111111] [GATE_HOLD] Hien co 1/3 evidence -> Chua kich hoat ASSESS
[Job 11111111] [EVIDENCE_OK] Nhan duoc evidence hop le tu STATIC
[Job 11111111] [GATE_HOLD] Hien co 2/3 evidence -> Chua kich hoat ASSESS
[Job 11111111] [EVIDENCE_OK] Nhan duoc evidence hop le tu SIMILARITY
[Job 11111111] [GATE_OPEN] Du 3/3 evidence hop le -> Day vao stage ASSESS
[Job 11111111] [ASSESS_DONE] Hoan tat danh gia cuoi cung -> Status: ASSESSED_COMPLETED

--- TEST 2: MISSING EVIDENCE (2/3) ---
  ✔ 1. [HAPPY CASE] Đủ 3 evidence (JUDGE/STATIC/SIMILARITY) -> Kích hoạt ASSESS (665.1378ms)
[Job 22222222] INIT -> Status: PENDING | Queuing stages: JUDGE, STATIC
[Job 22222222] [EVIDENCE_OK] Nhan duoc evidence hop le tu JUDGE
[Job 22222222] [GATE_HOLD] Hien co 1/3 evidence -> Chua kich hoat ASSESS
[Job 22222222] [EVIDENCE_OK] Nhan duoc evidence hop le tu STATIC
[Job 22222222] [GATE_HOLD] Hien co 2/3 evidence -> Chua kich hoat ASSESS

--- TEST 3: DUPLICATE STAGE SUBMISSION ---
  ✔ 2. [MISSING EVIDENCE] Chỉ có 2/3 evidence (thiếu SIMILARITY) -> Chặn ASSESS (515.1336ms)
[Job 33333333] INIT -> Status: PENDING | Queuing stages: JUDGE, STATIC
[Job 33333333] [EVIDENCE_OK] Nhan duoc evidence hop le tu JUDGE
[Job 33333333] [GATE_HOLD] Hien co 1/3 evidence -> Chua kich hoat ASSESS
[Job 33333333] [EVIDENCE_OK] Nhan duoc evidence hop le tu STATIC
[Job 33333333] [GATE_HOLD] Hien co 2/3 evidence -> Chua kich hoat ASSESS
[Job 33333333] [DUPLICATE_IGNORED] Stage JUDGE bi gui trung lap (count=1)
[Job 33333333] [DUPLICATE_IGNORED] Stage JUDGE bi gui trung lap (count=2)

--- TEST 4: STAGE FAILURE (JUDGE_UNAVAILABLE) ---
  ✔ 3. [DUPLICATE] Gửi trùng lặp stage JUDGE nhiều lần -> Bỏ qua bản trùng, không lỗi đếm (740.7518ms)
[Job 44444444] INIT -> Status: PENDING | Queuing stages: JUDGE, STATIC, SIMILARITY
[Job 44444444] [FAILURE] Stage JUDGE that bai (JUDGE_UNAVAILABLE) -> Khoa ASSESS!
[Job 44444444] [EVIDENCE_OK] Nhan duoc evidence hop le tu STATIC
[Job 44444444] [BLOCKED_HOLD] Job da bi khoa do loi truoc do -> Giu nguyen FAILED_BLOCKED
[Job 44444444] [EVIDENCE_OK] Nhan duoc evidence hop le tu SIMILARITY
[Job 44444444] [BLOCKED_HOLD] Job da bi khoa do loi truoc do -> Giu nguyen FAILED_BLOCKED
  ✔ 4. [FAILURE] Stage JUDGE trả về technical_error -> Khóa ASSESS ngay cả khi 2 stage kia xong (612.0017ms)
✔ W23-TV6-02: Processing Pipeline PoC - Stage Transitions & Edge Cases (2555.8796ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3036.0289
EXIT_CODE: 0
```

---

## 4. Ghi nhận Blocker & Phụ thuộc Tích hợp

* **Blocker hiện tại:** Không có blocker cản trở việc hoàn thành bản PoC này (tuân thủ nguyên tắc chạy mock độc lập, không chờ service thật).
* **Ghi chú tích hợp giai đoạn sau:**
  * Trạng thái Job hiện được lưu tạm trên Redis (`w23:poc:state:<job_id>`) do Prisma Schema (từ TV2) và bộ số liệu benchmark của TV5 đang ở trạng thái `PENDING`.
  * Khi Database Schema được freeze và merge, lớp lưu trữ state của PoC sẽ được thay thế bằng transaction trên Prisma (`Job` & `Evidence` models) và bổ sung kiểm tra ràng buộc `UNIQUE` ở tầng Database để thay cho khóa in-memory hiện tại.

---

## 5. Checklist Nghiệm thu (Definition of Done)

- [x] Thiết kế và chạy thành công luồng mock 4 stages (`JUDGE`, `STATIC`, `SIMILARITY`, `ASSESS`) trên 3 queues.
- [x] Đảm bảo `ASSESS` chỉ chạy khi đủ 3/3 evidence hợp lệ.
- [x] Kiểm thử đầy đủ các trường hợp thiếu evidence, gửi trùng lặp (duplicate) và lỗi kỹ thuật (failure).
- [x] Lưu đầy đủ lệnh chạy, log chuyển đổi trạng thái và exit code `0`.
- [ ] **Chờ Reviewer xác nhận trực tiếp trước khi đóng ticket `W23-TV6-02`.**