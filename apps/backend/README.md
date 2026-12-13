# Backend — Authentication, Assignment và Submission PoC, issue #18/#24/#50

PoC local dùng dữ liệu giả; G0 vẫn OPEN. TV2 phụ trách API/modules/middleware/Prisma; TV6 phụ trách worker/queue/integration. Vẫn một backend package, một root lockfile; worker chưa thay đổi. Extension TV2-05 thêm đăng ký Student và logout thu hồi token theo phạm vi người dùng duyệt, chưa thay thế baseline tài liệu seed-only. Schema, dependency/config dùng chung và DTO cần TV6/TV5 review trước adoption. Chưa có refresh hoặc lifecycle assignment ngoài Create DRAFT/List/Get.

## Chuẩn bị lần đầu

Cần Node 24, npm, Docker Desktop đang bật và thư mục `TRA_CUU` đã được cấp quyền chứa `schema.prisma` cùng `schema_bootstrap_REVIEW.sql`. Không tải hoặc đưa tài liệu nội bộ lên Git. Tại root repo chạy:

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run poc:setup --workspace=apps/backend -- --source-dir "<đường-dẫn-TRA_CUU-được-cấp-quyền>"
npm run poc:redis --workspace=apps/backend
npm run seed --workspace=apps/backend
npm run dev --workspace=apps/backend
```

Setup tạo container `codentity-auth-mysql`, volume `codentity-auth-mysql-data`, MySQL tại **127.0.0.1:3308**, database `w23_auth_poc`. DB demo cũ cổng 3307 không bị thay đổi. Setup bootstrap nguyên SQL chỉ khi DB rỗng; không dùng `db push`, không reset DB có dữ liệu. Chạy setup lại với cùng input giữ dữ liệu hiện tại. Nếu DB/volume/schema khác profile, lệnh dừng để người dùng kiểm tra.

Một bản schema candidate local được chép vào `prisma/schema.prisma` và bị Git bỏ qua. `validate/generate` chạy rõ ràng trong setup. Không có schema thay thế hoặc migration history được coi là approved. Sau clean install, cần chạy lại setup hoặc `npm run prisma:generate --workspace=apps/backend` với DATABASE_URL local để tạo client.

Setup sinh `apps/backend/.env` local chứa credential ngẫu nhiên. Mở file đó trên máy bạn để xem:

- `POC_SEED_PASSWORD`: mật khẩu thử login, dùng cho cả hai tài khoản synthetic.
- `DATABASE_URL`: thông tin kết nối DBeaver; user `auth_poc`, mật khẩu là đoạn giữa `auth_poc:` và `@127.0.0.1`.
- `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`: cấu hình JWT của riêng môi trường local.

Không sao chép file `.env`, password hash hoặc JWT thật vào commit, screenshot công khai, README hay response fixture. Không có mật khẩu mặc định trong source. Seed tạo `w23_student` (STUDENT) và `w23_lecturer` (LECTURER), băm bcrypt cost 12. Chạy seed lại không tạo trùng, giữ hash khi password không đổi; chỉ cập nhật hai identity PoC và dừng nếu trùng với identity khác. Seed có thể bật lại tài khoản synthetic đã bị tắt trong lúc thử nghiệm.

## Chạy hằng ngày

```powershell
docker start codentity-auth-mysql
docker start codentity-auth-redis
npm run dev --workspace=apps/backend
```

API mặc định ở **http://127.0.0.1:3000**, chỉ bind loopback. Nhấn Ctrl+C để dừng backend. Đứng trong `apps/backend` thì dùng `npm run dev` trực tiếp. MySQL volume giữ dữ liệu khi stop/start container.

## Thử bằng Postman

1. Gửi **POST** `http://127.0.0.1:3000/api/v1/auth/login`, chọn Body → raw → JSON và Content-Type `application/json`:

```json
{
  "username": "w23_student",
  "password": "<giá-trị-POC_SEED_PASSWORD-trong-.env-local>"
}
```

