# Báo cáo kiểm thử E2E & đối chiếu Dataset MVP (#57)

> **Source mode: MOCK** — Kiểm thử cục bộ offline, không gọi API LLM thật, không tự bịa điểm/hash/verdict.

## 1. Tổng hợp hiện trạng Dataset & Mock Runner
- **Tổng số mẫu trong manifest:** 20 (10 C++, 10 Python) — `source_sha256` đã xác thực khớp 20/20 file.
- **Bộ demo E2E (Huy, Tài, Vũ):** 6 mẫu gồm `syn_cpp_01`, `syn_cpp_02`, `syn_cpp_10` (HIGH), `syn_py_01`, `syn_py_02`, `syn_py_10` (HIGH).
- **Cặp High Risk (`syn_cpp_10` & `syn_py_10`):** Đã lập danh sách `matched_lines` đối chiếu các bước DP tương ứng (`(5,2)`, `(10,5)`, `(14,7)`, `(16,9)`, `(21,11)`) để reviewer và luồng E2E đối chiếu; `expected_verdict` đang ở trạng thái chờ E2E/reviewer xác nhận thay vì gán bừa.

## 2. Kiểm tra Grounding, Tính điểm & Chống lộ lời giải
- **Grounding:** Ràng buộc tham chiếu đúng `sample_id`, `source_sha256` và số dòng mã nguồn; các trường hash của rubric/test_set/evidence giữ trạng thái chờ file thật (`0000...` trong manifest hiện hành).
- **Tính điểm (`offline_metrics.py` & `abc_mock_runner.py`):** Đã chặn `INVALID` tính là `VALID`, chặn replicate trùng/thiếu tính `PASS`, giữ nguyên `INVALID`/`missing` không quy về `0`, và giữ `MAE = PENDING` khi chưa có GT consensus.
- **Chống lộ lời giải (trên `validated.json`):** Kiểm tra tự động `feedback_for_student` không chứa khối mã rào ```` ``` ````; tuy nhiên cần reviewer đọc trực tiếp nội dung để phát hiện diễn đạt lại lời giải.

## 3. Hạng mục cần hoàn thiện tiếp (chia người, không tự chấm hết một mình)
- **Ground Truth cá nhân & consensus:** Chia lô chấm độc lập cho các thành viên trong nhóm rồi tổng hợp vào `research/ground_truth/consensus_draft.csv`.
- **3 hash (`rubric_sha256`, `test_set_sha256`, `evidence_sha256`):** Tính SHA-256 thực tế ngay khi có file chuẩn tương ứng trên đĩa.
