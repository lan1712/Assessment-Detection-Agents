# R09 — Quy ước hiển thị tương đồng trong nhóm 1.2

Lấy mô tả nghiệp vụ của Hiền làm cơ sở. Nhóm 1.1 xử lý quét, nhóm 1.2 quyết định cách hiển thị. Mẫu ZIP chỉ minh họa hai bài khớp 86,5% theo hai chiều. Mock-R09.json là dữ liệu synthetic mới cho nhóm 1.2 phát triển độc lập. Không phải bằng chứng tích hợp dịch vụ thật.

## Kết quả mong đợi với bốn bài Python cùng đợt

| Đang xem | Gradebook | Similarity & Viva theo thứ tự |
|---|---|---|
| A | C 70% | C 70%, B 68%, D 30% |
| B | A 68% | A 68%, D 61%, C 45% |
| C | A 70% | A 70%, D 55%, B 45% |
| D | B 61% | B 61%, C 55%, A 30% |

Danh sách cả lớp hiển thị 6 cặp. Một cặp có thể xuất hiện ở cả hai trang chi tiết. Ví dụ A–C xuất hiện khi mở A và khi mở C. Không tính thành hai cặp trong thống kê chung.

## Phân công và quy tắc
1. Tài (TV6) xử lý dữ liệu tại adapter. Tách theo lần giao, nhóm ngôn ngữ và scan. Với kết quả theo bài, chỉ tạo liên kết từ submission_id tới matched_with_submission_id nếu cả hai hợp lệ, khác nhau và cùng nhóm. Giữ nguyên bằng chứng gốc. Không suy từ A–B và A–C ra B–C.
2. Nghĩa (TV2) chỉ trả dữ liệu cho giảng viên có quyền. Dùng cặp ID theo thứ tự chuẩn để gom hai bản ghi đối ứng trong cùng scan. Khi đảo vị trí mã, đổi cả vùng dòng. Nếu hai chiều cho điểm khác nhau thì giữ riêng số liệu có hướng, không tự lấy trung bình hay ghi đè. Đánh dấu dữ liệu chưa đủ cho so sánh đối xứng.
3. Đình (TV5) dùng max_similarity hợp lệ của từng bài cho Gradebook. Nếu có danh sách đầy đủ thì đối chiếu với mức tối đa. Sắp xếp tỷ lệ giảm dần, cùng tỷ lệ thì theo ID. Khi mở bài, đặt bài đang xem bên trái. Thiếu vùng dòng phía nào thì không tô phía đó. Chỉ dùng liên kết báo cáo được cấp quyền.
4. Lân (TV3) lấy risk_level do provider trả theo bài. Không tự đặt ngưỡng từ tỷ lệ. Không suy ra câu hỏi Viva từ vùng dòng chưa được xác minh. Mock này chỉ thử giao diện cặp, không cấp bằng chứng để chấm hoặc công bố.
5. Vũ (TV4) thử responses_by_submission, partial_example_A và singleton_example. Thử cả hai thứ tự trái/phải và một bài khác ngôn ngữ. Đối chiếu đủ sáu cặp của bộ mock và không lộ bài của bạn khác cho sinh viên.

## Trạng thái hiển thị
- AVAILABLE khi đủ dữ liệu từng cặp cho bài đang xem. Với bộ mẫu đầy đủ n bài cùng nhóm, mỗi bài có n−1 đối tác và cả nhóm có n(n−1)/2 cặp.
- PARTIAL nếu chỉ có một phần, ví dụ A chỉ có C. Hiển thị cặp đã biết và nhãn “Chỉ có một phần kết quả”. Không điền 0% cho phần thiếu.
- WAITING khi đang quét. UNAVAILABLE nếu không có dữ liệu dùng được hoặc chỉ có một bài. Không tự gán low, không dùng bài lớp khác để ghép đủ số lượng.
- Chỉ trạng thái của danh sách cặp thay đổi. Chính sách chấm và công bố tiếp tục yêu cầu bằng chứng hợp lệ theo từng bài.

## Review 03 · Trường reason nội bộ
UNAVAILABLE cần reason NO_PEER hoặc PROVIDER_ERROR và danh sách pairs rỗng. Adapter xác định NO_PEER từ đúng một bài trong snapshot theo batch và ngôn ngữ. Không suy từ danh sách rỗng. Trường reason thuộc API nội bộ, không thay đổi hợp đồng đầu vào của nhóm 1.1. Không lấy risk thấp khi thiếu dữ liệu.
