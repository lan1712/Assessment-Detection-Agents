# Backend — Authentication, Assignment và Submission PoC, issue #18/#24/#49/#50


PoC local dùng dữ liệu giả; G0 vẫn OPEN. TV2 phụ trách API/modules/middleware/Prisma; TV6 phụ trách worker/queue/integration. Vẫn một backend package, một root lockfile; worker chưa thay đổi. Extension TV2-05 thêm đăng ký Student và logout thu hồi token theo phạm vi người dùng duyệt, chưa thay thế baseline tài liệu seed-only. Issue #49 mở rộng Assignment DRAFT → OPEN và tham gia bằng mã. Schema, config dùng chung và DTO cần TV6/TV5 review trước adoption. Chưa có refresh, API đóng bài hoặc xử lý nộp/chấm bài trong thay đổi #49 này.

## Chuẩn bị lần đầu

Cần Node 24, npm và Docker Desktop đang bật. Hai file REVIEW nằm sẵn trong `apps/backend/prisma/` của repo riêng tư. Chạy lần lượt từ thư mục gốc và dừng nếu có lỗi.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run poc:setup --workspace=apps/backend
npm run poc:redis --workspace=apps/backend
npm run poc:join-secret --workspace=apps/backend
npm run seed --workspace=apps/backend
npm run dev --workspace=apps/backend
```

Setup tạo container `codentity-auth-mysql`, volume `codentity-auth-mysql-data`, MySQL tại **127.0.0.1:3308**, database `w23_auth_poc`. DB demo cũ cổng 3307 không bị thay đổi. Setup bootstrap nguyên SQL chỉ khi DB rỗng; không dùng `db push`, không reset DB có dữ liệu. Chạy setup lại với cùng input giữ dữ liệu hiện tại. Nếu DB/volume/schema khác profile, lệnh dừng để người dùng kiểm tra.

Setup đọc trực tiếp cả hai file trong [prisma/](prisma/README.md). Nếu từng đặt `POC_SCHEMA_DIR`, bỏ biến đó trong PowerShell bằng `Remove-Item Env:POC_SCHEMA_DIR -ErrorAction SilentlyContinue` để dùng mặc định. `validate/generate` chạy rõ ràng trong setup. Không có schema thay thế hoặc migration history được coi là approved. Sau clean install, cần chạy lại setup hoặc `npm run prisma:generate --workspace=apps/backend` với DATABASE_URL local để tạo client.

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

Postman dùng collection **Codentity | Auth & Assignment PoC**, hai folder Auth (4 request) và Assignment (10 request). Theo yêu cầu người dùng, collection đã bỏ variables/scripts: nhập trực tiếp URL và body, copy access_token sang Authorization → Bearer Token. Issue #49 đã thêm request 04–08: Update DRAFT, Replace Test Cases, Replace Rubric, Open, Join. Issue #50 thêm 09 Submit File và 10 My Submission. Thay `DIEN_ID_BAI_TAP` trong URL bằng UUID từ Create, tự dán Bearer Token và nhập mã Join nhận từ Open. Các request có hướng dẫn tiếng Việt và dữ liệu synthetic, không lưu credential. Khi logout thành công, tự xóa JWT ở client.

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

## Issue #49 — Hoàn thiện Assignment cho MVP

Nhánh làm việc: `feature-mvp-tv2-02`. Mở rộng #24, giữ nguyên ba API Create/List/Get và response của chúng. Không tạo bảng, migration, container hoặc dependency mới. Phạm vi người dùng đã yêu cầu: sửa DRAFT, cấu hình test/rubric, mở bài và cho Student tham gia.

### Những phần đã bổ sung

| Method | URL sau `/api/v1/assignments` | Quyền và tác dụng |
|---|---|---|
| PATCH | `/:assignment_id` | Lecturer owner sửa một số field của DRAFT |
| PUT | `/:assignment_id/test-cases` | Lecturer owner thay toàn bộ test công khai/ẩn của DRAFT |
| PUT | `/:assignment_id/rubric` | Lecturer owner thay toàn bộ rubric thang 10 của DRAFT |
| POST | `/:assignment_id/open` | Lecturer owner mở bài đủ điều kiện, nhận mã tham gia một lần |
| POST | `/join` | Student đăng nhập và tham gia bài bằng mã |

URL local đầy đủ, ví dụ: `http://127.0.0.1:3000/api/v1/assignments/ID_BAI_TAP/rubric`. Thay `ID_BAI_TAP` bằng UUID nhận từ Create. Mọi request đều cần JWT trong Authorization → Bearer Token. Các request có JSON body cần Content-Type `application/json`.

