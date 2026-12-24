# Nghiệm thu Cloudflare cho giao diện API v2

Áp dụng cho MVP dùng tài khoản và bài mẫu synthetic. TV5 kiểm tra giao diện. Người quản lý Worker xác nhận cấu hình, bản backend và thực hiện triển khai. Ghi lại SHA đang hoạt động trước khi thay đổi.

## 1. Kiểm tra trước khi chuyển bản

- [ ] Xác nhận SHA của frontend và Worker, URL staging được duyệt, binding DB trỏ tới codentity-staging.
- [ ] Backend đã hỗ trợ cả hai GET đọc lại đề và biên nhận. Nếu thiếu một route, giữ bản đang hoạt động. Đừng dùng tài khoản đăng nhập trên preview chỉ phục vụ file tĩnh.
- [ ] Dùng Node 24, cài theo lockfile tại gốc repo. Chạy kiểm thử frontend từ apps/web bằng `node --test --test-concurrency=1 tests/*.test.mjs`.
- [ ] Kiểm tra **Build command** và biến môi trường của đúng nhánh trên Workers Builds. Với shell Linux, chạy từ gốc repo như sau.

```sh
node --test apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs && \
VITE_AUTH_MODE=api VITE_API_BASE_URL=/ VITE_TV5_V2=1 VITE_STAGE_AUTH=0 npm run build:cloudflare --workspace=apps/web
```

Nếu đã đặt bốn biến trong cấu hình build, có thể bỏ phần gán biến trong lệnh. Xóa mọi giá trị gán trực tiếp `VITE_STAGE_AUTH=1` của luồng Stage cũ. Không đưa bí mật vào biến VITE_.

- [ ] Build v2 phải chặn cấu hình sai. Lệnh `npm run build` thông thường vẫn phục vụ các chế độ khác và không bật kiểm tra này.
- [ ] Xác nhận đầu ra apps/web/dist có index.html, _redirects và assets. Dùng cấu hình Worker apps/backend/staging/wrangler.jsonc cho cả API và SPA cùng origin. Giữ /api/* đi qua Worker. Tránh triển khai riêng dist lên Worker chính.
- [ ] Đối chiếu SHA của bản thực sự phục vụ staging với SHA cần nghiệm thu. Kết quả build PR chưa xác nhận hai API có trên staging.

## 2. Kiểm tra bằng các phiên riêng

Dùng các tài khoản mẫu khác nhau trong từng phiên. Worker chỉ cho phép một phiên hoạt động trên mỗi tài khoản.

- [ ] **Định tuyến** — Đăng nhập, kiểm tra nhãn API v2 · Demo. Tải lại bằng F5 ở trang con Lecturer và Student. Kiểm tra các GET /api/v2 trả JSON, không trả trang HTML của SPA.
- [ ] **Lecturer · #104** — Lưu đề mẫu tổng hai số dạng TEXT với C++ và Python, rubric tổng 10. Đăng xuất rồi đăng nhập lại bằng phiên trình duyệt mới. Mở View details và Review. So sánh nội dung, thứ tự rubric, mã mẫu và dòng được sửa với bản đã lưu qua GET /api/v2/revisions/{revision_id}. Ghi kết quả xem trước CKEditor riêng với lưu HTML.
- [ ] **Giao bài · #107** — Thêm hai Student trước khi giao. Duyệt test Mock, chọn lớp và đặt hạn tương lai. Thử Monaco ở cả hai ngôn ngữ, khóa dòng, Undo, lưu nháp và F5. Với bài nộp, dùng mẫu tổng hai số được Worker chấp nhận. Đánh giá chạy Judge thật riêng.
- [ ] **Biên nhận** — Student A nộp đúng một lần. Ghi nhận mã, thời gian và ngôn ngữ. Sau F5 và View receipt, kiểm tra GET /api/v2/deliveries/{delivery_id}/submissions/me trả đúng ba trường. Chỉ có một POST nộp bài. Student B được giao cùng bài nhưng chưa nộp phải nhận 404 NO_SUBMISSION và không thấy biên nhận của A.
- [ ] **Kết quả · #113** — Kiểm tra điểm chỉ hiện sau PUBLISHED, tách nhận xét công khai và phản hồi AI, giữ kín lý do nội bộ và Viva. Đổi tài khoản và F5. Kiểm tra Network lâu hơn một chu kỳ sau trạng thái cuối (10 giây ở chi tiết, 30 giây ở danh sách). Phân biệt request của bài khác còn chờ.
- [ ] **Lỗi** — Kiểm tra trên môi trường mô phỏng local. 403, NOT_FOUND, NOT_OPEN, API chưa hỗ trợ, HTML thay cho JSON hoặc mất mạng không được phép mở nộp bài. Thử Refresh sau khi phục hồi. Chỉ 404 NO_SUBMISSION với bài còn mở được phép nộp.

## 3. Ghi nhận và quyết định

| SHA FE / Worker | Môi trường | Ca kiểm tra | Kết quả thực tế | Bằng chứng đã che thông tin | Người kiểm tra |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Ghi rõ ca nào dùng JSON mô phỏng và ca nào đã đọc D1. Nếu sai giao diện, mất route, mất biên nhận, lộ dữ liệu hoặc gửi lại POST, dừng nghiệm thu. Báo người quản lý Worker kèm SHA và bước tái hiện để cân nhắc khôi phục bản tương thích trước đó. Không đăng cookie, token, thông tin tài khoản hoặc file HAR thô.
