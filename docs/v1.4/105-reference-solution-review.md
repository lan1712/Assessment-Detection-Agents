# #105 · Kiểm chứng test bằng lời giải chuẩn

Bản đề xuất để rà sau Review 05. Lân đồng ý hướng nghiệp vụ. Các thay đổi D1, Job và API dưới đây đang chờ các chủ phần rà.

## Luồng giảng viên

Một phiên bản đề có một lời giải chuẩn Python hoặc C++. Lời giải có thể dùng để kiểm chứng test cho cả hai ngôn ngữ nộp bài nếu chúng dùng cùng hợp đồng stdin/stdout. Giảng viên sở hữu đề lưu lời giải ở bản nháp, xem các test Gemini đề xuất và bấm **Kiểm chứng**. Mỗi test chạy độc lập trong Native Judge với đúng input và giới hạn tài nguyên của phiên bản đề. So sánh output theo cùng quy tắc mà Judge dùng khi chấm sinh viên.

Test khớp được đánh dấu đã kiểm chứng. Với test lệch, giảng viên thấy đáp án đề xuất và output thực tế để rà lại đề, lời giải hoặc xóa test. Bộ test vẫn cần quyết định duyệt riêng. Kết quả chạy chỉ chứng minh hai output khớp trên input đã thử. Giảng viên chịu trách nhiệm về tính đúng của lời giải chuẩn.

## Quy tắc chấm đã thống nhất cho MVP

- Lời giải của giảng viên dùng để kiểm chứng đầu ra trước khi duyệt test. Khi chấm tính đúng, Judge dùng đáp án của bộ test đã duyệt.
- Sinh viên được chọn thuật toán và cách viết. Hiệu năng được đánh giá theo giới hạn thời gian, bộ nhớ và tiêu chí công bố trong đề. Thời gian chạy bài mẫu không phải ngưỡng chấm.
- AI đánh giá chất lượng mã theo rubric đã công bố. Độ giống với mã hoặc thuật toán của giảng viên không phải tiêu chí cho điểm.
- MVP so đầu ra cho đề có một đáp án xác định trên mỗi input theo quy tắc so sánh của Judge. Đề chấp nhận nhiều đáp án hợp lệ cần bộ kiểm tra điều kiện đúng trước khi mở chấm tự động.

## Thay đổi cần rà

- **Nghĩa · D1 và API.** Đề xuất lưu một lời giải theo revision_id, gồm ngôn ngữ, mã nguồn và phiên bản nội dung. Cho phép lưu hoặc thay thế khi còn nháp. Thay lời giải phải hủy trạng thái verified và selected phụ thuộc vào lời giải cũ trong cùng giao dịch. Sau duyệt, sửa qua revision mới.
- **Tài · Worker.** Đề xuất job VERIFY_TESTS gắn revision_id. Review 05 hiện chỉ cho TEST_GEN gắn revision_id, nên cần rà cả hai ràng buộc của jobs. Mỗi lượt ghi nhận phiên bản lời giải và danh sách test đầu vào. Bỏ kết quả đến muộn sau khi đổi lời giải, xóa test hoặc mất lease. Hai lần bấm cùng yêu cầu chỉ tạo một lượt. Lỗi biên dịch, timeout hoặc Judge mất kết nối phải giữ test chưa kiểm chứng và trả nguyên nhân phù hợp.
- **Đình · UI và DTO.** Đề xuất PUT /revisions/{id}/reference-solution để lưu và POST /revisions/{id}/verify-tests để bắt đầu, trả 202 cùng job_id. Mở rộng GET tests phía giảng viên để phân biệt chưa chạy, đang chạy, khớp, lệch và lỗi. Giữ endpoint approve hiện có và kiểm tra lại điều kiện ở backend. API Student không trả lời giải chuẩn, test ẩn hay stdout nội bộ.

## Nghiệm thu

1. Trên đề synthetic số lớn thứ hai, lời giải chuẩn cho input 5 5 2 trả 5. Đáp án đề xuất 5 đạt, đáp án 2 báo lệch.
2. Đổi lời giải trong lúc chạy. Kết quả lượt cũ không thể đánh dấu test mới là đã kiểm chứng.
3. Kiểm tra lỗi biên dịch, timeout và Judge offline. Giảng viên thấy nguyên nhân, bộ test chưa đủ điều kiện vẫn bị chặn duyệt.
4. Kiểm tra giảng viên khác và Student không đọc được lời giải hoặc output ẩn. Student chỉ chạy thử test công khai đã chọn của phiên bản đã duyệt.
5. Dữ liệu Mock chỉ phục vụ test tích hợp. Trên staging, chỉ kết quả Native Judge thật qua sandbox đã kiểm tra mới có thể xác minh test Gemini. Khi chưa có Judge, giữ bản nháp và cho phép tiếp tục sau.
6. Với cùng đề và bộ test đã duyệt, một bài dùng sắp xếp và một bài dùng phép so sánh đều đạt cùng điểm tính đúng nếu vượt qua toàn bộ test trong giới hạn đã công bố.