### Chuẩn bị và chạy

Với môi trường đã có MySQL/Redis/.env, tại root chạy một lần:

```bash
npm run poc:join-secret --workspace=apps/backend
```

Lệnh thêm `JOIN_CODE_SECRET` ngẫu nhiên vào `.env` local nếu chưa có, giữ khóa cũ khi chạy lại và không in giá trị ra terminal. Khóa này khác JWT_SECRET, dùng HMAC-SHA256 để DB chỉ lưu hash mã tham gia. Đổi JWT_SECRET không làm thay đổi hash Join Code. Không xóa/đổi JOIN_CODE_SECRET khi còn bài OPEN cần tham gia; mất khóa thì mã đã phát không còn tra được. Không gửi khóa trong request/response hoặc commit `.env`.

Sau đó bật hai container và chạy backend như phần “Chạy hằng ngày”. Nếu backend đang chạy, dừng và chạy lại để đọc biến môi trường mới. Thiếu/sai JOIN_CODE_SECRET thì startup dừng; không tự dùng JWT_SECRET thay thế.

### Thử theo luồng Lecturer → Student trong Postman

**1. Login Lecturer, tạo DRAFT bằng API cũ.** Lưu `data.id` và JWT. Khi Create vẫn cần Idempotency-Key UUID. Nếu chưa có deadline, sửa DRAFT ở bước 2.

**2. PATCH metadata của DRAFT.** Chỉ gửi field muốn đổi: `title`, `statement`, `language`, `template_code`, `deadline_at`. Field không gửi giữ nguyên; `deadline_at: null` xóa deadline khi còn DRAFT. Ví dụ dữ liệu tự tạo để thử:

```json
{
  "title": "Bài tập nhân đôi số",
  "statement": "Đọc một số nguyên và in ra gấp đôi.",
  "language": "python",
  "template_code": "# Viết lời giải tại đây\n"
}
```

Thêm `deadline_at` là chuỗi ISO 8601 có múi giờ, đặt sau giờ DB khi định mở bài. Có thể kiểm tra giờ MySQL bằng DBeaver với `SELECT UTC_TIMESTAMP(3);`. API dùng DB clock cho Open/Join; nếu clock Docker lệch máy, deadline theo giờ máy có thể không còn ở tương lai đối với DB.

**3. PUT test-cases.** Body thay toàn bộ bộ test, không phải nối thêm. Thứ tự mảng là thứ tự lưu/chạy; giữ nguyên nội dung, UTF-8 và xuống dòng. Ví dụ synthetic:

```json
{
  "test_cases": [
    { "input_text": "2\n", "expected_output": "4\n", "is_public": true },
    { "input_text": "9\n", "expected_output": "18\n", "is_public": false }
  ]
}
```

Thành công 200, `data.test_cases` chứa bộ test đã lưu. Cho phép mảng rỗng khi còn DRAFT để làm lại cấu hình; Open yêu cầu ít nhất một test. Chỉ lưu text, không thực thi code ở API này. Contract chưa chốt giới hạn riêng số lượng/byte cho từng test; hiện dùng trần JSON 1 MiB của module, cần owner chốt policy trước adoption.

