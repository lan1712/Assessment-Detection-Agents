# L8 · Tạo đề và kiểm thử

## L8-BE-01 · P0 · Xác minh test Manual cho đề tự soạn

**Cần thống nhất với TV2/TV6.** Trong `apps/backend/staging/teaching.mjs`, hàm `manualCase` chỉ tự kiểm tra hai dạng đề mẫu tính tổng và tìm số lớn hơn. Với đề tự soạn khác, Worker trả `verified: false` dù giảng viên đã nhập cả đầu vào và đáp án. PATCH và POST verify chỉ nhận GEMINI. Không có cách xác minh lại cùng test MANUAL. Nếu không có test công khai đã xác minh thì không thể duyệt.

**Cách tái hiện**

Tạo đề tùy chỉnh, lưu phiên bản, thêm một test Manual có đủ Input và Expected output rồi chọn Visible. Kiểm tra lại sau khi tải trang. Test vẫn có trạng thái Unverified. Giao diện L8 cảnh báo trước khi khóa đề, báo trạng thái sau khi lưu, không cho chọn test đó và không tự tạo test khác.

Đề xuất cho giảng viên xác nhận đáp án của test Manual đã lưu. Thống nhất với backend về quyền, kiểm tra phiên bản, lưu người và thời điểm xác nhận, phân biệt xác nhận của giảng viên với kiểm chứng tự động. Khi sửa phải hủy xác minh và bỏ chọn. Cần cập nhật đồng bộ điều kiện duyệt và đọc lại. Chưa bật Save & Verify, không giả lập trạng thái ở frontend.

Nghiệm thu sau khi API được duyệt và triển khai

- Đề tự soạn có thể được duyệt với ít nhất một test PUBLIC đã xác minh hợp lệ. Người không có quyền không thể xác minh.
- F5 giữ trạng thái thật. Xung đột không ghi đè dữ liệu. Test chưa xác minh, thiếu đáp án hoặc bị sửa sau xác minh không được duyệt.
- Phạm vi đối chiếu gồm `apps/backend/staging/teaching.mjs`, `apps/web/src/shared/api/v2/` và `apps/web/src/features/lecturer/assignments/v2/`.

## L8-BE-02 · P1 · Dữ liệu Gemini trống

Thống nhất ngữ nghĩa output trống và kiểm tra phản hồi trong gemini105.mjs. Hiện chuỗi toàn khoảng trắng có thể qua kiểm tra kiểu. Không tự suy diễn output, bảo toàn xuống dòng và khoảng trắng của dữ liệu hợp lệ.

## L8-BE-03 · P1 · Chốt phiên bản khi duyệt và xóa

API approve gửi test_ids và DELETE không gửi version. Frontend đọc lại bộ test ngay trước khi duyệt và chặn gửi lại khi chưa xác nhận được kết quả. Vẫn có thể xảy ra thay đổi giữa GET và POST. Đề nghị backend kiểm tra phiên bản nguyên tử nếu cần chống ghi đè giữa các thẻ.

## L8-BE-04 · P1 · Khả năng nộp bài trên staging

Làm rõ khả năng nộp và chấm với đề tùy chỉnh. Approved chỉ phản ánh bộ test. Simulator có thể giới hạn đề và mã nộp ở mẫu tính tổng.

## L8-FE-01 · P2 · Kiểm tra tải trình soạn thảo trên thiết bị thật

CKEditor và Monaco được tải theo màn hình. Vite vẫn cảnh báo chunk vượt 500 kB. Đo thời gian từ khi mở Tạo bài tập đến khi có thể nhập đề và sửa mã trên mạng chậm, kiểm tra bộ nhớ khi bật hai ngôn ngữ và thao tác với bàn phím ảo. Giữ hai vùng soạn thảo trên trang và khả năng phục hồi bản nháp khi tối ưu.