2. Response thành công có `data.access_token`, `token_type=Bearer`, `expires_in=3600` và user không chứa hash. Không lấy nguyên chuỗi placeholder phía trên làm password.
3. Gửi **GET** `http://127.0.0.1:3000/api/v1/auth/me`, chọn Authorization → Bearer Token → dán token vừa nhận. Kết quả trả user hiện tại. Thử lại với `w23_lecturer` để thấy role LECTURER.
4. Thử password sai (401), bỏ token (401), token lỗi/hết hạn (401). Với tài khoản synthetic bị tắt sau login, `/me` trả 403. Khi sửa dữ liệu bằng DBeaver, chỉ sửa hai user PoC của chính bạn.

JWT hết hạn sau 60 phút, không refresh. Mỗi lần login có jti riêng để tách phiên ngay cả khi đăng nhập trong cùng giây. Middleware kiểm token đã thu hồi qua Redis rồi đọc lại active/role từ DB trên mỗi protected request, áp dụng cả Auth Me và Assignment. `/auth/me` cho phép cả hai role; không có endpoint debug/RBAC demo trong API thật.

## Extension TV2-05 — Register và Logout

Chạy `npm run poc:redis --workspace=apps/backend` một lần để tạo Redis riêng `codentity-auth-redis` tại **127.0.0.1:6380**, volume `codentity-auth-redis-data`. Script sinh password ngẫu nhiên và REDIS_URL trong `.env`, dùng AOF appendfsync=always và noeviction, TTL đến exp của token. Không dùng Redis queue TV6 cổng 6379 hoặc sửa DB/schema. Bật cả MySQL và Redis trước khi chạy backend. Thiếu/sai REDIS_URL hoặc Redis không sẵn sàng thì server dừng startup; lỗi Redis lúc chạy thì protected API/logout trả503, không fallback sang RAM hoặc bỏ qua revocation.

`POST /api/v1/auth/register` nhận JSON gồm đúng `username`, `password`, `display_name`, `student_code`. Chỉ tự tạo **STUDENT**, không nhận `role`/`is_active`. Username 3–80 ký tự ASCII chữ/số/_.-, student_code 1–64 chữ/số/_-, display_name không trắng và tối đa160 Unicode code point; password ít nhất12 ký tự và tối đa72 byte UTF-8. Bcrypt cost12, unique DB chống trùng username/student_code và trả409 chung. Thành công201 trả user whitelist, không trả JWT; gọi Login sau đăng ký. Lecturer vẫn được cấp riêng bằng seed. Rate limit Register20/IP/phút là giới hạn PoC một process.

`POST /api/v1/auth/logout` cần Bearer token, không cần body. Thành công200 trả `{"success":true,"data":{"logged_out":true}}`. Chỉ thu hồi token hiện tại; phiên khác của cùng user vẫn hoạt động. Token cũ sau logout gọi Me/Assignment hoặc logout lại nhận401. Không khóa tài khoản bằng is_active=false. Nếu không thể lưu revocation, trả503 và chưa được coi là logout thành công.

Redis chỉ lưu SHA-256 token với namespace auth riêng, không lưu JWT plaintext. Smoke đã xác minh thu hồi còn hiệu lực sau restart Redis/AOF; không tuyên bố chống mất dữ liệu khi volume bị xóa/restore sai hoặc production HA. Không chạy Redis flushall/reset để sửa lỗi; giữ volume. Chưa có logout-all, refresh, verify email hoặc public Lecturer registration. Các policy/DTO mới cần owner review.

Postman dùng collection mới **Codentity | Auth & Assignment PoC**, hai folder Auth và Assignment. Register dùng LOCAL w23_register_password; thành công chuẩn bị credential LOCAL cho Login. Logout chỉ xóa JWT local sau khi server xác nhận. Collection cũ giữ nguyên; không sao chép credential đang lưu trong request cũ.

## Xem DB bằng DBeaver

Tạo kết nối MySQL: host **127.0.0.1**, port **3308**, database **w23_auth_poc**, username **auth_poc**, password lấy từ DATABASE_URL trong `.env` local. Test Connection → Finish, mở Tables → users → Data. Bảng users chứa password_hash đã băm, không có mật khẩu đăng nhập dạng rõ.

