# Research & Evaluation · TV4

Bộ [20 mẫu synthetic](results/synthetic/e2e_dataset_verification_report.md) dùng để kiểm tra luồng chấm. Đọc [nhật ký kiểm thử](EVIDENCE_LOG_W23_TV4.md) và [kế hoạch chấm độc lập](ground_truth/REVIEW_PLAN_57.md). Các lệnh dưới đây chạy tại gốc repo với Python 3.12 có dependency của AI Harness. Chỉ xử lý dữ liệu offline.

## #57 · Điểm bàn giao

[Bảng consensus theo tiêu chí](ground_truth/consensus_57.csv) có 20 bài và 130 điểm chốt. [Báo cáo bàn giao](results/synthetic/e2e_dataset_verification_report.md) ghi nguồn điểm, hai bộ rubric/test và quy ước hash.

## #57 · Nhận kết quả Native Judge từ TV1

Giữ bản gốc `inputs.json` đã giải nén từ gói nội bộ và tệp `results-*.jsonl` của **một lượt** trên VM đã duyệt ở nơi lưu riêng. Thay hai đường dẫn khi chạy. Không ghép nhiều lượt để bù bài thiếu.

```powershell
$inputs = Read-Host "Đường dẫn inputs.json gốc"
python -B -m research.src.reporting.native_handoff "$inputs"
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra lại gói đã gửi" }
$results = Read-Host "Đường dẫn JSONL do Huy gửi"
$out = "research/results/local/smoke-$([guid]::NewGuid()).json"
python -B -m research.src.reporting.native_handoff "$inputs" "$results" --out "$out"
```

Lệnh đầu chỉ kiểm tra đầu vào. Lệnh thứ hai đối chiếu phiên bản Judge và Isolate, hash, danh sách test, verdict, tổng số ca và 20 mã bài. Tệp tổng hợp giữ digest của tệp kết quả và từng dòng UTF-8 bỏ ký tự xuống dòng. Thư mục `research/results/local/` được Git bỏ qua. Không commit kết quả riêng.

| Exit | Diễn giải khi kiểm tra JSONL |
| --- | --- |
| 0 | Đủ 20 mẫu và khớp kỳ vọng smoke. Cần TV1 xác nhận nguồn bằng chứng. |
| 1 | Dữ liệu sai, sai gói hoặc lỗi đọc/ghi. Giữ bản gốc để đối chiếu. |
| 2 | Thiếu bài. Xem danh sách missing, giữ trạng thái chờ. |
| 3 | Đủ bài nhưng có verdict khác kỳ vọng. Rà từng bài trước khi kết luận. |

Không tự ghi điểm, thay hash trong manifest hay đánh dấu nghiệm thu. Xác nhận của Huy chỉ bao phủ lượt chạy Native Judge. Cần kiểm tra Worker, chấm độc lập và consensus riêng.

## #26 · Tái tạo bảng và biểu đồ MOCK

```powershell
python -B -m research.src.reporting.abc_mock_runner --out "research/results/local/abc-$([guid]::NewGuid())"
```

Dùng [fixture TV3](results/synthetic/W23_mock_handoff.md) và schema trong repo. Thư mục đầu ra phải mới. [Bản tham chiếu](results/synthetic/abc_smoke_mock_report.md) chỉ có một mẫu và một lượt mỗi phương pháp. Chưa đủ dữ liệu cho MAE hay kết luận về độ ổn định.