**4. PUT rubric.** Body gồm `criteria`. Từ 1 đến 10 tiêu chí, mỗi điểm >0, tổng đúng 10; `max_score` phải là chuỗi decimal tối đa hai chữ số thập phân, không phải JSON number. API trả điểm chuẩn hai số, ví dụ `"7.00"`.

```json
{
  "criteria": [
    { "criterion_key": "correctness", "label": "Đúng kết quả", "description": "Đối chiếu bộ test", "max_score": "7.00" },
    { "criterion_key": "style", "label": "Trình bày", "description": "Tên biến dễ hiểu", "max_score": "3.00" }
  ]
}
```

`criterion_key` không rỗng, không có khoảng trắng đầu/cuối, tối đa 64 ký tự và không trùng. Bắt buộc có key chính xác `correctness` (chữ thường) để AI Harness dùng điểm correctness deterministic; `Correctness`/`CORRECTNESS` không thay thế được key này. Cột DB hiện tại dùng `utf8mb4_bin`, nên các key khác vẫn phân biệt chữ hoa/thường và dấu. Label không trắng, tối đa 160 ký tự; description tối đa 65.535 byte theo TEXT. Sai rubric trả 422 INVALID_RUBRIC và giữ dữ liệu cũ; tổng 10 được kiểm tra bằng điểm quy đổi thành số nguyên phần trăm, không cộng floating point. Cùng validator được dùng khi PUT rubric và trước Open: DRAFT cũ thiếu `correctness` phải được sửa rubric trước khi mở; không tự sửa dữ liệu hoặc nội dung bài đã OPEN. Việc thay bộ test/rubric diễn ra trong transaction: không để bộ dữ liệu bị xóa dở khi lỗi.

**5. POST open.** Không cần body. Yêu cầu owner, bài đang DRAFT, deadline tương lai theo DB, có ít nhất một test và rubric hợp lệ tổng 10. Thành công 200 trả `data.assignment` ở trạng thái OPEN và `data.join_code` gồm 8 ký tự. Copy mã để Student nhập. Không lấy mã qua GET/List; DB không lưu mã rõ. Open lại trả 409 và không cấp lại mã. Nếu mất response chứa mã, cần báo owner; API rotate mã không thuộc thay đổi này.

Từ OPEN, metadata/test/rubric bị khóa. Open và mọi thao tác sửa DRAFT cùng khóa một assignment row trong transaction, nên request sửa/mở đồng thời không thể sửa nội dung sau khi đã mở.

**6. Login Student rồi POST join.** Dán JWT Student vào Bearer Token, nhập mã vừa nhận vào body:

```json
{ "join_code": "DIEN_MA_8_KY_TU" }
```

Đây là chỗ để tự nhập mã thật, không gửi nguyên placeholder. Mã phải đúng 8 ký tự chữ hoa/số. Thành công 200 trả `data.assignment` và `data.membership_created`. Lần đầu là true, gửi lại trước deadline là false, không tạo member trùng. Tham gia không tạo submission và không mở lại bài. Mã sai, bài không còn OPEN hoặc đã qua deadline đều trả 400 INVALID_JOIN_CODE chung, không trả thông tin dò tìm bài.

Join có giới hạn PoC 20 request/phút theo IP và theo user, tối đa 1.000 bucket mỗi loại trong một process; quá giới hạn trả 429 cùng Retry-After. Không phải limiter phân tán nhiều backend process.

**7. Student gọi List/Get bằng API cũ.** Trước khi tham gia không thấy bài. Sau khi tham gia, List có bài và Get chỉ trả test public; input/output của hidden test được lọc ngay tại query repository. Lecturer owner vẫn thấy đủ test. Student đã tham gia vẫn đọc được bài sau deadline hoặc khi bài đã CLOSED; việc chuyển CLOSED do luồng khác quản lý, chưa thêm scheduler/API đóng bài trong #49.

### Các file chính và luồng xử lý

