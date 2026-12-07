# Hướng dẫn 5 API bài tập và luồng database

## Chức năng hiện có

Quản lý đề một file C++/Python, test case và rubric tổng 10 điểm. Chưa chạy code, nộp bài, chấm AI hoặc gọi nhóm 1.1.

| API | Chức năng | Thành công |
| --- | --- | --- |
| POST `/api/assignments` | Giáo viên tạo đề, test và rubric | 201, Location và bài vừa tạo |
| GET `/api/assignments?limit=20&offset=0` | Danh sách tóm tắt, mới nhất trước | 200 `{items, limit, offset}` |
| GET `/api/assignments/:id` | Chi tiết theo quyền người xem | 200 |
| PATCH `/api/assignments/:id` | Chủ bài sửa trường được gửi | 200 và bài đã sửa |
| DELETE `/api/assignments/:id` | Chủ bài xóa bài và dữ liệu con | 204, không có body |

`:id` là UUID backend trả khi tạo, không phải mã BT01. Danh sách phân trang bằng limit/offset, chưa trả tổng số bản ghi.

## Quyền và xác thực

- Cả 5 API cần cookie `assessment_session`; Postman để Authorization = No Auth.
- POST/PATCH/DELETE yêu cầu teacher; teacherId lấy từ session, không nhận từ body.
- Giáo viên chỉ xem danh sách, chi tiết, sửa và xóa bài mình tạo. Giáo viên khác nhận 403 khi truy cập một bài.
- Bản đầu chưa có lớp học hoặc trạng thái nháp/công bố: sinh viên đã đăng nhập xem được mọi bài. Sinh viên chỉ nhận test có isSample=true và hiddenTestCount; không nhận nội dung test ẩn. Rubric/code khung là dữ liệu công khai cho sinh viên.
- Response assignments dùng Cache-Control: no-store để tránh lưu nhầm dữ liệu giữa người xem.
- Request ghi giữ kiểm tra Origin khớp APP_URL nếu có, từ chối Sec-Fetch-Site=cross-site.
- Code bài duy nhất trong mỗi giáo viên và phân biệt hoa thường: BT01 và bt01 khác nhau. Giáo viên khác có thể dùng cùng mã bài.

## Ba bảng và migration

```mermaid
erDiagram
    users ||--o{ assignments : teacher_id
    assignments ||--|{ assignment_test_cases : assignment_id
    assignments ||--|{ assignment_rubric_criteria : assignment_id
```

| Bảng | Cột chính |
| --- | --- |
| assignments | id, teacher_id, code, title, statement_md, languages, starter_code, deadline_at, time_limit_ms, memory_limit_mb, created_at, updated_at |
| assignment_test_cases | id, assignment_id, position, input, expected_output, is_sample, weight |
| assignment_rubric_criteria | id, assignment_id, position, key, name, description, max_points, evaluation_method, levels |

Mỗi test/tiêu chí là một dòng; position giữ thứ tự. starter_code và levels dùng JSONB; languages dùng text[]. Hai bảng con có ON DELETE CASCADE: xóa bài thì xóa test/rubric. teacher_id có ON DELETE RESTRICT để không vô tình xóa bài khi xóa giáo viên.

Schema nằm ở `apps/api/src/db/schema.ts`. SQL tạo bảng thật là `apps/api/drizzle/0001_foamy_venus.sql`; giữ nguyên migration auth cũ. Khi thay schema lần sau, sinh migration mới, không sửa migration đã áp dụng.

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Migration dùng DATABASE_URL trong cấu hình của API. DBeaver local: localhost:5434, database/user/password assessment. Refresh kết nối → Schemas → public → Tables.

## Đường đi của request

```mermaid
sequenceDiagram
    participant P as Postman hoặc Frontend
    participant M as Middleware
    participant R as Route
    participant S as Service
    participant Q as Repository
    participant D as PostgreSQL
    P->>M: Request + cookie assessment_session
    M->>M: loadUser tìm session và người dùng
    M->>R: Kiểm tra đăng nhập và quyền teacher khi ghi
    R->>R: Zod kiểm tra JSON, UUID hoặc query
    R->>S: User và dữ liệu hợp lệ
    S->>S: Kiểm tra chủ bài, chọn dữ liệu được trả
    S->>Q: Đọc hoặc ghi
    Q->>D: Drizzle thực thi SQL
    D-->>Q: Kết quả
    Q-->>S: Bài tập
    S-->>R: Dữ liệu theo quyền
    R-->>P: HTTP status và JSON
```

File cần đọc theo thứ tự:

1. `apps/api/src/index.ts`: ráp database, auth, assignment repository và app cho Node. `worker.ts` làm tương tự cho Cloudflare.
2. `apps/api/src/app.ts`: gắn middleware loadUser và mount `/api/assignments`.
3. `apps/api/src/routes/assignments.ts`: định nghĩa 5 URL, đọc request, kiểm tra dữ liệu, trả HTTP.
4. `apps/api/src/services/assignments.ts`: kiểm tra giáo viên/chủ bài, lọc test ẩn, chuyển lỗi mã bài trùng thành 409.
5. `apps/api/src/repositories/assignments.ts`: truy vấn và transaction qua Drizzle.
6. `apps/api/src/db/schema.ts`: định nghĩa 3 bảng; không tự tạo bảng khi server khởi động.
7. `packages/shared/src/assignments.ts`: cấu trúc dữ liệu và quy tắc validation dùng chung.
8. `apps/api/src/openapi-assignments.ts`: tài liệu Swagger của 5 API.

### Tạo

Route kiểm tra JSON. Service dùng user.id làm teacherId. Repository mở transaction, INSERT assignments rồi INSERT test case và tiêu chí. Nếu một bước lỗi, rollback toàn bộ. Trả 201 và Location dẫn tới bài vừa tạo.

