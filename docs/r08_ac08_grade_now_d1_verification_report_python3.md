# Báo cáo kiểm chứng Synthetic D1 — R08 / AC08 Grade Now (`1.4.0-review.5` · #109 / PR #127)

* **Ngày cập nhật:** 2026-12-23
* **Người thực hiện:** Tài (`TV6`)
* **Liên quan:** Issue `#109` (`[V14-08][P0] Chốt đợt bằng Grade Now trong lớp đang mở`), PR `#127`
* **Môi trường kiểm thử:** Synthetic local (`Miniflare` D1 in-memory + `Node.js v24.14.1`, bộ SQL `00-staging.sql` → `05-jobs.review.sql`)
* **Đồng bộ runtime:** Đã đổi toàn bộ dữ liệu mẫu Python từ `py3` → **`python3`** để khớp với `apps/backend/staging/teaching.mjs:380` trên `origin/main`.
* **Giới hạn phạm vi:** Race kiểm tra SQL chốt đợt. Bước lease dùng SQL minh họa trong harness. Chưa kiểm chứng luồng HTTP, cron hoặc toàn bộ điều kiện fencing của Worker. Chỉ kiểm chứng synthetic trên Miniflare D1 in-memory; **chưa chạy lên Cloudflare D1 staging thật**, **chưa chạy E2E trình duyệt**, **không thay đổi code production**.

---

## 1. Tổng hợp kết quả kiểm thử (4/4 script PASS)

### 1.1. `node verify-step1-schema.cjs` — Nạp Schema, Views & Triggers
* Nạp sạch `00-staging.sql` → `01-domain.review.sql` → `02-guards.review.sql`.
* Kết quả: **24 bảng**, **4 views** (`auto_eligible`, `current_publications`, `publication_candidates`, `waiting_deadline`), **39 triggers**.

```text
TABLES: [
  'assessments',   'batches',
  'classes',       'criteria',
  'decisions',     'deliveries',
  'demo_sessions', 'demo_slots',
  'demo_users',    'evaluations',
  'events',        'frozen',
  'jobs',          'languages',
  'members',       'pairs',
  'recipients',    'requests',
  'revisions',     'runs',
  'scans',         'submissions',
  'tests',         'viva'
]
VIEWS: [ 'auto_eligible', 'current_publications', 'publication_candidates', 'waiting_deadline' ]
TRIGGERS COUNT: 39
STEP 1 PASS: Schema & guards loaded cleanly.
```

### 1.2. `node verify-step2-r08-ac08.cjs` — Lõi Grade Now & Cô lập lần giao (5/5 PASS)

| Nhóm | Kịch bản | Kết quả |
| --- | --- | --- |
| `[1]` | Sai `revision` (stale) → trả `0` dòng, không tạo batch | **PASS** |
| `[2]` | Lớp trống (`d_empty`) → không tạo batch rỗng | **PASS** |
| `[3]` | 2 lệnh `GRADE_NOW` cạnh tranh song song → đúng `1` batch (`batch-a-1`), `frozen=2` (`21.93ms`) | **PASS** |
| `[4]` | Cô lập: `d_a` đã đóng từ chối bài muộn (`WINDOW_CLOSED`), `d_b` vẫn nhận bài | **PASS** |
| `[5]` | `04-auto.review.sql` chạy sạch (`7.32ms`, `0` thay đổi khi chưa có ứng viên) | **PASS** |

```text
PASS [1] Stale revision blocked (0 rows returned, no batch created)
PASS [2] Empty delivery blocked (no empty batch created)
PASS [3] Concurrent Grade Now created 1 batch (batch-a-1), frozen=2, 21.93ms, meta1= { changes: 5, rows_read: 27, rows_written: 14 } meta2= { changes: 0, rows_read: 3, rows_written: 0 }
PASS [4] Isolation intact: d_a rejects late submission, d_b still accepts
PASS [5] 04-auto.review.sql executed cleanly in 7.32ms, meta= { changes: 0, rows_read: 2, rows_written: 0 }
STEP 2 PASS: R08 & Review 05 core D1 guards verified.
```

### 1.3. `node verify-step3-full-ac08.cjs` — Rollback, Lease Fencing & `generation` (5/5 PASS)

| Nhóm | Kịch bản | Kết quả |
| --- | --- | --- |
| `[1]` | Lỗi giữa batch → rollback toàn bộ (`status=OPEN`, `batches=0`) | **PASS** |
| `[2]` | Chốt đợt `GRADE_NOW` thành công (`batch-auto-1`, `changes=4`) | **PASS** |
| `[3]` | Hết hạn lease → worker-b reclaim (`fence=2`), chặn worker-a ghi đè cũ (`changes=0`), worker-b ghi hợp lệ (`changes=1`) | **PASS** |
| `[4]` | `AI_OUTCOME_UNKNOWN` bị chặn quay về `QUEUED`, giữ nguyên `BLOCKED` | **PASS** |
| `[5]` | `05-jobs.review.sql` chỉ trả thế hệ mới nhất (`generation=2`, `9.11ms`) | **PASS** |

```text
PASS [1] Mid-batch failure rolled back cleanly (status=OPEN, batches=0)
PASS [2] Close succeeded (batch-auto-1), meta= { changes: 4, rows_read: 19, rows_written: 11 }
PASS [3] Lease expired -> reclaimed (fence=2), stale write blocked (changes=0), valid write succeeded
PASS [4] AI_OUTCOME_UNKNOWN prevented from re-queueing and parked as BLOCKED
PASS [5] 05-jobs.review.sql returned latest generation only (gen=2) in 9.11ms, meta= { changes: 0, rows_read: 19, rows_written: 0 }
STEP 3 PASS: Full AC08 synthetic suite verified.
```

### 1.4. `node verify-step4-remaining-ac08.cjs` — Reschedule, Race `GRADE_NOW` vs `AUTO` & `LIMIT 50` (3/3 PASS)

| Nhóm | Kịch bản | Kết quả |
| --- | --- | --- |
| `[1]` | Đổi hạn trước khi chốt: chặn nếu không tăng `revision` (`STALE_SCHEDULE`), cho phép khi `revision + 1` | **PASS** |
| `[2]` | Race `GRADE_NOW` vs `AUTO` sau deadline → chỉ tạo đúng `1` batch | **PASS** |
| `[3]` | `04-auto.review.sql` với 55 ứng viên hợp lệ, `LIMIT 50` → chạy đúng 3 đợt **`50 → 5 → 0`** | **PASS** |

```text
PASS [1] Reschedule before close works with revision+1, blocks without revision bump
PASS [2] GRADE_NOW vs AUTO race created exactly 1 batch (batch-btn)
PASS [3] 04-auto.review.sql LIMIT 50 verified (50 -> 5 -> 0)
  run1 meta: { changes: 50, rows_read: 2052, rows_written: 100 }
  run2 meta: { changes: 5, rows_read: 303, rows_written: 10 }
  run3 meta: { changes: 0, rows_read: 111, rows_written: 0 }
STEP 4 PASS: All remaining AC08 D1 synthetic variants verified.
```

---

## 2. Lệnh chạy lại

Chạy từ gốc repo bằng Node 24 với Miniflare 5.20261216.0 và workerd tương thích trong đường dẫn phân giải module của Node. Script đọc SQL và fixture Review 05 từ checkout.

```powershell
node docs/r08-review05-d1-report/verify-step1-schema.cjs
node docs/r08-review05-d1-report/verify-step2-r08-ac08.cjs
node docs/r08-review05-d1-report/verify-step3-full-ac08.cjs
node docs/r08-review05-d1-report/verify-step4-remaining-ac08.cjs
```