```text
Request + JWT
  → auth middleware: xác thực, Redis revocation, user active
  → assignment.routes.ts: URL, role, JSON parser, join rate limit
  → assignment.controller.ts: input/status/response
  → assignment.validation.ts: metadata, test, rubric
  → assignment.service.ts: điều phối, tạo mã/HMAC, chuẩn hóa response
  → assignment.repository.ts: Prisma, transaction, row lock, DB clock
  → MySQL
```

`assignment.types.ts` mô tả dữ liệu và lỗi nghiệp vụ nội bộ. `poc-join-secret.mjs` chuẩn bị khóa local; `config/env.ts` kiểm tra cấu hình. `app.ts` vẫn chỉ gắn middleware/router, không chứa nghiệp vụ mới. Code mới tái dùng bảng assignments, test_cases, rubrics, rubric_criteria và assignment_members hiện hữu.

### Kết quả kiểm thử và phần còn chờ

- TDD bước đầu: test HTTP mới thất bại vì endpoint chưa có (404); sau triển khai đã kiểm thử lại toàn bộ backend.
- `npm run test --workspace=apps/backend`: 105 PASS / 0 FAIL, exit 0. HTTP test dùng repository mock synthetic, ghi rõ trong tên test; không coi đây là DB integration.
- `npm run typecheck --workspace=apps/backend` và `npm run build --workspace=apps/backend`: exit 0.
- Smoke qua API build riêng cổng 3116 với MySQL/Redis local thật: 15/15 nhóm kiểm tra đạt, exit 0. Bao gồm quyền owner/role, Open đồng thời, Join đồng thời, race sửa/mở, deadline, public/hidden tests, rubric decimal và hồi quy logout. Chỉ dữ liệu synthetic riêng đã được tạo và dọn; không reset DB. Giữ nguyên 20 bảng/39 CHECK.
- Script smoke ban đầu sai đường dẫn build (`dist/entrypoints` thay vì `dist/src/entrypoints`), sau đó đã sửa harness. Có một kiểm tra giả định collation sai; đã đối chiếu `utf8mb4_bin`, sửa kiểm tra và chạy lại. Deadline trong smoke được tạo theo DB clock sau khi phát hiện clock Docker lệch host. Những lỗi harness này không được tính PASS trước khi chạy lại.
- Typecheck từng báo TS1470 ở test CLI mới vì `import.meta` trong package build CommonJS (exit 2); đã sửa cách tìm file script và typecheck/build lại exit 0.
- `npx --offline ai-devkit lint`: exit 1, ENOTCACHED; không tải/re-init AI DevKit. Log/ghi chú chi tiết giữ local, không đưa credential hoặc tài liệu role pack vào Git.
- Chưa chạy FE E2E hoặc xác nhận kết quả independent review. FE hiện có dev proxy cho Auth; phía FE cần thêm mapping/proxy Assignment khi nối API qua Vite, không tự sửa module web trong task backend này. Các JSON synthetic trong hướng dẫn là ví dụ tự tạo, không phải bản sao fixture nội bộ đã duyệt. Cần TV6/TV5 review policy, DTO, việc yêu cầu tổng 10 ngay khi PUT rubric và JOIN_CODE_SECRET trước adoption; giới hạn test-case còn TBD trong tài liệu candidate. Không đánh dấu G0/G1 qua, đóng issue, merge hoặc deploy từ kết quả local này.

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

Cần tài khoản Student synthetic đã tham gia đề OPEN còn hạn. Seed tài khoản đơn thuần chưa tạo đề OPEN. Luồng Create → cấu hình test/rubric → Open → Join của #71 đã có trên main; làm theo phần #49 phía trên. Hai request dưới dùng cùng Bearer token của Student. Có thể lưu DEPLOYMENT_EPOCH và SUBMISSION_CAPACITY trong `.env` local để dùng lại; không tạo epoch mới mỗi lần khởi động. Không có default capacity ngầm. Bật một biến nhưng thiếu/sai biến còn lại thì startup dừng. Không sửa Redis auth cổng6380 thành queue Redis.

