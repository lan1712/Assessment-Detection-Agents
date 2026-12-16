# Backend — Auth, Assignment, Submission và Gradebook/Review PoC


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

Access JWT hết hạn sau 60 phút; phiên refresh tối đa 7 ngày theo phần Refresh bên dưới. Mỗi lần login có jti riêng để tách phiên ngay cả khi đăng nhập trong cùng giây. Middleware kiểm token đã thu hồi và phiên refresh qua Redis rồi đọc lại active/role từ DB trên mỗi protected request, áp dụng cả Auth Me và Assignment. `/auth/me` cho phép cả hai role; không có endpoint debug/RBAC demo trong API thật.

## Extension TV2-05 — Register và Logout

Chạy `npm run poc:redis --workspace=apps/backend` một lần để tạo Redis riêng `codentity-auth-redis` tại **127.0.0.1:6380**, volume `codentity-auth-redis-data`. Script sinh password ngẫu nhiên và REDIS_URL trong `.env`, dùng AOF appendfsync=always và noeviction, TTL đến exp của token. Không dùng Redis queue TV6 cổng 6379 hoặc sửa DB/schema. Bật cả MySQL và Redis trước khi chạy backend. Thiếu/sai REDIS_URL hoặc Redis không sẵn sàng thì server dừng startup; lỗi Redis lúc chạy thì protected API/logout trả503, không fallback sang RAM hoặc bỏ qua revocation.

`POST /api/v1/auth/register` nhận JSON gồm đúng `username`, `password`, `display_name`, `student_code`. Chỉ tự tạo **STUDENT**, không nhận `role`/`is_active`. Username 3–80 ký tự ASCII chữ/số/_.-, student_code 1–64 chữ/số/_-, display_name không trắng và tối đa160 Unicode code point; password ít nhất12 ký tự và tối đa72 byte UTF-8. Bcrypt cost12, unique DB chống trùng username/student_code và trả409 chung. Thành công201 trả user whitelist, không trả JWT; gọi Login sau đăng ký. Lecturer vẫn được cấp riêng bằng seed. Rate limit Register20/IP/phút là giới hạn PoC một process.

`POST /api/v1/auth/logout` cần Bearer token, không cần body. Thành công200 trả `{"success":true,"data":{"logged_out":true}}`. Chỉ thu hồi token hiện tại; phiên khác của cùng user vẫn hoạt động. Token cũ sau logout gọi Me/Assignment hoặc logout lại nhận401. Không khóa tài khoản bằng is_active=false. Nếu không thể lưu revocation, trả503 và chưa được coi là logout thành công.

Redis chỉ lưu SHA-256 token với namespace auth riêng, không lưu JWT plaintext. Smoke trước đây đã xác minh thu hồi còn hiệu lực sau restart Redis/AOF; không tuyên bố chống mất dữ liệu khi volume bị xóa/restore sai hoặc production HA. Không chạy Redis flushall/reset để sửa lỗi; giữ volume. Chưa có logout-all, verify email hoặc public Lecturer registration. Các policy/DTO mới cần owner review.

## Refresh token — phần backend

Phạm vi nhánh `codex/feature-auth-refresh-token` chỉ thay backend. Frontend hiện tại chưa được nối cơ chế này; người phụ trách FE dùng contract dưới đây để triển khai khôi phục phiên khi F5 và gia hạn sau 60 phút.

### API và dữ liệu phiên

