# Báo cáo kiểm chứng Synthetic — R02 / AC02 & Review 05 (`1.4.0-review.5` · PR #119 / PR #123)

* **Ngày thực hiện:** 2026-12-22
* **Người thực hiện:** Tài (`TV6`)
* **Phối hợp / Rà soát chéo:** Nghĩa (`@nghia1408` · `TV2`), `TV1`, `TV3`, `TV5`
* **Phụ thuộc tích hợp:** `#102`, `#116`, PR `#119`, PR `#123`
* **Môi trường kiểm thử:** Synthetic local (`Miniflare` D1 in-memory + `Node.js v24.11.0`, `schema.sql` bản `1.4.0-review.4` / quy tắc `1.4.0-review.5`)
* **Giới hạn phạm vi:** Chỉ sử dụng **dữ liệu synthetic cục bộ** (API/adapter trên Miniflare D1 in-memory); **chưa chạy migration lên Cloudflare D1 staging thật**, **chưa chạy E2E trình duyệt trên staging**, **chưa gọi dịch vụ ngoài thật** và **không thay đổi code production / `main`**.

---

## 1. Tóm tắt phạm vi & quyết định thiết kế đã kiểm chứng

1. **Tách phiên bản đề, lần giao và ngôn ngữ (`R02`):**
   * Dùng chung đề bài, test và rubric 10 điểm qua `revisions`, `tests`, `criteria`.
   * Tách riêng cấu hình chạy và mã mẫu theo `languages(revision_id, language, runtime, template, editable_lines)` → tương thích ngược với đề cũ chỉ cho phép 1 ngôn ngữ (`cpp`).
2. **Ràng buộc chống nộp trùng xuyên ngôn ngữ (`AC02`):**
   * Ràng buộc `UNIQUE(delivery_id, student_id)` trên bảng `submissions` kết hợp `FOREIGN KEY(revision_id, language) REFERENCES languages`.
   * Ghi nguyên tử `submissions` và `jobs` (stage `JUDGE`) trong **cùng 1 D1 `batch`** → không bao giờ sinh job chấm mồ côi hoặc trùng lặp.
3. **Chuẩn hóa Receipt v2 cho màn hình Student (theo góp ý TV5):**
   * Thống nhất response `POST` và `GET /my-submission` trả **`submission_id`, `language`, `runtime`, `accepted_at`** (lấy đúng cột `submissions.accepted_at` trong `schema.sql`), **bỏ `source_sha256`** khỏi response trả về UI.
   * Khi đã có biên nhận, API trả `can_submit_again: false` để UI khóa form nộp sau F5.
4. **Quy tắc Auto Publish & nhãn Gradebook Lecturer (`Review 05 · 1.4.0-review.5` · theo góp ý TV3 & TV5):**
   * Chia nhóm similarity theo **`(delivery_id, language)`**, tuyệt đối **không ghép chéo** bài C++ và Python.
   * Lưu ý: có `>= 2` bài cùng ngôn ngữ chỉ đủ điều kiện chạy Similarity; giá trị `risk = 'low'` hay `'high'` trong test là **dữ liệu mẫu (synthetic fixture)**.
   * Bài Python duy nhất (lớp 30 C++ + 1 Python) có `reason = 'NO_PEER'`, `risk = null`, `status = 'PENDING_REVIEW'`, `published_at = null`, **không trả `max_similarity`** (tránh hiện nhầm `0%` / `0.00%`).
   * UI Lecturer hiển thị nhãn theo **`reason`** (`"Không có bài cùng ngôn ngữ để so sánh"`) và **`status`** (`"Chờ giảng viên duyệt"`), không hiện `%`, không tính vào `Low`, và **không suy `NO_PEER` chỉ từ `risk === null`**.
   * Cặp 2 bài cùng ngôn ngữ có `risk = 'high'` dù **đã qua `deadline_at`** vẫn chưa được tự công bố điểm (`eligible_for_auto = false`, `published_at = null`, `reason = 'MANUAL_REVIEW_HIGH_RISK'`).

---

## 2. Kết quả kiểm thử Synthetic Local

