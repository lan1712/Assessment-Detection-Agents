# Báo cáo kiểm chứng synthetic D1 — R08 & Review 05 Auto Publish

- **Người thực hiện:** Trần Thành Tài (`TV6`)
- **Phối hợp & rà soát chéo đề xuất:** TV2, TV5, `@Võ Phạm Minh Nghĩa`
- **Phụ thuộc tích hợp:** `#103`, `#106` (Review 05 / PR `#119`)
- **Môi trường:** Miniflare / Cloudflare D1 in-memory (Windows PowerShell, local)
- **Phạm vi dữ liệu:** Chỉ sử dụng dữ liệu **synthetic**; chưa bật lịch `scheduled()` trên staging; không gọi dịch vụ thật.

---

## 1. Bộ file SQL đã kiểm chứng
Nạp đúng thứ tự schema/guards:
1. `00-staging.sql` (chỉ phục vụ local/staging demo auth)
2. `01-domain.review.sql` (schema lõi & 2 views)
3. `02-guards.review.sql` (39 triggers bảo vệ toàn vẹn)

Các query nghiệp vụ (không chạy như migration):
- `03-close.review.sql` — đóng nhận bài & tạo đợt (`GRADE_NOW` / `AUTO`)
- `04-auto.review.sql` — tự động công bố theo lô tối đa `LIMIT 50`
- `05-jobs.review.sql` — read model lấy thế hệ `generation` mới nhất

---

## 2. Kết quả kiểm thử (4/4 bộ script — 100% PASS)

| Bước | Script local | Nội dung kiểm chứng | Kết quả |
| :---: | :--- | :--- | :---: |
| **1** | `verify-step1-schema.cjs` | Nạp sạch **24 bảng**, **2 views** (`current_publications`, `publication_candidates`), **39 triggers** không lỗi cú pháp/FK. | **PASS** |
| **2** | `verify-step2-r08-ac08.cjs` | `[1]` Sai `revision` → 0 dòng, không tạo đợt.<br>`[2]` Lớp trống (0 bài nộp) → 0 dòng, không tạo đợt rỗng.<br>`[3]` Bấm trùng `Grade Now` song song (`Promise.all`) → đúng **1 đợt** (`batch-a-1`), `frozen=2` (`21.56ms`).<br>`[4]` Cô lập lần giao: `d_a` đóng chặn bài nộp sau chốt (`WINDOW_CLOSED`), `d_b` vẫn nộp bình thường.<br>`[5]` `04-auto.review.sql` chạy sạch (`7.05ms`). | **PASS (5/5)** |
| **3** | `verify-step3-full-ac08.cjs` | `[1]` Lỗi giữa batch → rollback toàn bộ (`status=OPEN`, `batches=0`).<br>`[2]` Chốt đợt thành công (`batch-auto-1`).<br>`[3]` Lease hết hạn → giành lại hợp lệ (`fence=2`); kết quả cũ trả muộn (`fence=1`) bị chặn (`changes=0`); kết quả mới ghi thành công (`changes=1`).<br>`[4]` `AI_OUTCOME_UNKNOWN` bị chặn quay về `QUEUED` (bởi `CHECK`) và giữ ở `BLOCKED` (không gọi lại AI).<br>`[5]` `05-jobs.review.sql` chỉ trả thế hệ mới nhất (`gen=2`, `13.39ms`). | **PASS (5/5)** |
| **4** | `verify-step4-remaining-ac08.cjs` | `[1]` Đổi hạn trước khi chốt (`guard_schedule`): cho phép khi tăng `revision+1`, chặn `STALE_SCHEDULE` nếu không tăng `revision`.<br>`[2]` Lịch trùng nút bấm (`GRADE_NOW` vs `AUTO` song song) → đúng **1 đợt** (`batch-btn`).<br>`[3]` `04-auto.review.sql` với 55 ứng viên hợp lệ → đúng **`LIMIT 50`** (`50 → 5 → 0`, idempotent). | **PASS (3/3)** |

---

## 3. Số đo độ trễ & lượt đọc/ghi D1 (`meta`)

| Kịch bản / Query | `duration` | `changes` | `rows_read` | `rows_written` | `changed_db` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `03-close.review.sql` — thắng cuộc (2 bài, Bước 2) | `1ms` | `5` | `27` | `14` | `true` |
| `03-close.review.sql` — bấm trùng / thua (Bước 2) | `1ms` | `0` | `3` | `0` | `false` |
| `03-close.review.sql` — thắng cuộc (1 bài, Bước 3) | `0ms` | `4` | `19` | `11` | `true` |
| `05-jobs.review.sql` — đọc `generation` mới nhất (Bước 3) | `1ms` | `0` | `19` | `0` | `false` |
| `04-auto.review.sql` — 0 ứng viên (Bước 2) | `0ms` | `0` | `2` | `0` | `false` |
| `04-auto.review.sql` — lượt 1 (50/55 bài, Bước 4) | `1ms` | `50` | `2052` | `100` | `true` |
| `04-auto.review.sql` — lượt 2 (5/55 bài, Bước 4) | `1ms` | `5` | `303` | `10` | `true` |
| `04-auto.review.sql` — lượt 3 (0 bài, Bước 4) | `0ms` | `0` | `111` | `0` | `false` |

> **Ghi chú:** `rows_read: 2052` ở lượt 1 của `04-auto.review.sql` (50 bài) là do view `publication_candidates` cần join `evaluations`, `frozen`, `deliveries`, `scans`, `decisions` và đối chiếu đủ 3 job `JUDGE/STATIC/ASSESS` thế hệ mới nhất. Đề xuất lưu ý theo dõi chỉ số này khi mở rộng quy mô lớp lớn.

---

## 4. Hạng mục còn lại (chờ phối hợp trước khi code/merge)
- [ ] **TV2, TV5:** Chốt phương án xử lý lớp trống (0 bài nộp) và trạng thái hiển thị sau khi chốt.
- [ ] **Tích hợp repo chính:** Gắn `03-close.review.sql`, `04-auto.review.sql`, `05-jobs.review.sql` vào HTTP `Grade Now` (trả mã đợt), `scheduled()` và UI (*Lớp → Assessment → Grade Now* kèm nút Hủy).
- [ ] **Rà soát chéo độc lập:** Nhờ `@Võ Phạm Minh Nghĩa` review xác nhận kết quả synthetic và số đo D1 ở trên.
- [ ] **Không bật lịch trên staging** cho tới khi hoàn tất tích hợp và nghiệm thu đầy đủ.