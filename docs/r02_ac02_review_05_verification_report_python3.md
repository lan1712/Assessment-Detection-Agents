# Báo cáo kiểm chứng Synthetic — R02 / AC02 & Review 05 (`1.4.0-review.5` · #103 / PR #123)

* **Ngày cập nhật:** 2026-12-23
* **Người thực hiện:** Tài (`TV6`)
* **Phối hợp / Rà soát chéo:** `TV1` (Runtime), Nghĩa (`@nghia1408` · `TV2`), `TV3`, `TV5`
* **Liên quan:** Issue `#103`, PR `#123`, `#116`, PR `#119`
* **Môi trường kiểm thử:** Synthetic local (`Miniflare` D1 in-memory + `Node.js v24.14.1`, `schema.sql`)
* **Giới hạn phạm vi:** HTTP chạy qua Worker mô phỏng trong script. Receipt mở rộng, chính sách công bố và nhãn Gradebook được kiểm tra bằng mô phỏng cục bộ. Chỉ sử dụng **dữ liệu synthetic cục bộ**; **chưa chạy migration trên Cloudflare D1 staging thật**, **chưa bật VM / Native Judge thật**, **chưa chạy E2E trình duyệt**, và **không thay đổi code production**.

---

## 1. Đồng bộ Runtime Contract (theo rà soát TV1)

Đã thống nhất định danh runtime Python là **`python3`** (khớp với `apps/backend/staging/teaching.mjs:380` trên `origin/main`, thay cho `py3` ở bản trước):

| Ngôn ngữ (`language`) | Runtime Backend / DTO (`runtime`) | Payload gọi Native Judge | Ghi chú |
| --- | --- | --- | --- |
| `cpp` | `cpp17` | `{ language: "cpp", resource_profile: "cpp-v1" }` | G++ `-std=c++17` |
| `python` | `python3` | `{ language: "python", resource_profile: "python-v1" }` | `/usr/bin/python3` |

> **Quy tắc:** Backend tuyệt đối không truyền trực tiếp `cpp17`, `py3` hoặc `python3` vào trường `language`/`resource_profile` của Native Judge.

---

## 2. Kết quả kiểm thử Synthetic Local (sau khi đồng bộ `python3`)

### 2.1. `node verify-step2-api.cjs` — API Validation, Concurrency & Receipt v2 (8/8 PASS)

| Nhóm | Kịch bản | Kết quả |
| --- | --- | --- |
| `[1] Auth` | Chặn `401` thiếu token, `403` sai role (`LECTURER`) | **PASS** |
| `[2] Scope` | Chặn `403` sinh viên ngoài lớp dù biết `delivery_id` | **PASS** |
| `[3] Window` | Chặn `409` khi chưa mở hoặc đã hết hạn | **PASS** |
| `[4] File validation` | Chặn `400` file rỗng, `>256KiB`, binary, nhiều file, lệch đuôi | **PASS** |
| `[5] Config` | Chặn `400 LANGUAGE_NOT_ALLOWED` trên đề cũ chỉ cho phép 1 ngôn ngữ (`cpp`) | **PASS** |
| `[6] Tamper` | Bỏ qua `revision_id` giả do client gửi kèm, ép dùng `delivery.revision_id` | **PASS** |
| `[7] Race 10x` | Gửi đồng thời `.cpp` và `.py` lặp 10 lần → đúng `1× 201`, `1× 409`, `0` job mồ côi và một job JUDGE cho bài thắng | **PASS** |
| `[8] Reload Receipt v2` | `GET /my-submission` khớp `submission_id`, `language`, `runtime`, `accepted_at`; không trả `source_sha256`; `can_submit_again: false` cho race, C++, Python | **PASS** |

```text
PASS [1] Auth (401 no token, 403 lecturer role)
PASS [2] Scope (403 outsider student)
PASS [3] Window (409 future & expired)
PASS [4] File validation (empty, >256KiB, binary, multi-file, ext mismatch)
PASS [5] Config (400 LANGUAGE_NOT_ALLOWED on legacy 1-lang revision)
PASS [6] Tamper (ignored client revision_id, enforced delivery.revision_id)
PASS [7] Race 10x (exactly 1x 201, 1x 409, 1 JUDGE per winner, 0 orphan jobs)
PASS [8] Reload Receipt v2 (exact submission_id, language, accepted_at; no source_sha256; form locked for race, cpp, py)
OK STEP 2 DEEP CHECK: all 8 groups passed
```

### 2.2. `node verify-review05-ac02.cjs` — Cohort 30 C++ + 1 Python & Gradebook Lecturer (6/6 PASS)

| Nhóm | Kịch bản | Kết quả |
| --- | --- | --- |
| `[1] Cohort split` | Chia nhóm theo `(delivery_id, language)`: `30 cpp`, `1 python` | **PASS** |
| `[2] No cross-language peer` | Bài Python duy nhất → `NO_PEER`, `risk=null`, duyệt tay (ghi chú `low` ở C++ là dữ liệu mẫu) | **PASS** |
| `[3] Cross-language duplicate` | `s31` nộp thêm C++ bị `UNIQUE(delivery_id, student_id)` chặn, `0` job thừa | **PASS** |
| `[4] Reload intact` | Đọc lại tách biệt `cpp17 + python3`, đúng `31` submissions, `31` job `JUDGE` | **PASS** |
| `[5] High risk after deadline` | 2 bài Python `risk=high` sau deadline vẫn chưa tự công bố (`published_at=null`, duyệt tay) | **PASS** |
| `[6] Gradebook JSON & labels` | Không trả `max_similarity`, nhãn `"Không có bài cùng ngôn ngữ để so sánh"` & `"Chờ giảng viên duyệt"`, không hiện `%`, không tính `Low`; kèm đối chứng `SCANNING` | **PASS** |

```text
PASS [1] Cohort split by (delivery_id, language): 30 cpp, 1 python
PASS [2] No cross-language peer pairing: lone Python => NO_PEER, risk=null, manual review (note: cpp "low" is sample fixture only)
PASS [3] Cross-language duplicate blocked by UNIQUE(delivery_id, student_id), 0 extra jobs
PASS [4] Reload intact: cpp17 + python3 separated, 31 submissions, 31 JUDGE jobs
PASS [5] Same-language pair (2 python) with risk=high after deadline: NOT auto-published (published_at=null, manual review)
PASS [6] Gradebook JSON & Lecturer labels for lone Python: NO_PEER label, pending review, no %, not counted as Low
OK REVIEW 05 (1.4.0-review.5 / AC02): all 6 checks passed
```

---

## 3. Lệnh chạy lại

Chạy từ gốc repo bằng Node 24 với Miniflare 5.20261216.0 và workerd tương thích trong đường dẫn phân giải module của Node. Script đọc SQL và fixture Review 05 từ checkout.

```powershell
node docs/r02-ac02-review05-evidence/verify-step2-api.cjs
node docs/r02-ac02-review05-evidence/verify-review05-ac02.cjs
```

## 4. Hành động tiếp theo

* **`@nghia1408` (`TV2`):** Xác nhận dùng `python3` trong shared contract & DTO và áp dụng đúng mapping `cpp-v1` / `python-v1` khi gọi Native Judge.
* **`TV5`:** Cập nhật UI staging v2 đọc `GET /my-submission` khi mount/F5 để khôi phục biên nhận Receipt v2 và khóa form nộp.