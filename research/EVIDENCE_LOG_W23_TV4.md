# Evidence Log — W23 TV4 (Nguyen Vu | Dataset & Evaluation)

- **Branch làm việc:** `feature-w23-tv4-01`
- **Trạng thái Gate:** G0 / G0-04 / G0-07 **OPEN** (chưa phê duyệt triển khai chính thức, chỉ chuẩn bị artifact synthetic/offline).

## 1. Kiểm tra môi trường & cấu hình repo
- `Get-Content .python-version` -> `3.12`
- `py -0p` -> `-V:3.13 * C:\Program Files\Python313\python.exe` (Blocker môi trường: máy hiện chỉ có Python 3.13, chưa có Python 3.12 và chưa cài `jsonschema` theo lockfile G0-04).
- `python -c "import jsonschema; print(jsonschema.__version__)"` -> `ModuleNotFoundError: No module named 'jsonschema'`
- Đã đọc `AGENTS.md`, `research/AGENTS.md`, `research/README.md`, `contracts/README.md`: tuân thủ chỉ dùng dữ liệu synthetic, không gọi API thật, không tự push/merge.

## 2. W23-TV4-01 — Dataset Preparation (10 mẫu synthetic)
- **Artifacts đã tạo:**
  - 5 mẫu C++: `research/datasets/synthetic/cpp/syn_cpp_01.cpp` .. `syn_cpp_05.cpp`
  - 5 mẫu Python: `research/datasets/synthetic/python/syn_py_01.py` .. `syn_py_05.py`
  - Manifest: `research/datasets/manifests/synthetic_w23_manifest.json` (UTF-8 không BOM, đủ 13 trường bắt buộc của `dataset_manifest_item.schema.json`, tính SHA-256 thực tế cho từng file nguồn).
- **Lệnh kiểm thử & kết quả:**
  - `python -c "import json; m=json.load(open('research/datasets/manifests/synthetic_w23_manifest.json', encoding='utf-8-sig')); req={'sample_id','family_id','split','language','source_sha256','rubric_sha256','test_set_sha256','evidence_sha256','provenance','permission_ref','origin_label','risk_level','similarity_mode'}; assert len(m)==10; [(_:=set(x.keys())==req or (_:=1/0)) for x in m]; assert len({x['sample_id'] for x in m})==10; print('OK:', len(m), 'samples')"`
  - Kết quả: `OK: 10 samples`

## 3. W23-TV4-02 — Ground Truth Template
- **Artifacts đã tạo (sao chép nguyên bản từ template chuẩn, không bịa điểm):**
  - `research/ground_truth/templates/ground_truth.json`
  - `research/ground_truth/templates/ground_truth_individual.csv`
  - `research/ground_truth/templates/ground_truth_consensus.csv`

## 4. W23-TV4-03 — Evaluation Toolkit & Bảng A/B/C
- **Artifacts:**
  - Khung bảng đánh giá: `research/results/synthetic/ABC_evaluation_table_template.md`
  - Công cụ tham chiếu offline: `AI_Evaluation_Offline_REVIEW` (`src/review.py`, `evaluate_offline.py`, `tests/test_review.py`) — giữ ngoài repo public theo quy định `README.md`.
- **Lệnh kiểm thử công thức `metric_mae` và `stability`:**
  - `python -c "from decimal import Decimal, ROUND_HALF_UP; fmt=lambda d: str(d.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)); mae=lambda pairs: fmt(sum(abs(Decimal(a)-Decimal(b)) for a,b in pairs)/len(pairs)) if pairs else None; stab=lambda v: 'INCOMPLETE' if len(v)!=5 or any(x is None for x in v) else ('PASS' if max(map(Decimal,v))-min(map(Decimal,v))<=Decimal('0.50') else 'FAIL'); assert mae([('2.00','3.00'),('5.00','3.00')])=='1.50'; assert mae([]) is None; assert stab(['1.00','1.10','1.20','1.30','1.50'])=='PASS'; assert stab(['1.00']*4+['1.51'])=='FAIL'; assert stab(['1.00']*4)=='INCOMPLETE'; print('OK: mae & stability checks passed')"`
  - Kết quả: `OK: mae & stability checks passed`

## 5. Blockers & Người cần hỗ trợ
1. **Môi trường Python & dependency pin (G0-04 OPEN):** Máy local đang dùng Python 3.13 và chưa có lockfile cài `jsonschema` để chạy trọn bộ `python -m unittest discover -s tests -v`. Cần xác nhận từ trưởng nhóm / G0-04 trước khi tạo venv hoặc pin dependency.
2. **Ground Truth Consensus (W23-TV4-02):** Cần ít nhất 2 thành viên chấm độc lập (`blind_to_ai: true`) và thống nhất điểm trước khi có file `ground_truth.json` hợp lệ.
3. **Mock AI Fixtures (W23-TV4-04):** Chờ TV3 (Phạm Vũ Lân) bàn giao mock output (mốc 10/12) để chạy dry run bảng A/B/C.