### 2.1. `Push-Location docs/v1.4/review05
node ../../../apps/backend/review/verify-step2-api.cjs` — API Validation, Concurrency & Receipt v2 (8/8 nhóm PASS)

| Nhóm kiểm thử | Kịch bản chính | Kết quả |
| --- | --- | --- |
| `[1] Auth` | Chặn `401` khi thiếu token; chặn `403` khi sai role (`LECTURER`) | **PASS** |
| `[2] Scope` | Chặn `403` sinh viên ngoài lớp dù biết `delivery_id` | **PASS** |
| `[3] Window` | Chặn `409 DELIVERY_CLOSED` khi chưa mở hoặc đã quá hạn | **PASS** |
| `[4] File validation` | Chặn `400 INVALID_FILE_TYPE` cho file 0 byte, `>256 KiB`, binary (null byte), gửi nhiều file, lệch đuôi (`main.py.cpp` với `language=python`) | **PASS** |
| `[5] Config` | Chặn `400 LANGUAGE_NOT_ALLOWED` khi nộp `python` vào đề cũ chỉ cho phép `cpp` | **PASS** |
| `[6] Tamper` | Bỏ qua `revision_id` giả do client gửi kèm, ép dùng `deliveries.revision_id` | **PASS** |
| `[7] Race 10x` | Gửi đồng thời `.cpp` và `.py` lặp 10 lần trên 10 delivery độc lập → luôn đúng **`1× 201`, `1× 409`, `0` job mồ côi** | **PASS** |
| `[8] Reload Receipt v2` | `GET /my-submission` sau F5 khớp chính xác `submission_id`, `language`, `runtime`, `accepted_at` (không trả `source_sha256`, `can_submit_again: false`) cho cả **bài thắng 2 tab race**, **C++ riêng**, và **Python riêng** | **PASS** |

**Log đầu ra thực tế:**

```text
PASS [1] Auth (401 no token, 403 lecturer role)
PASS [2] Scope (403 outsider student)
PASS [3] Window (409 future & expired)
PASS [4] File validation (empty, >256KiB, binary, multi-file, ext mismatch)
PASS [5] Config (400 LANGUAGE_NOT_ALLOWED on legacy 1-lang revision)
PASS [6] Tamper (ignored client revision_id, enforced delivery.revision_id)
PASS [7] Race 10x (exactly 1x 201, 1x 409, 0 orphan jobs)
PASS [8] Reload Receipt v2 (exact submission_id, language, accepted_at; no source_sha256; form locked for race, cpp, py)
OK STEP 2 DEEP CHECK: all 8 groups passed
```

### 2.2. `node ../../../apps/backend/review/verify-review05-ac02.cjs
Pop-Location` — Cohort 30 C++ + 1 Python, High Risk & Gradebook (6/6 nhóm PASS)

| Nhóm kiểm thử | Kịch bản chính | Kết quả |
| --- | --- | --- |
| `[1] Cohort split` | Chia nhóm đúng theo `(delivery_id, language)` → `30 cpp`, `1 python` | **PASS** |
| `[2] No cross-language peer` | Bài Python duy nhất → `NO_PEER`, `risk = null`, `eligible_for_auto = false`, `published_at = null` (ghi chú rõ `low` ở nhóm C++ là dữ liệu mẫu) | **PASS** |
| `[3] Cross-language duplicate` | `s31` (đã nộp Python) cố tình nộp thêm C++ → bị `UNIQUE(delivery_id, student_id)` chặn, `0` job thừa | **PASS** |
| `[4] Reload intact` | Đọc lại cấu hình giữ nguyên `cpp17` + `py3`, đúng `31` submissions và `31` job `JUDGE` | **PASS** |
| `[5] High risk after deadline` | 2 bài cùng ngôn ngữ (`python`) có `risk = 'high'`, nộp trong hạn → mô phỏng đồng hồ vượt qua `deadline_at` (tránh trigger `STALE_SCHEDULE`) → vẫn **chưa tự công bố** (`published_at = null`, `reason = 'MANUAL_REVIEW_HIGH_RISK'`) | **PASS** |
| `[6] Gradebook JSON & Lecturer labels` | Dòng Python duy nhất không có `max_similarity`, render `"Không có bài cùng ngôn ngữ để so sánh"` & `"Chờ giảng viên duyệt"`, không hiện `%`, không tính vào `Low`; có ca đối chứng `reason = 'SCANNING'` để không suy `NO_PEER` chỉ từ `risk === null` | **PASS** |

**Log đầu ra thực tế:**

```text
PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python
PASS [2] No cross-language peer pairing: lone Python => NO_PEER, risk=null, manual review (note: cpp "low" is sample fixture only)
PASS [3] Cross-language duplicate blocked by UNIQUE(delivery_id, student_id), 0 extra jobs
PASS [4] Reload intact: cpp17 + py3 separated, 31 submissions, 31 JUDGE jobs
PASS [5] Same-language pair (2 python) with risk=high after deadline: NOT auto-published (published_at=null, manual review)
PASS [6] Gradebook JSON & Lecturer labels for lone Python: NO_PEER label, pending review, no %, not counted as Low
OK REVIEW 05 (1.4.0-review.5 / AC02): all 6 checks passed
```

---

## 3. Lệnh chạy để anh em kiểm tra lại

Từ gốc repo với Node 24 và Miniflare đã cài, chạy trên schema Review 05. Hai script kiểm tra bằng harness local. Ca reload và nhãn Lecturer mô phỏng cách đọc dữ liệu, phần kiểm tra trên trình duyệt staging do TV5 đối chiếu riêng.

```powershell
Push-Location docs/v1.4/review05
node ../../../apps/backend/review/verify-step2-api.cjs
node ../../../apps/backend/review/verify-review05-ac02.cjs
Pop-Location
```

---

## 4. Lưu ý kỹ thuật khi test trên Miniflare / Node.js v24

* Khi gọi `mf.dispatchFetch()` với `FormData`, cần serialize qua `new Response(fd)` để giữ nguyên header `multipart/form-data; boundary=...`.
* Trong một số trường hợp `workerd` parse field `file` thành `string` thay vì `File` object, harness test gửi kèm trường `filename` để không làm mất đuôi file gốc khi kiểm tra `INVALID_FILE_TYPE`. Khi port sang API thật của repo, endpoint chỉ đọc từ `File` chuẩn của runtime.
* Cột thời gian trong bảng `submissions` của `schema.sql` là **`accepted_at`**.
* Bảng `deliveries` có trigger **`STALE_SCHEDULE`** chặn backdate `deadline_at` về quá khứ; do đó ca `[5]` giữ nguyên `deadline_at` hợp lệ trong DB và tua đồng hồ mô phỏng `nowSec` vượt qua hạn.

---

## 5. Đề nghị rà soát & bước tiếp theo

* [x] **`TV3`:** Đã xác nhận `risk = null` chờ duyệt tay; đã ghi chú rõ `low` là dữ liệu mẫu và bổ sung ca `[5]` (2 bài cùng ngôn ngữ `risk = 'high'` qua deadline vẫn chưa tự công bố).
* [ ] **`@nghia1408` (`TV2`):** Xác nhận áp dụng đúng thứ tự kiểm tra, mã lỗi HTTP (`400 INVALID_FILE_TYPE`, `400 LANGUAGE_NOT_ALLOWED`, `409 DUPLICATE_SUBMISSION`, `409 DELIVERY_CLOSED`) và DTO **Receipt v2** (`submission_id`, `language`, `runtime`, `accepted_at`, không trả `source_sha256`).
* [ ] **`TV5`:** Đối chiếu lại state UI staging v2 để đọc `GET /my-submission` khi mount/F5 (khôi phục biên nhận, khóa form) và hiển thị nhãn Lecturer theo `reason` / `status` (không hiện `0%` khi `NO_PEER`).
* [ ] **Sau khi API D1 thật merge:** Port các assertion từ 2 script synthetic sang test suite chính thức trong `apps/backend/`.

---

## 6. Phụ lục — Mã nguồn script kiểm thử

[verify-step2-api.cjs](./verify-step2-api.cjs)

[verify-review05-ac02.cjs](./verify-review05-ac02.cjs)