- `POST /api/v1/auth/login`: giữ JSON username/password và response access_token/expires_in/user. Khi đăng nhập thành công, backend đặt thêm cookie `codentity_refresh`, thuộc tính HttpOnly, SameSite=Strict, Path=/api/v1/auth. Refresh token không xuất hiện trong JSON.
- `POST /api/v1/auth/refresh`: không cần Bearer, không gửi username/password hoặc refresh token trong body. Trình duyệt/Postman gửi cookie đã nhận; cần header `X-Auth-Request: 1`. Có thể bỏ body hoặc gửi JSON `{}`; không nhận query. Thành công200 trả access_token mới, expires_in=3600 và user, đồng thời đổi cookie refresh.
- `POST /api/v1/auth/logout`: khi có cookie refresh, cần `X-Auth-Request: 1`; thu hồi phiên và xóa cookie, kể cả access token đã hết hạn hoặc không gửi Bearer. Client chỉ có Bearer vẫn dùng đường logout cũ và thu hồi phiên liên quan nếu JWT có sid.
- `GET /api/v1/auth/me`: tiếp tục dùng Bearer access token để lấy user. Sau logout hoặc phát hiện dùng lại refresh token cũ, access token thuộc phiên đó cũng bị từ chối.

Phiên lưu trong Redis auth cổng6380, namespace `codentity:auth:poc:refresh:<sid>`, không có bảng MySQL mới. Mỗi family lưu user_id, hash token hiện tại, hash các token đã sử dụng, trạng thái thu hồi và mốc hết hạn tuyệt đối. Cookie chứa token ngẫu nhiên; Redis chỉ giữ SHA-256. User/role/is_active vẫn đọc từ MySQL khi refresh và khi gọi protected API.

Mặc định phiên tồn tại tối đa604800giây (7ngày) tính từ login. Refresh không kéo dài mốc này; cookie mới chỉ giữ thời gian còn lại. Lua kiểm tra/đổi hash nguyên tử. Nếu dùng lại token đã đổi, cả family bị thu hồi; đăng nhập khác của cùng user vẫn hoạt động. Nếu nhận503 sau sự cố mạng khi rotation, kết quả có thể chưa chắc chắn; không có cơ chế replay refresh token cũ. Đăng nhập lại nếu phiên bị thu hồi trong lúc đối soát.

### Cấu hình local

Không cần thêm secret hoặc migration. Khởi động MySQL, Redis và backend như phần đầu README. Có thể đặt trong `.env` local:

```dotenv
REFRESH_TOKEN_TTL_SECONDS=604800
AUTH_TRUSTED_ORIGINS=http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000
```

TTL phải là số nguyên60–604800giây. Origin là danh sách HTTP loopback chính xác, không wildcard, userinfo, path hoặc host ngoài máy. Nếu FE dùng cổng khác, bổ sung đúng Origin rồi restart backend. Request có Origin không được phép hoặc Sec-Fetch-Site=cross-site bị từ chối403; refresh và cookie logout luôn yêu cầu custom header để chặn form CSRF. Backend chưa bật CORS cho FE gọi trực tiếp khác origin; local nên dùng dev proxy để trình duyệt gọi cùng origin.

Cookie hiện Secure=false vì cấu hình chỉ cho phép HTTP synthetic loopback. Đây chưa phải cấu hình triển khai HTTPS/production; policy cookie, Origin, thời hạn phiên và contract cần TV2/TV6/TV5 review trước adoption.

### Test bằng Postman

1. Dùng cùng host `127.0.0.1` cho mọi request, không đổi qua localhost giữa chừng. Login tài khoản synthetic. Mở Cookies, kiểm tra cookie codentity_refresh được lưu; không chụp/copy token lên tài liệu công khai.
2. Tạo request POST `http://127.0.0.1:3000/api/v1/auth/refresh`, Authorization=No Auth, Body=none, header `X-Auth-Request: 1`. Postman cookie jar tự gửi cookie.
3. Send →200, lấy data.access_token mới gọi GET `/api/v1/auth/me`. Mỗi lần refresh thành công cookie sẽ đổi. Gọi refresh không có cookie →401 REFRESH_INVALID; thiếu custom header hoặc Origin sai →403.
4. Logout bằng POST `/api/v1/auth/logout` với header trên và cookie jar hiện tại; không bắt buộc Bearer. Sau200 cookie bị xóa, refresh →401; access token cũ gọi Me cũng →401.
5. Không cố tình replay cookie cũ khi đang dùng phiên cần giữ: backend thu hồi toàn bộ family khi phát hiện reuse. Lỗi Redis/MySQL trả503 và không tự chuyển sang kho RAM hoặc clear cookie; client giữ trạng thái lỗi để thử lại có kiểm soát.

