# Smoke A/B/C cho #20

Mẫu `tv3_sum_01`, source mode `MOCK`. Các output đã qua runner TV3. Kiểm tra lại schema RC2 trước khi lập bảng bàn giao. Mỗi phương pháp có một record từ cùng một mẫu synthetic.

| Method | Mock handoff | Total |
|---|---|---:|
| A | VALID | 8.00 |
| B | VALID | 7.00 |
| C | VALID | 7.50 |

Từ root branch TV4, dùng Python 3.12 với jsonschema đã cài. Biến HANDOFF trỏ tới validated.json trong worktree TV3. TV3_SCHEMA_DIR trỏ tới thư mục AI_RC2 được cấp riêng.

```powershell
python -B -m research.src.reporting.handoff_table $env:HANDOFF "$env:TV3_SCHEMA_DIR/ai_validated_output.schema.json" tv3_sum_01
python -B -m unittest discover -s research/tests -v
```

Ngày 11/12/2026 hai lệnh đều exit 0. Nhánh công khai chứa 3 test cho bảng bàn giao. Trong thư mục Offline_Toolkit riêng, `python -B -m unittest discover -s tests -q` có 28 test đạt, exit 0, gồm MAE, Max–Min, thiếu run và run invalid. MAE của mẫu trên còn thiếu consensus của hai người chấm. Mỗi phương pháp chỉ có một lượt, nên chưa tính được consistency 5 lượt. Thực nghiệm #26 vẫn chờ đầu vào được phê duyệt.
