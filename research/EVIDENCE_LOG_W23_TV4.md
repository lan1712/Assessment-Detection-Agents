# EVIDENCE LOG — W23-TV4 (`feature-w23-tv4-04`)

## #26 — Thực nghiệm Mock A/B/C (Smoke `tv3_sum_01`)
- **Nguồn dữ liệu:** `services/ai-harness/tests/fixtures/scoring/validated.json` (`source_mode: "MOCK"`, không gọi API LLM thật).
- **Ánh xạ 3 phương án A/B/C:** Đã trích xuất đúng `method` (`A`, `B`, `C`), `repair_rounds` (`0`), `source_mode` (`MOCK`), `scores` từ `output.criterion_scores`, và `viva_count` (`0`) cho mẫu smoke `tv3_sum_01`.
- **Đầu ra báo cáo nháp:** `research/results/synthetic/abc_smoke_mock_report.md` (giữ `MAE = PENDING (0)` do chưa có GT consensus độc lập; `Stability INCOMPLETE = 1` do mới có 1 replicate/phương án; không quy đổi `INVALID` / `missing` thành `0`).
- **Trạng thái môi trường test:** Các test của `test_w23_tv4_metrics.py` và `test_w23_tv4_abc_mock.py` pass; chạy `discover -s research\tests` vướng `test_handoff_table.py` do môi trường Python hiện tại thiếu `jsonschema` (chờ chuẩn hóa Python 3.12 + `jsonschema`).

## #57 — Dataset MVP (20 mẫu synthetic)
- **Số lượng:** 20 mẫu (10 C++ `syn_cpp_01..10`, 10 Python `syn_py_01..10`), đạt mốc mục tiêu 20–30 bài cho MVP.
- **Tính toàn vẹn & nguồn gốc:** Toàn bộ mã nguồn viết tay offline, không dùng AI sinh dữ liệu; `source_sha256` đã được tính trực tiếp từ file và khớp 100% trong `research/datasets/manifests/synthetic_w23_manifest.json` (3 trường `rubric_sha256`, `test_set_sha256`, `evidence_sha256` giữ `0000...` theo quy ước manifest hiện tại).
<<<<<<< HEAD

## Cập nhật tiến độ #57 & #26
- **#26:** Chặn replicate trùng tính Stability PASS và chặn tính lặp MAE; kiểm tra chặt `method` và `source_mode == "MOCK"`; biểu đồ hiển thị `PENDING / N/A` thay vì mặc định `0` khi thiếu dữ liệu.
- **#57 (Ground Truth & expected_verdict):** Khung GT đã mở rộng 20 mẫu (`individual_draft.csv` và `consensus_draft.csv`) để chia lô chấm độc lập trong nhóm (chưa tự chấm điểm bừa); `expected_verdict` và 3 hash phụ giữ trạng thái chờ xác nhận E2E/reviewer và file chuẩn từng hạng mục.

## Tiến độ thực tế #57 & #26 (chưa bịa số liệu/hash/verdict)
- **#57 Ground Truth (`individual_draft.csv` & `consensus_draft.csv`):** Đã mở rộng khung 20 mẫu (đã chia đề xuất 4 lô chấm độc lập), **chưa có điểm chấm thực sự** vì chờ nhóm châm chéo độc lập và thống nhất consensus.
- **#57 `expected_verdict` & 3 hash (`rubric_sha256`, `test_set_sha256`, `evidence_sha256`):** `expected_verdict` đang ở trạng thái chờ xác nhận E2E/reviewer; 3 hash phụ giữ `0000...` do chưa có file chuẩn tương ứng trên đĩa.
- **#26:** Sắp xếp ổn định đầu vào tránh MAE đổi khi đảo thứ tự có replicate trùng, đảm bảo replicate trùng luôn cho `INCOMPLETE`.
=======
>>>>>>> origin/main
