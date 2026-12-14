# Evidence Log — W23 TV4 (Nguyen Vu | Dataset & Evaluation)

- **Branch làm việc:** `feature-w23-tv4-01` (Issue `#8`)
- **Mốc review / demo P0:** `11/12/2026`
- **Trạng thái Gate:** G0 / G0-04 / G0-07 **OPEN** (chưa phê duyệt triển khai chính thức, chỉ chuẩn bị artifact synthetic/offline).

## 1. Kiểm tra môi trường & cấu hình repo
- `Get-Content .python-version` -> `3.12`
- `py -0p` -> `-V:3.13 * C:\Program Files\Python313\python.exe` (Blocker môi trường: máy hiện chỉ có Python 3.13, chưa có Python 3.12 và chưa cài `jsonschema` theo lockfile G0-04).
- `python -c "import jsonschema; print(jsonschema.__version__)"` -> `ModuleNotFoundError: No module named 'jsonschema'`
- Tuân thủ phạm vi `research/`, chỉ dùng dữ liệu synthetic, không gọi API thật, không tự push/merge khi chưa được phép.

## 2. W23-TV4-01 — Dataset Preparation (10 mẫu synthetic)
- **Artifacts đã tạo:**
  - 5 mẫu C++: `research/datasets/synthetic/cpp/syn_cpp_01.cpp` .. `syn_cpp_05.cpp`
  - 5 mẫu Python: `research/datasets/synthetic/python/syn_py_01.py` .. `syn_py_05.py`
  - Manifest: `research/datasets/manifests/synthetic_w23_manifest.json` (UTF-8 không BOM, đủ 13 trường bắt buộc của `dataset_manifest_item.schema.json`, SHA-256 thực tế cho từng file nguồn).
- **Lệnh kiểm thử & kết quả:**
  - `python -c "import json; m=json.load(open('research/datasets/manifests/synthetic_w23_manifest.json', encoding='utf-8-sig')); req={'sample_id','family_id','split','language','source_sha256','rubric_sha256','test_set_sha256','evidence_sha256','provenance','permission_ref','origin_label','risk_level','similarity_mode'}; assert len(m)==10; [(_:=set(x.keys())==req or (_:=1/0)) for x in m]; assert len({x['sample_id'] for x in m})==10; print('OK:', len(m), 'samples')"`
  - Kết quả: `OK: 10 samples`

## 3. W23-TV4-02 — Ground Truth Template
- **Artifacts đã tạo (sao chép nguyên bản từ template chuẩn, không bịa điểm, không dùng AI tạo GT):**
  - `research/ground_truth/templates/ground_truth.json`
  - `research/ground_truth/templates/ground_truth_individual.csv`
  - `research/ground_truth/templates/ground_truth_consensus.csv`

## 4. W23-TV4-03 — Evaluation Toolkit, Unit Test & Bảng A/B/C
- **Artifacts:**
  - Khung bảng đánh giá: `research/results/synthetic/ABC_evaluation_table_template.md`
  - Unit test thuần chuẩn Python: `research/tests/test_w23_tv4_metrics.py`
  - Công cụ tham chiếu offline: `AI_Evaluation_Offline_REVIEW` (`src/review.py`, `evaluate_offline.py`, `tests/test_review.py`) — giữ ngoài repo public theo quy định `README.md`.
- **Lệnh kiểm thử & kết quả:**
  - `python -m unittest discover -s research\tests -v`
  - Kết quả: `Ran 3 tests in 0.001s` -> `OK`, `ExitCode: 0` (kiểm thử `metric_mae`, `stability` PASS/FAIL/INCOMPLETE, và đếm `valid`/`invalid`/`technical_error`/`missing` không quy đổi về `0`).

## 5. Blockers & Người cần hỗ trợ
1. **Môi trường Python & dependency pin (G0-04 OPEN):** Máy local đang dùng Python 3.13 và chưa có lockfile cài `jsonschema` để chạy trọn bộ `unittest` của gói offline. Cần xác nhận từ trưởng nhóm / G0-04 trước khi tạo venv hoặc pin dependency.
2. **Ground Truth Consensus (W23-TV4-02):** Cần ít nhất 2 thành viên chấm độc lập (`blind_to_ai: true`) và thống nhất điểm trước khi có file `ground_truth.json` hợp lệ.
3. **Mock AI Fixtures (W23-TV4-04 — P1):** Chờ nhận mock output từ TV3 để chạy dry run bảng A/B/C (ghi rõ không phải kết quả LLM thật).
