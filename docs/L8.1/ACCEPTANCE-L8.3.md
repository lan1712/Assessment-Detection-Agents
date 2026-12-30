# L8.3 · Nghiệm thu trước commit

**Đạt với đề mẫu tính tổng trên môi trường cục bộ.** Nhánh `design/tv5-l8-authoring`, HEAD `7387266` cùng thay đổi L8 chưa commit. Chưa nghiệm thu triển khai thật hay đề tự soạn bất kỳ.

## Phát hiện và quyết định

- **P0 cho đề tự soạn · L8-BE-01**. `apps/backend/staging/teaching.mjs:209–219` chỉ xác minh Manual cho hai dạng mẫu. Kiểm thử tích hợp xác nhận test đề nhân vẫn chưa được xác minh và duyệt trả INVALID_TEST_SET. Không mở chức năng tự xác minh trên client. Xem [backlog](../../apps/web/L8-BACKLOG.md).
- **P2 · Nhãn tiến độ Gradebook**. `apps/web/src/features/lecturer/gradebook/V2Gradebook.tsx:411–413` hiển thị Grading progress nhưng tính số bài công bố trên số bài đã nhận. Khi một bài đã có điểm đề xuất, thanh vẫn trống vì chưa công bố. Đề xuất đổi nhãn sang tiến độ công bố ở cả EN và VI. Không thay công thức lúc nghiệm thu.
- **Theo dõi hiệu năng**. Ghi nhận bốn GET submissions/me trả 404 NO_SUBMISSION trước lần nộp đầu tiên trong kịch bản đi qua Dashboard, điều hướng toàn trang tới danh sách, vào bài và xác nhận nộp. Đây là kết quả hợp lệ. Chưa kết luận request thừa. Đo riêng điều hướng SPA trước khi cân nhắc dùng lại trạng thái. Giữ lần kiểm tra trước POST tại `V2Submission.tsx:369`.
- Có thể chuẩn bị commit frontend riêng. Chưa thể tuyên bố hỗ trợ trọn vẹn đề tùy chỉnh, chạy mã thật hoặc kiểm soát phiên bản nguyên tử khi duyệt.

## Bằng chứng cùng một lượt giao bài

Playwright chạy Chrome trên bản build SPA. Mô phỏng phiên đăng nhập bằng tài khoản tổng hợp, chuyển request nghiệp vụ v2 tới Worker cục bộ qua Request và Response, SQLite trong bộ nhớ. Lớp có hai thành viên. Mỗi vai trò có ngữ cảnh trình duyệt riêng.

| Kiểm tra | Kết quả |
|---|---|
| Tạo đề, lưu rubric, thêm hai Manual gồm một công khai và một ẩn, duyệt rồi giao lớp | Một POST tạo phiên bản, hai POST thêm test, một POST duyệt, một POST giao. Liên kết Gradebook chứa đúng class và delivery. |
| Quyền | Sinh viên ngoài lớp đọc đề nhận 404. Sinh viên đọc Gradebook nhận 403, giảng viên khác nhận 404. |
| Nhận bài | API và UI sinh viên chỉ có ví dụ công khai. Gradebook ban đầu rỗng. |
| Nộp C++ mẫu A | Một POST nộp. Mã biên nhận khớp submission_id của đúng sinh viên trong Gradebook. Thành viên chưa nộp không có biên nhận. |
| Grade Now | Hộp thoại báo 1/2. Hủy không gửi POST. Xác nhận một lần tạo một batch. Chạy scheduled cục bộ với simulator so sánh chuỗi, tải lại Gradebook, trạng thái từ SUBMITTED sang PENDING_REVIEW. |
| Điểm | Giảng viên thấy điểm đề xuất 10 và No peer. API kết quả sinh viên chỉ trả status. Không thực hiện công bố trong luồng này. |

## Lệnh và giới hạn

- `npm.cmd run typecheck`, `npm.cmd run build:cloudflare-production` với thư mục tạm và `git diff --check` trả 0. Vite cảnh báo chunk lớn hơn 500 kB.
- `node --test --test-concurrency=1 tests/*.test.mjs` trả 0, 715/715. Bộ tích hợp readback và các test staging readback, manual-verification, publication, v14, gemini105, gemini-regional với REVIEW05_DIR cục bộ trả 0, 44/44.
- `npx.cmd --offline --yes ai-devkit@latest lint` trả 0, 7 kiểm tra cấu trúc tài liệu. Web không có script lint riêng.
- `node l834.cjs l83` trong thư mục tạm trả 0. Lần thử đầu không khởi tạo phiên đăng nhập trước khi mở trang tạo đề, timeout và lỗi hàm ghi chẩn đoán. Sau khi sửa kịch bản đăng nhập, toàn bộ chuỗi đạt. Không lưu script tạm vào repo.
- Không gọi Gemini, Native Judge, dịch vụ bên ngoài hoặc triển khai thật. Không kiểm tra cookie thật, thiết bị di động vật lý hay đồng bộ tự động sau chấm khi giữ nguyên trang.
