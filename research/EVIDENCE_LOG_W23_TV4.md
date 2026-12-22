# Nhật ký kiểm tra TV4 · PR #117

Tiếp quản PR #99 từ `a2e36f4`, chỉ trong `research/`. Phạm vi gồm #57 và smoke MOCK #26. Chờ review độc lập, chưa nghiệm thu E2E hay đóng issue.

## Lỗi ban đầu

- `python -B -m unittest discover -s research/tests` trả exit 1. Python 3.12.14 thiếu jsonschema. Dùng môi trường 3.12.10 của AI Harness đã có dependency vẫn lỗi cú pháp vì dấu merge trong test. Nhật ký cũ cũng có dấu merge.
- `round_pct_dec2(1, 32)` báo NameError. Đã dùng hàm làm tròn hiện có trong offline_metrics. Test trước sửa còn phát hiện lượt trùng che lượt thiếu, chấp nhận dữ liệu thiếu nguồn MOCK và điểm không hợp lệ.
- Test dữ liệu ban đầu phát hiện thiếu kế hoạch chạy thử, thiếu đối chiếu hash tệp ứng viên, ghép cặp khác ngôn ngữ và chỉ một vị trí chấm mỗi bài.

## Chạy lại từ gốc repo bằng Python 3.12.10

Dùng Python đã cài dependency của AI Harness. Các lệnh dưới đây chỉ gọi fixture MOCK và đọc mã mẫu như văn bản.

```powershell
python -B -m unittest discover -s research/tests
python -B -m research.src.reporting.handoff_table services/ai-harness/tests/fixtures/scoring/validated.json contracts/ai-harness/schemas/ai_validated_output.schema.json tv3_sum_01
Push-Location services/ai-harness
try {
    $env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = "1"
    $env:TV3_SCHEMA_DIR = (Resolve-Path '../../contracts/ai-harness/schemas').Path
    python -B -m pytest -q -p no:cacheprovider tests/unit/test_scoring.py tests/unit/test_viva_prompt.py tests/unit/test_evidence_pipeline.py tests/unit/test_grade_v1.py tests/unit/test_provider_policy.py --tb=short
} finally {
    Pop-Location
}
```

| Kiểm tra | Exit | Kết quả |
| --- | --- | --- |
| unittest research | 0 | 37 test đạt, bao gồm tái tạo bảng và SVG, kiểm tra dữ liệu và Viva MOCK |
| handoff_table | 0 | Mẫu tv3_sum_01 có A 8.00, B 7.00, C 7.50. Cả ba VALID |
| pytest AI Harness | 0 | 149 test đạt trên 5 file đã liệt kê |

## #26 · Smoke A/B/C

[Bảng và biểu đồ](results/synthetic/abc_smoke_mock_report.md) dùng một lượt mỗi phương pháp, MAE chờ điểm chuẩn, độ ổn định chưa đủ 5 lượt. Bản ghi trùng cùng mẫu và số lượt làm mất hiệu lực cả lượt đó. Không dùng để tính MAE, không bù lượt còn thiếu. Không suy ra phương pháp tốt nhất từ mẫu này.

## #57 · Bộ 20 mẫu

Xem [kết quả và các bước còn chờ](results/synthetic/e2e_dataset_verification_report.md). Cần hai người chấm độc lập, bằng chứng sandbox và review thực tế. Đề nghị Huy đối chiếu lượt chạy Judge, người kiểm tra độc lập rà dữ liệu và báo cáo trước khi hợp nhất.

## Kiểm tra bổ sung cho PR #117

Hai lần chạy test trước khi thêm các hàm mới trả exit 1 do thiếu module native_handoff và hàm reproduce. Sau khi bổ sung, 8 test đối chiếu Native Judge và 2 test tái tạo A/B/C đều đạt trong bộ 37 test trên. Các dòng JSONL trong test đều là mô phỏng tạo trong bộ nhớ hoặc thư mục tạm.

- `python -B -m research.src.reporting.native_handoff ../judge57-offline/inputs.json` trả exit 0 trên bản gốc lưu riêng. Đủ 20 yêu cầu, 80 ca dự kiến. Đã đối chiếu thêm JSONL do TV1 gửi trong Task57-Results.zip bằng cùng CLI với hai đối số. Exit 0, nhận đủ 20 bài, 20 verdict khớp, 80/80 ca đạt. Kết quả này chỉ áp dụng cho bộ smoke 80 ca. Xem [cách đối chiếu](README.md).
- `python -B -m research.src.reporting.abc_mock_runner --out research/results/local/abc-117` trả exit 0. Bảng Markdown và SVG khớp từng byte với bản tham chiếu. Chọn thư mục mới cho lần chạy sau.
- [Kế hoạch chấm](ground_truth/REVIEW_PLAN_57.md) phân biệt 5 ca BT01 với 7 ca smoke và ghi rõ các tiêu chí đề xuất cho 06–10 đang chờ duyệt.
