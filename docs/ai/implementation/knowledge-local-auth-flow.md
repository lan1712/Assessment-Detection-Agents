# Luồng database và đăng nhập local

## Overview

Backend TypeScript dùng Hono, PostgreSQL trong Docker, Drizzle và Google OAuth qua Arctic. Tài liệu mô tả đường chạy Node.js local; không xác nhận trạng thái database đang chạy.

## Implementation Details

1. `npm run db:up`: Docker Compose chạy service `db`, PostgreSQL 17. Khi volume trống, tạo user/database `assessment`. Windows kết nối qua localhost:5434; container dùng 5432. Volume giữ dữ liệu qua các lần dừng container.
2. `src/db/schema.ts`: định nghĩa bảng bằng TypeScript. `npm run db:generate` sinh SQL trong `apps/api/drizzle`; `npm run db:migrate` áp dụng migration theo DATABASE_URL. Định nghĩa schema không tự tạo bảng khi backend khởi động.
3. `npm run dev`: tsx chạy `src/index.ts`. dotenv nạp cấu hình, Zod kiểm tra cấu hình; index tạo database client, repository, service, Google adapter, Hono app và HTTP server.
4. `src/app.ts`: khai báo route hệ thống, middleware kiểm tra origin, middleware tải user và mount auth routes. Trang `/` có liên kết đăng nhập và form logout.
5. GET `/api/auth/google`: tạo state/verifier, đặt hai cookie OAuth HttpOnly có thời hạn 600 giây, redirect tới Google.
6. GET `/api/auth/google/callback`: đọc code/state và cookie, xóa cookie OAuth, kiểm tra state/verifier. Google adapter đổi code lấy token rồi dùng Google access token gọi userinfo; chỉ chấp nhận email_verified=true.
7. Auth service chuẩn hóa email, chọn teacher theo BOOTSTRAP_TEACHER_EMAIL hoặc student, upsert user theo google_id. Sinh token ngẫu nhiên 32 byte base64url, lưu SHA-256(token) vào sessions.id, gắn user_id và hạn 7 ngày.
8. Callback thu hồi session cũ được gửi kèm, đặt cookie assessment_session chứa token thô, redirect về `/`. Không thu hồi tất cả session ở thiết bị khác.
9. GET `/api/auth/me`: loadUser đọc cookie, service kiểm tra định dạng và hash token; repository JOIN sessions/users, kiểm tra expires_at. requireUser trả 401 nếu thiếu user, nếu có thì trả profile.
10. POST `/api/auth/logout`: hash token và xóa session tương ứng, xóa cookie, trả `{ok:true}`. Không xóa user.

## Dependencies

- `index.ts` → `app.ts` → `routes/auth.ts` → auth service → repository → Drizzle/PostgreSQL.
- `routes/auth.ts` → Google adapter → Arctic và Google token/userinfo endpoints.
- `app.ts` → session middleware → auth service → repository.
- `drizzle.config.ts` → `src/db/schema.ts` và DATABASE_URL; dùng cho sinh/chạy migration.
- Zod kiểm tra cấu hình và Google profile; Hono xử lý HTTP/cookie.

## Visual Diagrams

```mermaid
sequenceDiagram
  participant B as Trình duyệt
  participant A as Backend
  participant G as Google
  participant D as PostgreSQL
  B->>A: GET /api/auth/google
  A-->>B: Cookie state/verifier + redirect Google
  B->>G: Đăng nhập
  G-->>B: Redirect callback với code/state
  B->>A: Callback + cookie OAuth
  A->>G: Đổi code, lấy userinfo
  A->>D: Upsert user, lưu hash session token
  A-->>B: Cookie assessment_session + redirect /
  B->>A: GET /api/auth/me + cookie
  A->>D: Tìm hash token, JOIN user, kiểm tra hạn
  A-->>B: Profile hoặc 401
```

## Additional Insights

- Google access token chỉ được dùng trong bộ nhớ backend để lấy profile; code hiện tại không lưu token này vào DB hay cookie.
- assessment_session là token phiên do ứng dụng tự sinh, không phải Google access token hay JWT.
- Cookie HttpOnly không đọc được bằng JavaScript phía trang; trình duyệt tự gửi khi phù hợp. Secure bật khi APP_URL dùng HTTPS, SameSite=Lax.
- users lưu profile; sessions lưu hash của token, không lưu token thô. Một user có thể có nhiều session.
- Backend kiểm tra session hết hạn khi truy vấn; chưa có tác vụ tự dọn các dòng hết hạn.
- `npm run build` sinh dist; `npm start` chạy dist/index.js. Worker dùng entry point riêng src/worker.ts.

## Metadata

- Ngày: 2026-12-06.
- Phạm vi: Node.js local; đối chiếu Compose, scripts, index/app, config, schema, migration, repository, service, auth adapter và routes.
- Độ sâu: đường phụ thuộc đến repository/database; thư viện ngoài chỉ mô tả vai trò.
- Chỉ thêm tài liệu, không thay đổi runtime.

## Next Steps

- Đọc source theo thứ tự Compose → schema/migration → index → app → routes/auth → auth/google → services/auth → repositories/auth → auth/session.
- Quan sát users/sessions trong DBeaver trước và sau login/logout; dùng Postman kiểm tra /me với và không có cookie.