### Bàn giao cho frontend

FE cần tự thực hiện các bước sau; nhánh này không sửa `apps/web`:

1. Login/Refresh/Logout gọi fetch với `credentials: 'include'` để nhận/gửi cookie HttpOnly. Access token giữ trong bộ nhớ; JavaScript không đọc refresh cookie.
2. Khi tải trang/F5, gọi Refresh trước rồi Me; chờ khôi phục xong mới quyết định chuyển về Login. Lỗi401 thì yêu cầu đăng nhập; lỗi503/mất mạng thì hiển thị lỗi/thử lại, không tự kết luận đã logout.
3. Khi access token gần hết hạn, gọi Refresh rồi dùng token mới. Chỉ có một refresh đang chạy trong mỗi tab; giữa các tab cần đồng bộ (ví dụ Web Locks) để tránh cùng dùng cookie cũ. Không refresh lặp vô hạn khi401.
4. Không gửi lại mù các thao tác có ghi dữ liệu sau mất kết nối. Với Submit/Review, nên refresh trước khi gửi nếu access token sắp hết hạn; nếu chưa rõ kết quả ghi thì đọc API đối soát tương ứng.
5. Logout phải gọi backend và đợi xác nhận thu hồi rồi mới xóa trạng thái UI; lỗi503 chưa được coi là logout thành công.

Ví dụ contract để FE tham khảo (đặt trong code FE của người phụ trách):

```ts
const response = await fetch('/api/v1/auth/refresh', {
  method: 'POST',
  credentials: 'include',
  headers: { 'X-Auth-Request': '1' },
});
// Khi response.ok: lấy (await response.json()).data.access_token.
// Dùng Bearer token này gọi /api/v1/auth/me hoặc API cần xác thực.
```

### Các file backend chính

- `auth.sessions.ts`: interface kho phiên, token ngẫu nhiên/hash, thao tác Redis Lua cho rotation/reuse/logout/TTL.
- `auth.cookies.ts`: đọc/đặt/xóa cookie và kiểm tra Origin/custom header.
- `auth.service.ts`: login tạo phiên, refresh đọc lại user và đổi token, logout thu hồi phiên.
- `auth.controller.ts`, `auth.routes.ts`: HTTP input/response, cookie và endpoint `/refresh`.
- `auth.middleware.ts`: ngoài JWT/revocation, kiểm tra sid còn hoạt động trước protected API.
- `config/env.ts`: kiểm tra TTL và Origin; `entrypoints/api.ts`: inject kho phiên Redis hiện có.

JWT cũ không có sid vẫn đi đường revocation cũ đến hết hạn; cần login lại để nhận refresh cookie. Test HTTP dùng kho phiên mock rõ ràng; contract Redis dùng key test ngẫu nhiên riêng và dọn sau test, không FLUSH/restart Redis. Chạy từ root:

```powershell
node --import tsx --test apps/backend/tests/integration/auth-refresh.test.ts
$env:RUN_REFRESH_REDIS='1'
node --env-file=apps/backend/.env --import tsx --test apps/backend/tests/contract/auth-refresh.redis.test.ts
Remove-Item Env:RUN_REFRESH_REDIS
```

Kiểm chứng local16/12/2026: backend188 PASS/0 FAIL/1 SKIP (189tests); Redis contract6 PASS/0 FAIL; typecheck/build exit0; smoke API đã build với MySQL/Redis thật3 nhóm đạt (access hết hạn → refresh → Me, cookie logout thu hồi family, reuse thu hồi family), exit0. Server/user/key thử đã dọn. Lint AI DevKit offline vẫn exit1 ENOTCACHED. Owner/consumer/independent review còn pending; thay đổi này chỉ gồm backend, FE cần nối contract riêng.