- `POST /api/v1/assignments/{assignment_id}/submissions` nhận `multipart/form-data` với đúng một trường `file` (.cpp hoặc .py đúng ngôn ngữ đề, UTF-8 không BOM, 1–262144 byte). Khi dùng FormData, để trình duyệt tự đặt Content-Type và boundary. Thành công trả 201 và `data` chứa đúng biên nhận: id, assignment_id, student_id, upload_mode, original_filename, accepted_at. Không thêm `status` vào DTO biên nhận.
- `GET /api/v1/assignments/{assignment_id}/submissions/me` trả 200 gồm `data.submission`, `processing_status`, `result`, `sandbox`, `code_metrics`; hoặc 404 SUBMISSION_NOT_FOUND khi chưa tìm thấy. Chỉ đọc bài của chính user, không nhận student_id từ query. Trước PUBLISHED, ba field kết quả là null. POST bị mất phản hồi thì đọc `data.submission.id` ở GET này để đối soát.
- Mỗi Student được nộp một lần cho mỗi đề. Trùng bài trả 409 `DUPLICATE_SUBMISSION`. Nếu POST mất phản hồi hoặc trả 503 `COMMIT_UNKNOWN`, dùng GET để đối soát. Không tự POST lại kể cả khi GET trả 404.
- Transaction ghi bài và hai yêu cầu JUDGE, STATIC ở trạng thái PENDING_DISPATCH. Cần TV6 kiểm tra việc chuyển sang hàng đợi (#51) và TV5 kiểm tra luồng trên trình duyệt (#55). Chưa chạy code nộp.

### Thử bằng Postman và luồng trong code

Collection hiện tại đã có hai request mới trong Assignment, không có variables/scripts:

1. **09 — Submit File (Student)**: thay ID trên URL, dán JWT Student, mở Body → form-data. Key `file` đã chọn type **File**; bấm chọn đúng một file `.py` hoặc `.cpp` trên máy. Không nhập source bằng JSON, không gửi thêm student_id/language và không tự đặt Content-Type.
2. **10 — My Submission (Student)**: cùng ID và JWT, bấm Send để xem trạng thái. Student khác không đọc được bài này. Khi 201 hoặc GET đã xác nhận submission thì không gửi lại để ghi đè; policy hiện tại một bài nộp/Student/assignment.

Mỗi file tối đa 256 KiB; toàn multipart request tối đa 264 KiB kể cả chunked body. Từ chối request nén, nhiều file/text field thừa, BOM, UTF-8 lỗi, NUL, lone CR, filename có path/control hoặc quá 255 Unicode code point. Giữ nguyên LF/CRLF, Unicode normalization và source bytes khi tính SHA-256; không sửa code lỗi cú pháp, không chạy code ở host. C++/Python được lấy từ assignment, không tin field ngôn ngữ do client gửi. Giới hạn body/capacity và policy filename bảo thủ cần TV2/TV6 xác nhận trước adoption.

```text
POST multipart + JWT
 → app.ts gắn nested router Submission
 → submission.routes.ts: auth, Student role, UUID/query, media type/body limit
 → submission.controller.ts: parse multipart, gọi service, trả HTTP/JSON
 → submission.validation.ts: đúng một file, loại/size/UTF-8/hash
 → submission.service.ts: xác định membership, chuẩn bị source, gọi admission
 → submission.repository.ts: T2 lock assignment + membership/user,
      recheck OPEN/language/DB deadline/duplicate/capacity,
      INSERT submission + INSERT hai jobs, COMMIT
 → trả 201 sau commit
```

Repository không gọi Redis hay HTTP trong transaction. Worker nhận durable intents từ bảng jobs: `job_key = STAGE:submission_id:gen1`, generation=1, state=PENDING_DISPATCH, fencing_token=0, execution_epoch lấy từ cấu hình chung. API không claim/dispatch jobs, tăng fence hoặc ghi evidence. **PENDING_DISPATCH không có nghĩa đã enqueue vào BullMQ**; dispatcher/Worker thực tế còn là phần phối hợp #51. Source chỉ lưu trong DB, không ghi file upload ra host.

GET đi qua cùng auth/role rồi đọc snapshot DB ở isolation RepeatableRead. `submission.status.ts` chỉ chiếu các field Student được phép xem. Processing status là ACCEPTED, JUDGING, WAITING_EVIDENCE, ASSESSING, PENDING_REVIEW, PUBLISHED hoặc PROCESSING_ERROR; dùng generation mới nhất, không gửi raw error/diagnostic ra client. Chỉ đọc kết quả OFFICIAL của submission; trước PUBLISHED luôn ẩn điểm/evidence. Khi đã publish hợp lệ, chỉ trả điểm cuối/feedback/summary; nếu Lecturer đã ADJUST thì criterion_scores=null. Không trả AI total gốc, reasoning, similarity, viva hoặc từng hidden test. Đọc published view không thực hiện publish/chấm điểm; test published projection hiện là synthetic unit test, chưa phải E2E với pipeline thật.

### Lỗi và kiểm chứng #50

- 400: multipart/field/query/UUID sai. 401/403: token/role. 404: không phải member hoặc chưa có bài nộp của mình.
- 422 INVALID_FILE_TYPE/INVALID_SOURCE_CONTENT: file sai ngôn ngữ/filename hoặc source không hợp lệ; 413 FILE_TOO_LARGE/REQUEST_TOO_LARGE; 415 sai media type/request nén.
- 409 DUPLICATE_SUBMISSION/ASSIGNMENT_CLOSED/DEADLINE_EXCEEDED/CAPACITY_REACHED. Không ghi đè submission cũ, kể cả hai POST đồng thời.
- 503 SERVICE_UNAVAILABLE hoặc COMMIT_UNKNOWN. Khi mất kết nối ở pha commit, repository chỉ đối soát bằng ID do chính lần nhận đó sinh ra, không retry mù; phản hồi không chứa lỗi DB riêng tư.

Đã đồng bộ main trước khi tiếp tục nhánh `feature-mvp-tv2-03-submission-intake`, tái sử dụng validator/service/admission có sẵn của PR #73. Sửa mismatch DTO của POST/GET và HTTP 422 bằng TDD: test mới từng thất bại trước khi sửa. Đã tách controller để routes chỉ gắn middleware/handler. Không thêm bảng, schema, dependency hoặc queue mới.

- Test backend: 126 PASS / 0 FAIL, exit0; typecheck/build exit0.
- Test MySQL riêng: 7 PASS / 0 FAIL, exit0, trên container dùng một lần cổng3310/schema private được cấp quyền. Xác minh T2 atomic, rollback cả submission/jobs, duplicate/capacity/cutoff race và commit-unknown không retry. Container dùng tmpfs đã xóa, không để lại volume, không đổi DB local3308.
- Smoke API build riêng cổng3117 + MySQL/Redis thật: 6 nhóm đạt, exit0. Có luồng Assignment Open/Join, upload multipart thật, raw bytes/hash, jobs đúng key/epoch, GET DTO, duplicate, capacity và cutoff. Ca poll RUNNING/FAILED là **mô phỏng trạng thái bằng dữ liệu DB synthetic**, không phải Worker thật. Dữ liệu/tiến trình riêng đã dọn.
- `npx --offline ai-devkit lint`: exit1 ENOTCACHED, không re-init hoặc tự tải công cụ. Có lỗi import khi tách controller, đã sửa rồi typecheck/test/build lại thành công.
- Chưa kiểm chứng enqueue/consume BullMQ thật, Judge sandbox hoặc FE E2E/publish thật; cần TV6/TV5 review shared DTO/epoch/fencing/capacity trước nghiệm thu. Giữ #50 OPEN, không tuyên bố G0/G1/MVP PASS và không merge/deploy.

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
