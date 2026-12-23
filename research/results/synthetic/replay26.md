# #26 · Tái chạy A/B/C với Mock trên 20 bài synthetic

Đây là phép thử pipeline offline. Bộ tham chiếu do AI tạo, chưa có chấm độc lập. Không dùng kết quả để chọn mô hình hoặc xác nhận Ground Truth cho #57.

## Kết quả tổng hợp

| Nhóm | Bài | Lượt | MAE A | MAE B | MAE C |
| --- | ---: | ---: | ---: | ---: | ---: |
| Toàn bộ | 20 | 300 | 0,99 | 1,04 | 1,04 |
| DEV | 6 | 90 | 1,46 | 1,63 | 1,63 |
| FINAL | 14 | 210 | 0,79 | 0,79 | 0,79 |

MAE là trung bình chênh lệch tuyệt đối giữa tổng điểm từng lượt và điểm AI tham chiếu trên thang 10. DEV và FINAL theo phân bổ dự thảo. Với mỗi phương pháp, 20/20 nhóm có đủ năm lượt và biên độ 0,00. Phản hồi cố định chỉ kiểm tra tính lặp lại của pipeline. Không suy ra độ ổn định của Gemini.

A dùng correctness cố định tối đa. B lấy số ca AC. C dùng điểm do Harness tính từ Judge. B, C và điểm tham chiếu cùng dựa vào một lượt Native Judge. Phần định tính của cả ba dùng cùng mức Mock cố định theo rubric. Static là thống kê đơn giản, Similarity giả lập low. Khi bỏ correctness, MAE toàn bộ cùng bằng 1,04. A có thể được bù sai số giữa hai phần điểm.

## Tái tạo

Từ gốc repo, dùng Python 3.12 với dependency của AI Harness. Chạy unit test mà không cần dữ liệu riêng.

~~~powershell
python -B -m unittest discover -s research/tests
~~~

Người được cấp quyền dùng inputs.jsonl của gói Mock300 và AI-reference.json của cùng đợt A. Giữ cả hai ngoài Git. Không dùng runs.jsonl làm đầu vào.

~~~powershell
$inputs = Read-Host "Đường dẫn inputs.jsonl"
$reference = Read-Host "Đường dẫn AI-reference.json"
python -B -m research.src.reporting.replay26 --inputs "$inputs" --reference "$reference"
~~~

Lệnh gọi score_run với MockProvider mới từng lượt. Không thực thi bài nộp hoặc gọi API. Sau khi chấm, script đối chiếu ID, tính lại hash nguồn và so sánh mã băm rubric và bộ test đã khai báo trong hai gói. Cần dùng gói gốc đáng tin cậy vì script không dựng lại rubric và bộ test từ tài liệu gốc. Thành công trả JSON tổng hợp và exit 0. Đầu vào thiếu, sai liên kết hoặc lỗi chấm làm dừng báo cáo với exit khác 0.

Đề nghị reviewer chạy lại và kiểm tra đủ 100 lượt mỗi phương pháp, đối chiếu bảng trên cùng giới hạn diễn giải.