Postman hiện có thêm **Auth → 05 — Refresh Token (Cookie)**, Authorization=No Auth, Body=none, header X-Auth-Request:1. Login/Logout có hướng dẫn tiếng Việt và Logout đã thêm header này; giữ nguyên body/token người dùng đã nhập. Không thêm variables hoặc script tự động.

Postman dùng collection **Codentity | Auth & Assignment PoC**, gồm Auth (4 request), Assignment (8), Submission (2), Gradebook (3) và Review (1). Nhập trực tiếp URL/body và tự dán access_token vào Authorization → Bearer Token. Các request mới không có variables/scripts tự động; cấu hình người dùng đã nhập trong request cũ được giữ nguyên. Issue #49 có Update DRAFT, Replace Test Cases, Replace Rubric, Open, Join; issue #50 có Submit File và My Submission ở nhóm Submission. Thay `DIEN_ID_BAI_TAP` bằng UUID từ Create, tự nhập mã Join nhận từ Open. Mỗi request có hướng dẫn tiếng Việt. Khi logout thành công, tự xóa JWT ở client.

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

Hai request nằm trong nhóm **Submission** của collection; URL và cấu hình đã nhập được giữ nguyên khi tách nhóm:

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


## Issue #54 — Bảng điểm, review và công bố

Nhánh `feature-mvp-tv2-07` thêm phần đọc kết quả và duyệt điểm. API dùng các bảng đã có, không thêm migration, queue hoặc dịch vụ. Việc tạo bằng chứng sandbox/static/similarity và đánh giá AI thuộc Worker; gọi GET hoặc Review không chạy pipeline này.

### Bốn API mới

URL gốc là `http://127.0.0.1:3000`. Các `{...}` dưới đây phải thay bằng UUID thật, không gửi nguyên placeholder.

| Method và đường dẫn sau `/api/v1` | Người dùng | Chức năng |
| --- | --- | --- |
| `GET /assignments/{assignment_id}/gradebook?page=1&limit=20` | Lecturer sở hữu đề | Danh sách bài nộp, điểm OFFICIAL, mức rủi ro và trạng thái công bố; có phân trang |
| `GET /assignments/{assignment_id}/submissions/{submission_id}` | Lecturer sở hữu đề | Chi tiết jobs, sandbox, static, similarity, đánh giá và Viva để duyệt |
| `GET /assignments/{assignment_id}/submissions/{submission_id}/source` | Lecturer sở hữu đề hoặc Student sở hữu bài/còn membership | Đọc mã nguồn đã nộp dưới dạng JSON |
| `POST /assignments/{assignment_id}/submissions/{submission_id}/review` | Lecturer sở hữu đề | Giữ/điều chỉnh điểm, lưu lịch sử và công bố trong cùng transaction |

List nhận `page >= 1`, `limit` từ 1 đến 100, không nhận query khác. Detail/Source/Review không nhận query. Tất cả cần Bearer JWT. Source chỉ đọc mã, không thực thi. Detail chứa nội dung dành riêng giáo viên; frontend không dùng response này để dựng màn hình Student. API không tải hoặc proxy `report_url` từ nhà cung cấp.

### Tự thử trên Postman

