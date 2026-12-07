# Assessment Detection Agents

Backend cho Google login, logout, session và quản lý bài tập (đề, test case, rubric). Tham khảo cách tổ chức của `code-arena`; backend chạy bằng Hono trên Node.js, dữ liệu dùng PostgreSQL + Drizzle. Chưa triển khai nộp bài, chấm bài hoặc AI.

## Cài đặt

Yêu cầu Node.js >= 22.13 và Docker Desktop đang chạy.

```powershell
npm install
Copy-Item apps/api/.env.example apps/api/.env
npm run db:up
npm run db:migrate
npm run dev
```

Mở http://localhost:3000 để thử login/logout. API có trang HTML tối giản; chưa có ứng dụng React.

PostgreSQL local dùng cổng **5434** để tránh trùng `code-arena` (5433). Thông tin database trong Compose chỉ dùng cho phát triển local. `npm run db:down` dừng database, giữ volume dữ liệu.

## Google OAuth

1. Tạo OAuth client kiểu **Web application** trong Google Cloud Console, cấu hình consent screen và test users.
2. Thêm redirect URI: `http://localhost:3000/api/auth/google/callback`.
3. Điền `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` trong `apps/api/.env`.
4. Điền `BOOTSTRAP_TEACHER_EMAIL` nếu cần một tài khoản giáo viên; tài khoản khác mặc định là `student`.
5. Khi deploy, đặt `APP_URL` là origin HTTPS của backend và thêm URI callback tương ứng trên Google.

Không commit `.env`. Không cần OAuth credentials để chạy unit tests; login thật cần credentials hợp lệ.

## API

Swagger UI: http://localhost:3000/api/docs. OpenAPI 3.1 JSON: http://localhost:3000/api/openapi.json.

Trang Swagger mô tả cả 11 thao tác API hiện có, response schema, mã lỗi và xác thực bằng cookie `assessment_session`. Mở `/api/auth/google` trong trình duyệt để đăng nhập, sau đó quay lại Swagger cùng origin để dùng **Try it out** cho `/api/auth/me` và `/api/auth/logout`. Cookie HttpOnly được trình duyệt gửi tự động; nút **Authorize** không thể tự thiết lập cookie này. Luồng Google OAuth cần điều hướng trình duyệt, không chạy trực tiếp bằng **Try it out**.

Swagger UI tải JavaScript/CSS từ jsDelivr (phiên bản cố định); trình duyệt cần truy cập được CDN. Đặc tả JSON không phụ thuộc CDN. Khi thêm hoặc sửa endpoint, cập nhật `apps/api/src/openapi.ts`; schema `User` được sinh từ Zod schema dùng chung.

| Method | Endpoint | Hành vi |
| --- | --- | --- |
| GET | `/api/health` | Liveness, không truy vấn DB |
| GET | `/api/ready` | Kiểm tra kết nối DB, trả 503 nếu lỗi |
| GET | `/api/auth/google` | Bắt đầu đăng nhập Google bằng state + PKCE |
| GET | `/api/auth/google/callback` | Đổi code lấy token, đọc profile Google đã xác minh email, tạo session |
| GET | `/api/auth/me` | Trả thông tin người dùng hiện tại; 401 nếu chưa đăng nhập |
| POST | `/api/auth/logout` | Thu hồi session và xóa cookie; gọi nhiều lần được |
| POST | `/api/assignments` | Giáo viên tạo bài tập, test case và rubric |
| GET | `/api/assignments` | Danh sách bài tập theo quyền, có phân trang |
| GET | `/api/assignments/:id` | Chi tiết; sinh viên chỉ nhận test mẫu |
| PATCH | `/api/assignments/:id` | Chủ bài sửa trường được gửi |
| DELETE | `/api/assignments/:id` | Chủ bài xóa bài và cascade test/rubric |

Xem [hướng dẫn luồng assignments](docs/ai/implementation/assignments-guide.md) để hiểu route → service → repository → database. [Body JSON mẫu](docs/examples/assignment-create.json) dùng để thử POST bằng Postman; cần cookie của teacher. Ba bảng mới được tạo bằng `npm run db:migrate`. Chưa có submissions nên chưa áp dụng khóa sửa/xóa bài sau khi có bài nộp.

Cookie `assessment_session`: HttpOnly, SameSite=Lax, Secure khi dùng HTTPS; thời hạn cố định 7 ngày. PostgreSQL chỉ lưu SHA-256 của token. Session hết hạn bị từ chối khi truy vấn. Source base chưa có tác vụ dọn session hết hạn.

Request thay đổi dữ liệu bị từ chối khi Origin không khớp `APP_URL` hoặc `Sec-Fetch-Site` là `cross-site`. Mặc định frontend và API dùng cùng origin; chưa bật CORS cho frontend khác origin.

`loadUser(auth)` tải người dùng từ session; gắn cùng `requireUser` hoặc `requireRole("teacher")` khi tạo route được bảo vệ. Việc đổi `BOOTSTRAP_TEACHER_EMAIL` cập nhật role vào lần đăng nhập tiếp theo, không tự thay đổi các tài khoản chưa đăng nhập lại.

## Cấu trúc

```text
apps/api/
  src/
    index.ts          Khởi động HTTP server, kết nối DB và graceful shutdown
    app.ts            Tạo app độc lập với HTTP server để kiểm thử
    config.ts         Kiểm tra biến môi trường bằng Zod
    auth/             Google adapter và middleware session/phân quyền
    routes/           HTTP endpoints
    services/         Nghiệp vụ đăng nhập/session
    repositories/     Truy vấn Drizzle
    db/               Client và schema users/sessions
  drizzle/            SQL migrations và snapshots
  test/               Kiểm thử auth bằng Google adapter và repository giả
packages/shared/      User/role schemas và TypeScript types
```

```mermaid
flowchart LR
  Browser --> Routes[Hono routes]
  Routes --> Google[Google OAuth]
  Routes --> Service[Auth service]
  Service --> Repo[Auth repository]
  Repo --> DB[(PostgreSQL)]
  Browser --> Middleware[Session + role middleware]
  Middleware --> Service
```

Backend entry points: Node.js (`src/index.ts`) and Cloudflare Workers (`src/worker.ts`). Workers connects to PostgreSQL through Hyperdrive. Grading modules are not implemented.

## Kiểm tra và build

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

`npm start` dùng build đã biên dịch trong `apps/api/dist`. Khi đổi schema, chạy `npm run db:generate`, kiểm tra SQL sinh ra rồi `npm run db:migrate`. Các lệnh từ root chuyển vào workspace API, nên `.env` được đọc từ `apps/api/.env`.

Dependency audit hiện còn cảnh báo mức moderate ở chuỗi dependency phát triển của `drizzle-kit` (`@esbuild-kit` / `esbuild`). Các package này không dùng trong HTTP server production. Không chạy `npm audit fix --force` vì đề xuất hiện tại hạ Drizzle Kit về phiên bản cũ không tương thích.

Tài liệu tham khảo: [Hono Node.js](https://hono.dev/docs/getting-started/nodejs), [Drizzle PostgreSQL](https://orm.drizzle.team/docs/get-started-postgresql).

## Cloudflare Workers and CI/CD

See the [deployment guide](docs/ai/deployment/cloudflare.md) for Hyperdrive setup, the GitHub `cloudflare-dev` environment, and automatic deployment from `dev`. Run `npm run build:worker` to bundle without deploying.
