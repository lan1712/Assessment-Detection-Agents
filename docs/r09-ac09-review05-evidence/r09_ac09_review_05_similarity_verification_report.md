# Báo cáo kiểm chứng Synthetic — R09 / AC09 & Review 05 (`1.4.0-review.5`)

* **Ngày cập nhật:** 2026-12-23
* **Người thực hiện:** Tài (`TV6`)
* **Phối hợp / Rà soát chéo:** `TV2` (`@nghia1408`), `TV5`, Vũ (`TV4` — rà soát độc lập)
* **Phụ thuộc tích hợp:** `#103`, `#109`, PR `#119`
* **Môi trường kiểm thử:** Synthetic local (`Miniflare` D1 in-memory + `00-staging.sql` → `04-auto.review.sql`, `Mock-R09.json`)
* **Giới hạn phạm vi:** Chỉ sử dụng **dữ liệu synthetic cục bộ** (`Mock-R09.json`); **không gọi dịch vụ thật / nhóm 1.1**, **chưa chạy migration lên Cloudflare D1 staging thật**, và **không thay đổi code production**.

---

Phạm vi là SQL Review 05 và dữ liệu synthetic trong D1 local. Sắp xếp, đọc quyền và đọc lại DTO chạy qua hàm mô phỏng trong script. Bước retry kiểm tra ràng buộc lưu trạng thái, chưa chạy scheduler, HTTP staging hoặc F5 trình duyệt.

## 1. Kết quả kiểm thử `node verify-r09-ac09.cjs` (8/8 PASS)

| Nhóm | Kịch bản kiểm thử | Kết quả |
| --- | --- | --- |
| `[1]` | Nạp **6 cặp duy nhất** từ `Mock-R09.json` (4 bài Python A/B/C/D) & `CHECK(left_id < right_id)` chặn cặp đảo chiều `(C, A)` | **PASS** |
| `[2]` | Nạp lặp (idempotency) & chuẩn hóa cặp đảo chiều (`C–A` → `A–C`, đổi cả vùng dòng) giữ đúng **6 cặp**, `0` trùng lặp | **PASS** |
| `[3]` | `max_similarity` trên Gradebook & thứ tự giảm dần Similarity & Viva sau F5 khớp bảng `08-Similarity.md` cho **A, B, C, D** | **PASS** |
| `[4]` | Trạng thái **`PARTIAL`** (thiếu cặp) được giữ nguyên, không điền `0%` cho phần thiếu, **chặn Auto Publish** (`changes=0`) | **PASS** |
| `[5]` | Tách ngôn ngữ & nhóm 1 bài C++ đơn lẻ → trigger tự gán **`UNAVAILABLE` / `NO_PEER`**, `risk=null`, duyệt tay `KEEP` không cần Viva | **PASS** |
| `[6]` | `AVAILABLE`: **A + D (`low`)** tự công bố (`2` bài), **B (`medium`)** duyệt tay, **C (`high`)** bị chặn nếu thiếu Viva và chỉ duyệt được khi đủ 2 câu Viva có dẫn chứng + `viva_confirmed=1` | **PASS** |
| `[7]` | `SIMILARITY_PROVIDER_ERROR`: cho phép `QUEUED` retry khi `attempts < max_attempts`, chặn khi hết lượt và giữ ở **`BLOCKED`** | **PASS** |
| `[8]` | Phân quyền xem mã nguồn: **Giảng viên chủ lớp `200`**, giảng viên khác **`403`**, sinh viên **`403`** (không lộ mã người khác) | **PASS** |

### Log đầu ra thực tế

```text
PASS [1] Loaded 6 unique pairs from Mock-R09.json & DB CHECK blocked reversed (C,A)
PASS [2] Idempotent reload & reversed pair normalization kept exact count=6
PASS [3] Ordering & max_similarity match 08-Similarity.md table for A, B, C, D
PASS [4] PARTIAL one-pair fixture blocks Auto Publish (changes=0)
PASS [5] Lone C++ submission => UNAVAILABLE/NO_PEER, risk=null, manual KEEP allowed without Viva
PASS [6] AVAILABLE: A+D(low) auto-published (2), B(medium) manual, C(high) required 2 Viva + confirmation
PASS [7] SIMILARITY_PROVIDER_ERROR queue constraints enforce attempt limit
PASS [8] Mock read access: owner lecturer 200, other lecturer 403, student 403
OK R09 / AC09 REVIEW 05: all 8 checks passed
```

---

## 2. Đối chiếu bảng `08-Similarity.md` (4 bài Python cùng đợt)

| Đang xem | `max_similarity` (Gradebook) | Thứ tự Similarity & Viva |
| --- | --- | --- |
| **A** | C `70%` | C `70%`, B `68%`, D `30%` |
| **B** | A `68%` | A `68%`, D `61%`, C `45%` |
| **C** | A `70%` | A `70%`, D `55%`, B `45%` |
| **D** | B `61%` | B `61%`, C `55%`, A `30%` |

---

## 3. Lệnh chạy lại

Chạy từ gốc repo bằng Node 24 với Miniflare 5.20261216.0 và workerd tương thích trong đường dẫn phân giải module của Node. Script đọc SQL và fixture Review 05 từ checkout.

```powershell
node docs/r09-ac09-review05-evidence/verify-r09-ac09.cjs
```

## 4. Rà soát chéo & bước tiếp theo

* **Vũ (`TV4`):** Rà soát độc lập `Mock-R09.json`, `verify-r09-ac09.cjs` (ca đảo chiều, thiếu cặp `PARTIAL`, nhóm 1 bài `NO_PEER`, và phân quyền sinh viên không lộ mã nguồn).
* **Nghĩa (`@nghia1408` · `TV2`) & Đình (`TV5`):** Đồng bộ hợp đồng DTO / API hiển thị `PARTIAL` ("Chỉ có một phần kết quả") và thứ tự cặp giảm dần trên UI.