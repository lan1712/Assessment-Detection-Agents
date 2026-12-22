# #102 · Đối chiếu staging, nâng cấp và phục hồi

Ngày 21/12/2026 · Mốc đối chiếu `main` tại `5eb27a6` (#116). Phạm vi xác thực synthetic và định tuyến SPA. Chưa nghiệm thu AC01. Web58 dùng môi trường riêng. Không dùng kết quả Web58 làm bằng chứng chấm trực tuyến.

## Kết quả quan sát

| Môi trường | Cách kiểm tra | Kết quả |
|---|---|---|
| Workers | Xem deployment và binding của `assessment-detection-agents` | Phiên bản `ee3369e6-d8ab-4e39-9241-ddca5b020291` phục vụ 100%, binding `DB` trỏ `codentity-staging`, chưa có Cron. |
| D1 staging | Đọc danh sách bảng ứng dụng | Chỉ có `demo_slots`, `demo_users`, `demo_sessions`. Chưa chạy migration hoặc sao lưu từ xa. |
| SPA staging | So sánh hai tệp JS và một tệp CSS với build API từ #116 | Khớp từng byte. Chưa xác minh được commit của backend bằng metadata triển khai. |
| HTTP staging | GET ẩn danh ở `/login`, `/student/assignments`, `/lecturer/gradebook` | 200 HTML. GET `/api/v1/auth/me` và `/api/v1/not-found` trả 401 JSON. |
| Edge trên staging | Chủ tài khoản tự đăng nhập, Playwright kiểm tra hai vai trò | Lecturer và Student đều login và me 200. F5 tại Gradebook hoặc Assignments giữ đúng tài khoản, vai trò và đường dẫn, refresh 200. Gọi sai vai trò trả 403. Logout 200, token cũ trả 401. |
| Preview #117 và #118 | GET ẩn danh, đối chiếu cấu hình preview và dry-run | Login 200 HTML, `/api/v1/auth/me` 404 HTML của dịch vụ tĩnh. Không có binding D1 trong cấu hình preview. Chưa đo thao tác ghi từ preview. |
| Trình duyệt với Miniflare trên máy phát triển | Build web kết nối Worker staging và D1 mô phỏng | Đăng ký Student 201, từng vai trò đăng nhập hai lần ở hai phiên trình duyệt mới, F5 và đăng xuất thành công, ID giữ nguyên. |
| SQLite và Miniflare | [Nhật ký bốn lệnh](verification.txt) | Từ 3 lên 24 bảng. Chèn lỗi tạo bảng trùng ở cuối batch giữ nguyên 3 bảng. SQLite mở lại được bản sao 3 bảng, dữ liệu xác thực giữ nguyên, kiểm tra toàn vẹn và khóa ngoại đạt. |

Lần đầu Playwright chờ mẫu URL sau đăng nhập Lecturer quá thời gian. Khi chờ nút Log out rồi kiểm tra trực tiếp đường dẫn sau F5, cả hai lượt đạt. Chưa kiểm tra đăng ký mới và đăng nhập lại trên trình duyệt mới ở staging trong đợt này. Chưa có người thứ hai tái chạy từ máy sạch.

## Tái kiểm tra độc lập

Dùng Node 24 (đã thử 24.14.1), bản checkout sạch có lockfile. Chạy từ gốc repo trên PowerShell và dừng khi lệnh trả mã khác 0. Không nhập khóa khi build.

~~~powershell
git rev-parse HEAD
node --version
npm ci --workspace=apps/web --ignore-scripts --no-audit --no-fund
node --test apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs
$env:VITE_AUTH_MODE = "api"
$env:VITE_API_BASE_URL = "/"
$env:VITE_STAGE_AUTH = "1"
npm run build --workspace=apps/web
npx wrangler@4.176.0 deploy --config apps/backend/staging/wrangler.jsonc --dry-run
npx wrangler@4.176.0 deploy --config apps/web/wrangler.preview.jsonc --dry-run
~~~

Bản kiểm tra ban đầu lỗi TS2345 khi dùng TypeScript 5.9.3 ngoài lockfile. Sau npm ci với TypeScript 7.0.2, 9/9 test, build và hai dry-run đều có mã thoát 0. Kiểm tra riêng bốn lệnh trong [README](README.md) từ thư mục Review 05. Lệnh verify-upgrade cần cây thư mục repo để so sánh schema gốc.

1. Mở [staging](https://assessment-detection-agents.lanpham0961.workers.dev/login) trong cửa sổ riêng. Dùng slot Student synthetic chưa đăng ký được cấp riêng cho bài thử đăng ký. Nếu thiếu slot, ghi BLOCKED. Không tạo lại hoặc đặt lại tài khoản đã có.
2. Dùng lần lượt Student và Lecturer. Mỗi lần đăng nhập thay phiên cũ của tài khoản đó. Tải lại đường dẫn sâu tương ứng. Xác nhận đúng danh tính và vai trò sau khi tải lại.
3. Kiểm tra sai quyền bằng yêu cầu cùng origin, phiên hợp lệ và body rỗng dạng JSON. Student POST `/api/v1/assignments`, Lecturer POST `/api/v1/assignments/join`. Cả hai phải nhận 403. Không tạo dữ liệu nghiệp vụ.
4. Đăng xuất, xác nhận phiên cũ bị từ chối. Đóng cửa sổ, mở lại, đăng nhập bằng cùng tài khoản và đối chiếu ID tại máy. Chỉ báo có khớp hay không.
5. Đối chiếu preview không có binding DB và không chuyển yêu cầu xác thực sang staging. Không nhập khóa trên preview. Ghi phiên bản, thời gian, lệnh, mã thoát, HTTP status và bước bị chặn vào #102. Không đính kèm HAR, cookie, header, ảnh chứa khóa hay dữ liệu tài khoản.

## Kế hoạch migration và khôi phục, chờ duyệt riêng

1. TV2, TV6 và bên sử dụng rà chênh lệch schema, DTO, quyền và phương án phục hồi. Chốt cửa sổ bảo trì, người thao tác, người kiểm tra và thời điểm ngừng ghi. Kiểm tra đúng Worker, DB và 3 bảng khớp `00-staging.sql`. Nếu khác, dừng.
2. Sau khi được phép, ngừng ghi, ghi lại phiên bản Worker, giờ UTC và bookmark [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). Tạo [bản xuất SQL riêng](https://developers.cloudflare.com/d1/best-practices/import-export-data/), kiểm tra checksum và hạn lưu, mã hóa, giới hạn người đọc. Không đưa bản xuất vào Git, log hoặc PR. Thử nhập vào DB kiểm tra cô lập, đối chiếu schema, số dòng và khóa ngoại trước khi nâng cấp.
3. Chuẩn bị migration có phiên bản riêng lấy phần bổ sung 01 rồi 02. Chạy thử trong một batch trên bản sao, kiểm tra giới hạn D1 và mô phỏng lỗi cuối batch. Không chạy lại 00 hoặc schema.sql trên DB đã có dữ liệu. Không chạy 03/04/05 như migration. Không bật Cron trong bước này.
4. Chỉ sau quyết định triển khai riêng mới áp dụng đúng migration đã kiểm thử một lần. Kiểm tra 24 bảng ứng dụng, view, trigger, chỉ mục, khóa ngoại, số dòng xác thực và F5 với hai vai trò trước khi mở ghi.
5. Nếu có lỗi, giữ trạng thái ngừng ghi, so sánh với mốc trước nâng cấp và kiểm tra rollback của batch. Quay lại phiên bản Worker tương thích nếu cần. Khôi phục Worker không tự khôi phục D1. Thử phục hồi trên bản sao trước. Time Travel trên DB đang dùng có thể làm mất các thay đổi sau mốc phục hồi và khôi phục cả phiên cũ. Cần quyết định riêng về dữ liệu phát sinh, phê duyệt khôi phục và vô hiệu hóa phiên cũ trước khi mở ghi. Không xóa hoặc khởi tạo lại DB để xử lý lỗi.