Nếu driver báo `Public Key Retrieval is not allowed`, với đúng kết nối demo loopback này có thể đặt Driver properties `allowPublicKeyRetrieval=true`; không áp dụng tùy tiện cho DB bên ngoài. Docker và container cần đang chạy để kết nối. Port 3306 là bên trong container, DBeaver dùng 3308.

## Cấu trúc xử lý API

```text
src/
├── app.ts                         # Gắn middleware chung và router
├── entrypoints/api.ts             # Kết nối Prisma, khởi động server
├── middleware/http.ts             # Request ID, response lỗi, 404/500
└── modules/auth/
    ├── auth.routes.ts             # Khai báo login/me, thứ tự middleware
    ├── auth.controller.ts         # Kiểm tra input HTTP, trả JSON/status
    ├── auth.service.ts            # Kiểm tra mật khẩu/active, tạo JWT
    ├── auth.repository.ts         # Query user qua Prisma/MySQL
    ├── auth.middleware.ts         # Xác thực JWT, RBAC, rate limit/media type
    ├── auth.revocations.ts        # Redis: hash token + TTL thu hồi phiên
    ├── auth.ts                    # Kiểu dữ liệu và whitelist user
    └── seed.ts                    # Logic seed tài khoản synthetic
```

Login đi qua **routes → controller → service → repository → Prisma → MySQL**. Kết quả đi ngược lại để controller trả response. Service không dùng `req/res`; repository không xử lý HTTP hoặc tạo token. `/auth/me` đi qua middleware JWT/RBAC, đọc lại user qua repository rồi controller trả user whitelist.

`app.ts` không chứa query, bcrypt, tạo JWT hoặc handler nghiệp vụ. Parser JSON sau router trong app giữ response lỗi cũ cho request tới endpoint ngoài module auth; parser trong router giữ thứ tự rate-limit/media-type trước parse cho login. Refactor ngày 11/12/2026 giữ nguyên URL/payload/status để collection Postman vẫn dùng được.

## Assignment API PoC — task #24

Sau khi login Lecturer, dùng Bearer JWT với:

- `POST /api/v1/assignments`: tạo DRAFT; cần header `Idempotency-Key` UUID. Body có `title`, `statement`, `language` (`cpp`/`python`); optional `template_code` (mặc định rỗng), `deadline_at` (mặc định null). Không nhận owner hoặc status từ client.
- `GET /api/v1/assignments?page=1&limit=20`: Lecturer chỉ thấy bài mình, Student chỉ thấy membership và không phải DRAFT. Limit tối đa 100.
- `GET /api/v1/assignments/:assignment_id`: chi tiết trong phạm vi quyền, ngoài quyền và không tồn tại đều 404. Student chỉ thấy public tests; owner Lecturer thấy tests của bài mình. Rubric max_score là decimal string.

Key mới tạo bài trả 201; cùng owner/key và payload chuẩn hóa trả lại 200 cùng bài; đổi payload mà giữ key trả 409. Không tự mở bài, tạo membership hoặc chạy code. Sau Create lưu ID response để dùng Get. Body Create tối đa 1 MiB; title tối đa 255 ký tự, statement tối đa 20.000 ký tự và 65.535 byte theo cột TEXT hiện có, template tối đa 262.144 byte cho PoC. Deadline nhận ISO 8601 có múi giờ với độ chính xác tối đa millisecond hoặc null; DRAFT chưa yêu cầu deadline ở tương lai. Các giới hạn PoC/DTO vẫn cần owner review.

Module `src/modules/assignments` tách routes/controller/service/repository và types. Runtime dùng repository Prisma thật trên cùng DB local 3308, không fallback sang mock. Auth test riêng có thể không inject assignment repository; entrypoint API luôn inject cả hai repository. Schema, seed và dependency giữ nguyên.

## Nộp bài cá nhân (#50, bản thử nghiệm chờ review)

Chạy nhanh tại root bằng Node 24 sau khi cài dependency. Bộ test này dùng mock repository và mock thu hồi token.

```powershell
node --import tsx --test apps/backend/tests/unit/submission*.test.ts apps/backend/tests/integration/submission.test.ts
```