### Danh sách

Route đọc limit/offset. Service giới hạn theo teacherId khi người xem là giáo viên; sinh viên xem tất cả. Repository chỉ SELECT cột tóm tắt, sắp xếp created_at/id giảm dần. Không tải test vào danh sách.

### Chi tiết

Route kiểm tra UUID. Repository đọc bài và hai bảng con trong transaction, giữ khóa chia sẻ để không đọc một nửa dữ liệu lúc PATCH. Service chặn giáo viên khác. Với sinh viên, service tạo response từ danh sách trường cho phép và lọc test ẩn.

### Sửa

PATCH phải có ít nhất một trường. Route kiểm tra phần gửi lên; service ghép với bản đã lưu và kiểm tra toàn bộ. Repository khóa dòng FOR UPDATE, ghép và kiểm tra lại với dữ liệu mới nhất, rồi ghi trong một transaction. Hai PATCH sửa các trường khác nhau đồng thời không làm mất thay đổi của nhau.

- Không gửi trường: giữ nguyên.
- Gửi testCases/rubric: thay toàn bộ mảng, không cập nhật từng phần tử theo id.
- Gửi starterCode: thay toàn bộ object; `{}` để bỏ mọi code khung.
- Gửi deadlineAt=null: bỏ hạn nộp.
- Bỏ một ngôn ngữ khỏi languages thì cần bỏ code khung của nó trong cùng PATCH.
- id/teacherId/ngày tạo/trường lạ bị từ chối.

### Xóa

Service kiểm tra chủ bài. Repository DELETE theo cả id và teacherId; PostgreSQL tự cascade test/rubric. Trả 204, không có JSON; GET lại UUID đó nhận 404.

Hiện chưa có submissions nên chưa có điều kiện "đã có bài nộp thì chặn xóa hoặc sửa test/rubric". Phải bổ sung chính sách và kiểm tra trong transaction khi làm submissions; không coi phần này đã được triển khai.

## Thử bằng Postman hoặc Swagger

Body đầy đủ có ở `docs/examples/assignment-create.json`. Đây là ví dụ, không tự tạo bài trong database thật.

1. Đăng nhập bằng teacher. Nếu đổi BOOTSTRAP_TEACHER_EMAIL, khởi động lại backend và đăng nhập lại để cập nhật role.
2. Thêm cookie assessment_session vào Cookies đúng domain hoặc header Cookie; không lưu token thật vào file dùng chung.
3. POST `http://localhost:3000/api/assignments`, Body → raw → JSON, dán file ví dụ; Content-Type: application/json.
4. Nhận 201, lưu id vào biến assignmentId.
5. GET danh sách; GET `.../{{assignmentId}}`; PATCH; DELETE.

PATCH thử đổi tên:

```json
{"title":"BT01 — Đếm số nguyên tố nhỏ hơn N"}
```

Swagger ở `/api/docs`, nhóm Assignments. Đăng nhập trong trình duyệt cùng origin rồi dùng Try it out; Swagger tự gửi cookie trình duyệt.

## Quy tắc input

- languages chỉ cpp/python, không trùng. starterCode chỉ dùng ngôn ngữ đã bật.
- code 1–20 ký tự chữ/số/gạch dưới/gạch ngang; title 1–200; đề tối đa 100.000 ký tự.
- 1–32 test; input/output mỗi trường tối đa 100.000 ký tự. isSample và weight bắt buộc; 0 < weight <=100.
- 1–10 tiêu chí, key không trùng, tổng maxPoints bằng 10. evaluationMethod là sandbox/code_analysis. levels có thể rỗng; điểm từng mức không vượt maxPoints.
- deadlineAt ISO 8601 có múi giờ hoặc null, ví dụ `2026-12-20T23:59:00+07:00`.
- timeLimitMs 100–30.000, mặc định 2.000; memoryLimitMb 16–512, mặc định 128. Mới lưu cấu hình, chưa chạy sandbox.
- starterCode mặc định `{}`, deadlineAt mặc định null. Body tối đa 8 MiB.

| Status | error | Ý nghĩa |
| --- | --- | --- |
| 400 | invalid_input | Dữ liệu/UUID/query sai; xem issues.path và message |
| 400 | invalid_json | Body sai cú pháp JSON |
| 401 | unauthenticated | Thiếu session hoặc session không còn hợp lệ |
| 403 | forbidden | Không phải teacher hoặc không sở hữu bài |
| 403 | invalid_origin | Origin không khớp hoặc request cross-site |
| 404 | assignment_not_found | Không có bài với UUID này |
| 409 | assignment_code_exists | Mã bài trùng trong cùng giáo viên |
| 413 | payload_too_large | Body vượt 8 MiB |
| 500 | internal_server_error | Lỗi nội bộ, xem log backend |

## Tiến độ và kiểm tra

- [x] 3 bảng và migration; 5 API; cookie auth; quyền sở hữu; lọc test ẩn; Swagger.
- [x] Test HTTP contract cho CRUD, quyền, input, mã trùng và origin.
- [x] Smoke server Node build thật + PostgreSQL/database/tài khoản giả riêng: migrate mới/lặp, CRUD, cascade, conflict rollback, PATCH đồng thời, phân trang, test ẩn.
- [ ] Submissions và chính sách khóa bài sau khi có bài nộp: đợt tiếp theo.
- [ ] Sandbox, AI Harness, nhóm 1.1 và chấm điểm: đợt tiếp theo.

Lệnh kiểm tra: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run build:worker` với Node >=22.13. Package shared đang export TypeScript; import nội bộ dùng `.ts` và rewriteRelativeImportExtensions để Node chạy bản API build tìm đúng source shared.
