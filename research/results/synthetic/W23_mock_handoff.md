# Smoke A/B/C cho #20

Mẫu `tv3_sum_01`, source mode `MOCK`. Các output đã qua runner TV3. Kiểm tra lại schema RC2 trước khi lập bảng bàn giao. Mỗi phương pháp có một record từ cùng một mẫu synthetic.

| Method | Mock handoff | Total |
|---|---|---:|
| A | VALID | 8.00 |
| B | VALID | 7.00 |
| C | VALID | 7.50 |

## Chạy lại từ thư mục gốc

Dùng Python 3.12 có `jsonschema` và `referencing`. Đặt `TV3_SCHEMA_DIR` trỏ đến thư mục schema RC2 được cấp riêng. Không cần chạy provider hoặc truy cập mạng.

```powershell
$handoff = "services/ai-harness/tests/fixtures/scoring/validated.json"
python -B -m research.src.reporting.handoff_table $handoff "$env:TV3_SCHEMA_DIR/ai_validated_output.schema.json" tv3_sum_01
python -B -m unittest discover -s research/tests -v
```

Lệnh đầu tạo bảng trên và kiểm tra từng output bằng schema. Lệnh sau kiểm tra cách tổng hợp, bảng đã ghi và công thức Evaluation mà không cần schema riêng. Kiểm tra cả trạng thái từng dòng vì CLI vẫn xuất bảng nếu có dòng INVALID hoặc MISSING.

Bảng chỉ dùng A, B, C. OFFICIAL không thay thế phương pháp C. Một mẫu và một lượt mỗi phương pháp chưa đủ để đánh giá độ ổn định qua 5 lượt hoặc tính MAE khi chưa có Ground Truth độc lập. Thực nghiệm #26 và đánh giá LLM thật nằm ngoài phạm vi bảng này.
