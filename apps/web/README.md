# Codentity web

One React SPA serves Student and Lecturer workspaces. Auth, assignments and student submissions use the local backend. Gradebook, submission review, similarity, Viva, review publication and job monitoring use explicit synthetic data. Publishing in the preview changes only in-memory mock state. It never updates Student results. Batch upload is a browser-only mapping preview.

## Run locally

Use Node 24 and the repository's locked dependencies. Run commands from the repository root. A clean checkout needs `npm ci` first.

```sh
npm run dev --workspace=apps/web
```

For API mode, set the following values in the untracked `apps/web/.env.local` and restart Vite.

```dotenv
VITE_AUTH_MODE=api
VITE_API_BASE_URL=/
```

Vite proxies Auth and Assignment requests, including nested submission routes, to `http://127.0.0.1:3000`. Follow the [backend PoC setup](../backend/README.md) for local MySQL, Redis and synthetic accounts. Submission intake also requires a valid deployment epoch and capacity configured on the backend. Never put backend secrets in Vite variables.

Use `VITE_AUTH_MODE=mock` for the explicit synthetic sign-in preview. API-dependent pages require API mode. An API failure never switches the application to mock mode. Access tokens stay in memory; API mode restores the session from the backend's HttpOnly refresh cookie after reload. See the refresh flow below.

## Giữ đăng nhập khi F5 và refresh token