1. Bật MySQL/Redis và chạy backend theo phần đầu README. Gradebook/Review không có biến bật riêng. Muốn nộp bài trước đó thì cần cấu hình Submission `DEPLOYMENT_EPOCH` và `SUBMISSION_CAPACITY` như phần #50. Giữ nguyên epoch đã dùng, không sinh lại mỗi lần chạy server.
2. Lecturer tạo DRAFT → cấu hình test/rubric → Open. Student Join → Submit File. Copy `assignment_id` và `submission.id` từ response; ID bài nộp khác ID bài tập.
3. Đăng nhập Lecturer, dán JWT vào ba request nhóm **Gradebook** và request nhóm **Review**. Điền các ID vào URL. Không cần thiết lập biến Postman hoặc script tự lấy token.
4. GET Gradebook để lấy danh sách, GET Detail để xem bài cụ thể. `ai_score`/`evaluation` có thể là null khi Worker chưa ghi đánh giá OFFICIAL hợp lệ. Biên nhận ACCEPTED hoặc hai dòng jobs chưa đủ để review. Không tự tạo điểm bằng cách sửa bảng trong DBeaver để giả làm kết quả Worker.
5. Khi Detail có `evaluation.publication_status=PENDING_REVIEW`, xem nguồn, kết quả, minh chứng và thực hiện xác nhận Viva. Lấy **`evaluation.evaluation_id`** cho JSON Review. `viva_confirmed=true` là xác nhận của giáo viên; API không tự thực hiện vấn đáp thay giáo viên.
6. Gửi một trong hai body dưới đây. Sau 200, Student dùng JWT của mình gọi **Submission → My Submission** để xem điểm đã công bố.

Giữ nguyên điểm AI:

```json
{
  "evaluation_id": "DIEN_EVALUATION_ID_OFFICIAL",
  "decision": "KEEP",
  "viva_confirmed": true
}
```

Điều chỉnh điểm:

```json
{
  "evaluation_id": "DIEN_EVALUATION_ID_OFFICIAL",
  "decision": "ADJUST",
  "final_score": "8.00",
  "reason": "Đã xem minh chứng và xác nhận Viva, điều chỉnh điểm.",
  "viva_confirmed": true
}
```

`final_score` là **chuỗi** decimal 0–10, tối đa hai chữ số thập phân; lý do không trắng, tối đa 1000 ký tự. KEEP không gửi `final_score` hoặc `reason`. Thành công trả `data.evaluation_id`, `ai_score`, `final_score`, `publication_status=PUBLISHED`, `published_at`. Không có API Publish riêng trong thay đổi này: review thành công là công bố luôn, FE cần thể hiện rõ trên nút xác nhận.

### Điểm được ghi ở đâu và Student thấy gì?

`evaluations` giữ điểm AI gốc và điểm cuối; `criterion_scores` giữ các điểm thành phần AI. Khi review, backend ghi một `review_events` cho evaluation, cập nhật `final_score`, `publication_status` và `published_at` trong cùng transaction. Không sửa điểm AI hoặc chia lại điểm thành phần khi ADJUST. Risk cao luôn cần giáo viên xem xét; GET không tự công bố hay thay trạng thái. Các endpoint review hiện đều yêu cầu xác nhận Viva, kể cả KEEP hoặc risk thấp.

Trước PUBLISHED, endpoint Student `/submissions/me` tiếp tục che điểm và bằng chứng. Sau công bố hợp lệ, Student chỉ thấy điểm cuối, feedback và summary được phép; không thấy Viva/đáp án, similarity, raw snapshot hoặc từng hidden test. Với ADJUST, `criterion_scores=null` để tránh hiểu breakdown AI là breakdown của điểm giáo viên điều chỉnh. Đánh giá RESEARCH không được dùng làm điểm OFFICIAL hoặc đem công bố.

### Luồng code và các file quan trọng

```text
FE/Postman + JWT
 → app.ts: gắn router Gradebook/Review
 → *.routes.ts: URL, auth/role, UUID, JSON parser
 → *.controller.ts: kiểm tra input và trả HTTP/JSON
 → *.service.ts: gọi repository, chuyển lỗi thành kết quả an toàn
 → *.repository.ts → Prisma → MySQL
```