Để bật route sau bước chuẩn bị MySQL, Redis và Prisma, đặt cả hai biến trước khi chạy API. Ví dụ dưới đây chỉ dành cho một phiên thử độc lập. Khi ghép với Worker, dùng cùng UUID của đợt triển khai đã thống nhất. Giữ nguyên UUID khi khởi động lại. Chọn giới hạn đã được nhóm xác nhận trong khoảng 1–100 bài mỗi đề. Mốc 100 phù hợp với giới hạn một batch quét, cần TV2/TV6 xác nhận. Khi thiếu cả hai biến, API cũ vẫn chạy và route nộp bài tắt.

```powershell
$env:DEPLOYMENT_EPOCH = [guid]::NewGuid().ToString()
$env:SUBMISSION_CAPACITY = '2'
npm run dev --workspace=apps/backend
```

Cần tài khoản Student synthetic đã tham gia đề OPEN còn hạn. Seed tài khoản đơn thuần chưa tạo đề OPEN. Đợi luồng mở đề và tham gia từ #71 khi chạy cùng FE. Hai request dùng cùng Bearer token của Student.

- `POST /api/v1/assignments/{assignment_id}/submissions` nhận `multipart/form-data` với đúng một trường `file` (.cpp hoặc .py đúng ngôn ngữ đề, UTF-8 không BOM, 1–262144 byte). Khi dùng FormData, để trình duyệt tự đặt Content-Type và boundary. Thành công trả 201 và biên nhận có `data.status = ACCEPTED`.
- `GET /api/v1/assignments/{assignment_id}/submissions/me` trả 200 và biên nhận của chính Student, hoặc 404 khi chưa tìm thấy. ACCEPTED xác nhận đã lưu bài. Trạng thái chấm và điểm thuộc luồng khác.
- Mỗi Student được nộp một lần cho mỗi đề. Trùng bài trả 409 `DUPLICATE_SUBMISSION`. Nếu POST mất phản hồi hoặc trả 503 `COMMIT_UNKNOWN`, dùng GET để đối soát. Không tự POST lại kể cả khi GET trả 404.
- Transaction ghi bài và hai yêu cầu JUDGE, STATIC ở trạng thái PENDING_DISPATCH. Cần TV6 kiểm tra việc chuyển sang hàng đợi (#51) và TV5 kiểm tra luồng trên trình duyệt (#55). Chưa chạy code nộp.

Test MySQL riêng chạy bằng `node --import tsx --test apps/backend/tests/contract/submission.mysql.test.ts` từ root sau khi generate Prisma. Chỉ dùng DB test rỗng đã bootstrap theo schema được cấp quyền, MySQL loopback 127.0.0.1 trên cổng riêng ngoài 3306–3308, tên `submission_test_` kèm 12 ký tự hex thường. Đặt `APP_PROFILE=synthetic` và `SUBMISSION_TEST_URL` trong phiên local. Test tự tạo dữ liệu giả và để lại các bản ghi trong DB dùng một lần. Không dùng DB demo hoặc đưa URL chứa thông tin đăng nhập vào Git.

## Kiểm thử và build

```powershell
npm run test --workspace=apps/backend
npm run typecheck --workspace=apps/backend
npm run build --workspace=apps/backend
npm run start --workspace=apps/backend
```

Test HTTP tự mở cổng loopback ngẫu nhiên và dùng **repository mock synthetic**; seed test cũng là mock store. Smoke đã chạy riêng qua API build + MySQL thật. Kết quả và giới hạn được ghi trong mô tả PR; log và ghi chú kiểm thử chi tiết giữ local. Không có lời khẳng định coverage 100% hoặc production readiness.

Rate limit PoC: 60 lượt login/IP/phút, tối đa 1000 bucket trong một process, không tin X-Forwarded-For. Payload JSON tối đa 8 KiB; password tối đa 72 byte UTF-8 để tránh bcrypt cắt ngầm. Cấu hình fail-closed chỉ cho phép profile synthetic và DB `w23_auth_poc` local cổng 3308. Response có no-store/request ID, lỗi không trả stack hoặc chi tiết DB.

`npm audit` đã báo finding trong dependency của Prisma 6; chưa tự nâng major hoặc nhận adoption chính thức. Không deploy môi trường này. Việc bàn giao reviewer và xử lý dependency/candidate revision còn chờ owner.
