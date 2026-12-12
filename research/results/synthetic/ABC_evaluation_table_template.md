# Bảng khung đánh giá so sánh phương án A / B / C (W23-TV4-03)

> **Lưu ý:** Đây là khung bảng chuẩn bị theo schema của `src/review.py` (`evaluate_offline.py`). Các ô số liệu hiện ở trạng thái `PENDING` — **không tự điền điểm giả** trước khi nhận AI mock fixtures từ TV3 (mốc 10/12) và Ground Truth consensus được duyệt.

| Chỉ số đánh giá (Metric) | Phương án A (Prompt trực tiếp) | Phương án B (+ Sandbox & Static Metrics) | Phương án C (Full Harness + Tools + Similarity) | Ghi chú / Nguồn công thức |
| :--- | :---: | :---: | :---: | :--- |
| **Planned runs (`planned`)** | PENDING | PENDING | PENDING | Tổng số lượt theo `run_plan.json` |
| **Valid runs (`valid`)** | PENDING | PENDING | PENDING | Số lượt `status == "VALID"` |
| **Invalid runs (`invalid`)** | PENDING | PENDING | PENDING | Không quy đổi `INVALID` thành `0` |
| **Technical errors (`technical_error`)** | PENDING | PENDING | PENDING | Lỗi hạ tầng / timeout |
| **Missing runs (`missing`)** | PENDING | PENDING | PENDING | `planned - len(runs)` |
| **First-replicate MAE (`first_mae`)** | PENDING | PENDING | PENDING | `metric_mae` trên `replicate_no == 1` hợp lệ |
| **Common-valid MAE (`common_valid_mae`)** | PENDING | PENDING | PENDING | MAE trên tập mẫu hợp lệ ở cả A, B, C |
| **Stability PASS (`<= 0.50`)** | PENDING | PENDING | PENDING | `max - min <= 0.50` trên đủ 5 lượt lặp |
| **Stability FAIL (`> 0.50`)** | PENDING | PENDING | PENDING | `max - min > 0.50` trên đủ 5 lượt lặp |
| **Stability INCOMPLETE** | PENDING | PENDING | PENDING | Thiếu lượt hoặc có lượt `None` |
| **Viva relevance (`numerator/denominator`)** | N/A (`0/0`) | N/A (`0/0`) | PENDING | Chỉ áp dụng cho phương án C |
| **Leakage rate (`LEAK/reviewed`)** | PENDING | PENDING | PENDING | Kiểm tra rò rỉ dữ liệu cấm |
| **Repair success (`valid/repaired`)** | N/A (`0/0`) | N/A (`0/0`) | PENDING | A/B chỉ 1 lượt gọi (`repair_rounds == 0`) |
| **Latency p50 / p95 (ms)** | PENDING | PENDING | PENDING | Nearest-rank percentile |
| **Source mode** | `MOCK` | `MOCK` | `MOCK` | Không chạy API LLM thật |