- `entrypoints/api.ts`: tạo repository từ PrismaClient và truyền vào app; vẫn dùng cùng backend và kết nối DB hiện tại.
- `modules/gradebook/gradebook.repository.ts`: query bảng điểm/detail/source, giới hạn theo chủ đề/chủ bài nộp; list và detail đọc snapshot nhất quán.
- `modules/gradebook/gradebook.data.ts`: chọn field được phép trả, kiểm tra liên kết bằng chứng/đánh giá OFFICIAL, lấy đúng similarity attempt được chọn; không trả nguyên bản ghi DB.
- `modules/gradebook/gradebook.types.ts` và `gradebook.validation.ts`: DTO và quy tắc UUID/phân trang.
- `modules/reviews/review.repository.ts`: khóa bản ghi, kiểm tra owner/đánh giá/bằng chứng/rubric, lưu audit và publish nguyên tử; đối soát sau lỗi commit thay vì ghi lại mù.
- `modules/reviews/review.controller.ts` và `review.types.ts`: kiểm tra KEEP/ADJUST, điểm/lý do/Viva và định nghĩa dữ liệu vào/ra. Các file routes/service tương ứng giữ đúng vai trò ở sơ đồ trên.
- `tests/integration/gradebook-review.test.ts`: kiểm tra HTTP/quyền/input với repository mock rõ ràng.
- `tests/contract/gradebook.mysql.test.ts` và `tests/fixtures/results-db.ts`: test MySQL dùng dữ liệu tổng hợp do test tự tạo; bằng chứng Worker/AI là **MOCK**, không phải pipeline thật.

### Lỗi, replay và giới hạn

400 là UUID/query/JSON/decision/Viva/lý do không hợp lệ; 422 `INVALID_SCORE` là điểm sai định dạng/giới hạn; 413 body quá 8 KiB; 401/403 là token/role; 404 là tài nguyên không tồn tại hoặc không thuộc mình. 409 `REVIEW_CONFLICT`/`REVIEW_REQUIRED` là evaluation cũ/RESEARCH, quyết định khác sau công bố hoặc bằng chứng chưa phù hợp. Lỗi lưu trữ trả 503 an toàn, không trả SQL/stack/credential.

Gửi lại cùng evaluation, người duyệt và nội dung quyết định đã thành công trả 200, không thêm audit. Quyết định khác sau publish trả 409. Hai review đồng thời chỉ một quyết định thắng. Nếu nhận 503 `COMMIT_UNKNOWN`, đọc Detail và `evaluation.review_event` để đối soát trước; không đổi body rồi gửi liên tục.

Job DTO hiện trả `can_retry=false`, `retry_block_reason=RETRY_POLICY_PENDING`: chưa triển khai retry/recheck hoặc chốt policy với TV6. Không thêm API jobs, Worker, AI hay sandbox. Shared DTO và luồng FE cần owner/consumer review trước adoption; chưa có independent review hoặc FE/Worker E2E, không tuyên bố G0/G1 đã qua.

Kiểm chứng local ngày 15/12/2026:

- Backend unit/HTTP: **142 PASS, 0 FAIL**; typecheck và build exit0. Ca validation đã có RED trước khi sửa.
- Contract MySQL trên DB/container dùng một lần cổng3311: **12 PASS, 0 FAIL**, exit0; gồm atomic rollback, review đồng thời, replay, commit-unknown, evidence/RESEARCH và quyền Student. Container tmpfs đã dọn; test này không dùng DB demo3308.
- Smoke qua API đã build + MySQL3308/Redis6380 thật: **6 nhóm đạt**, exit0; KEEP/ADJUST, audit, replay, review đồng thời và Student trước/sau publish. Bằng chứng đánh giá là MOCK synthetic; dữ liệu thử và server riêng đã dọn.
- `npx --offline ai-devkit lint`: exit1 `ENOTCACHED`; không tải/re-init công cụ để vượt lỗi.

Chạy contract test từ root bằng `node --import tsx --test apps/backend/tests/contract/gradebook.mysql.test.ts`. Cần DB test rỗng, đã bootstrap schema được cấp quyền, loopback trên cổng riêng ngoài3306–3308, tên `gradebook_test_` kèm 12 ký tự hex thường; đặt `APP_PROFILE=synthetic` và `RESULTS_TEST_URL` trong phiên local. Test tạo dữ liệu tổng hợp và để lại trong DB dùng một lần; không trỏ vào DB đang dùng hoặc commit URL có mật khẩu. Log kiểm chứng chi tiết giữ local.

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