Nhánh `codex/feature-web-refresh-token` nối FE với backend refresh đã có trên main (#90), không sửa backend, schema hoặc dependency. Cookie và thời hạn tối đa7ngày do backend quản lý; frontend không lưu token vào localStorage/sessionStorage.

Luồng chạy:

```text
Login → nhận access token và refresh cookie HttpOnly
F5/mở tab → POST /auth/refresh → GET /auth/me → khôi phục user/role
Gọi API → token gần hết hạn thì refresh trước khi gửi
Logout → chờ backend thu hồi phiên và xóa cookie → về Login
```

Các đường dẫn trên nằm dưới `/api/v1`. Login/Refresh/Logout dùng `credentials: include`; Refresh và Logout gửi header `X-Auth-Request: 1`. JavaScript không đọc hoặc sao chép refresh cookie. Login, refresh và logout được xếp hàng; Web Locks đồng bộ các thao tác cookie giữa các tab trên trình duyệt hỗ trợ API này.

Khi tải trang, UI hiển thị trạng thái khôi phục trước khi chạy route guard, nên giữ được đường dẫn đang mở thay vì chuyển về Login quá sớm. Refresh trả401 thì yêu cầu login;503/lỗi mạng thì hiện lỗi và nút Try again, không tự xóa phiên. Logout503 cũng giữ trạng thái đăng nhập và thông báo để thử lại.

Shared HTTP client dùng access token mới nhất của phiên. Nếu JWT còn dưới30giây, client refresh trước khi gửi, áp dụng cả FormData. Khi nhận401 TOKEN_EXPIRED, các request dùng chung một refresh; GET/HEAD chỉ gửi lại tối đa1lần. Phản hồi401 đến chậm dùng token vừa được request khác làm mới. Thao tác ghi đã gửi như Submit/Review không tự gửi lại: token được gia hạn cho lần thao tác tiếp theo; đọc biên nhận/trạng thái để đối soát trước khi thử lại. Token bị thu hồi/TOKEN_INVALID không kích hoạt refresh lặp vô hạn. Kết quả cũ đến sau logout/đổi tài khoản bị bỏ qua để tránh cập nhật nhầm màn hình.

Nếu trình duyệt không có Web Locks, chỉ đảm bảo xếp hàng trong một tab. Tránh refresh đồng thời nhiều tab trên môi trường đó: backend sẽ thu hồi family khi phát hiện dùng lại refresh token cũ. Chưa có logout-all, cookie production/CORS hoặc luồng refresh với dịch vụ ngoài máy trong thay đổi này.

### Tự chạy và test

1. Bật Docker/MySQL/Redis và backend có `/api/v1/auth/refresh`, theo README backend. Không chạy Worker/AI để thử Auth.
2. Tạo `apps/web/.env.local` từ `.env.example`, dùng `VITE_AUTH_MODE=api` và `VITE_API_BASE_URL=/`, rồi chạy `npm run dev --workspace=apps/web`. Restart Vite sau khi sửa env. Dùng cùng host, ví dụ `http://127.0.0.1:5173`; proxy hiện có chuyển API tới backend3000. Nếu dùng cổng khác, cấu hình đúng AUTH_TRUSTED_ORIGINS ở backend.
3. Login bằng tài khoản synthetic có trong DB local. Mở một trang được bảo vệ, F5: vẫn đúng tài khoản/role và đường dẫn. Mở thêm tab cùng host: phiên được khôi phục qua cookie.
4. Trong Network, lúc F5 sẽ có POST Refresh rồi GET Me. Refresh dùng cookie và custom header; không cần Bearer token đã hết hạn. Không chụp hoặc công khai cookie/JWT.
5. Logout rồi F5: phải ở Login. Tab khác sau khi gọi API hoặc F5 cũng phải nhận biết phiên đã bị thu hồi.
6. Nếu backend/Redis ngừng hoạt động, Refresh/Logout phải hiển thị lỗi để thử lại; không kết luận logout thành công hoặc chuyển sang mock.

### Các file chính

- `features/auth/auth.api.ts`: Login/Register/Logout, refresh/me, single-flight và Web Locks.
- `features/auth/AuthProvider.tsx`: trạng thái khôi phục, user/token trong bộ nhớ, kiểm tra phiên thay đổi và xử lý lỗi logout.
- `shared/api/client.ts`: gửi cookie, refresh trước hạn, xử lý401, chống replay mutation và kết quả cũ.
- `layouts/AppShell.tsx`: chỉ chuyển Login khi logout đã xác nhận; hiển thị lỗi nếu chưa thu hồi được phiên.
- `features/auth/pages/AuthPage.tsx`: mô tả đúng việc có thể khôi phục phiên.
- `tests/auth-refresh.test.mjs`: HTTP synthetic tests về bootstrap, song song,401 đến chậm, lỗi503, multipart và đổi tài khoản. Những test này mock ranh giới HTTP; smoke trình duyệt kiểm riêng với backend/MySQL/Redis thật.

Smoke local đã dùng bản build FE5176/API3126 và2user synthetic riêng. Đã kiểm tra Student/Lecturer F5, giữ đường dẫn, hai tab reload đồng thời, logout rồi F5,503 khi restore/logout và Try again. TOKEN_EXPIRED/503 trong các ca lỗi được giả lập rõ ràng ở proxy test; không chờ60phút thật và không gọi AI/Worker. Dữ liệu/tiến trình thử được dọn sau kiểm tra. Cần TV5/TV2 review trước adoption; không tuyên bố G0/G1passed hoặc production readiness.

Kiểm tra cuối:50test FE đạt,0lỗi; typecheck/build và git diff --check exit0. Test refresh gồm ca phản hồi cũ bị loại sau đổi tài khoản; đã kiểm tra lại login/F5/logout trên bản build cuối với backend/MySQL/Redis thật. AI DevKit lint offline chưa chạy được (ENOTCACHED); không tự tải hoặc re-init công cụ.

## Workflows

- Lecturer can create or resume a draft, save public and hidden tests, save a rubric totaling 10 points and open the assignment with a future deadline. Save the one-time join code privately when it appears.
- Student can join, browse all assignment pages, view public examples, and select or drop one .cpp or .py file up to 256 KiB matching the assignment language. The read-only preview decodes UTF-8 locally, displays line numbers and treats all source as plain text. Replacing the file clears the review confirmation. Only the final Submit file action sends the original file as multipart form data.
- Lecturer Batch Upload accepts up to 30 distinct .cpp or .py filenames. Select files, review unique synthetic student codes, then confirm the mock batch to view pairings. It reads no file contents, does not check a roster and makes no upload request.
- My Result shows the submission status and published feedback with rubric labels. A manually adjusted score can have no criterion breakdown. The backend must omit unpublished results, hidden tests, Viva answers and internal diagnostics from Student responses.
- Lecturer mock review supports filtering, similarity evidence, Viva questions and a local review workflow. Similarity is a review signal. At `/lecturer/jobs`, use `?scenario=empty` or `?scenario=error` to inspect mock states. View and Recover are disabled.

## Verification

```sh
npm run typecheck --workspace=apps/web
npm run build --workspace=apps/web
node --test --test-concurrency=1 apps/web/tests/*.test.mjs
```

Serial execution avoids Vite server conflicts. The tests cover route guards, Student projection, multipart submission, status mapping, assignment workflows and mock review. The local Auth router test uses synthetic in-memory users. It does not exercise the database.

## Step 6 browser evidence

On 2026-12-15, headless Chrome used the built SPA and a dedicated loopback API connected to PoC MySQL and Redis. Both synthetic roles signed in and logged out successfully. Lecturer created a Python draft (201), saved tests and rubric (200 each) and opened the assignment (200). Student joined (200). The initial submission lookup returned 404 as expected. Uploading a comment-only `echo.py` returned 201 and reading the receipt returned 200. The check ended at intake. It did not run a worker, evaluate code or verify live grading.

Local screenshots are kept under `apps/web/evidence/step6/` outside the commit. Login, wizard, Student list, detail, upload and receipt used the PoC API. Files ending in `-mock.png` show synthetic Gradebook, Review, Jobs and a published My Result example. The last example used a separate synthetic HTTP server. No production publishing was exercised.

Keep screenshots and role materials private. G0 remains open.
