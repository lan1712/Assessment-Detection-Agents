# Chuẩn bị Cloudflare production

Bản cấu hình dùng một Worker riêng để phục vụ FE và API cùng origin. Tên dự kiến của Worker và D1 là `codentity-production`. FE gọi `/api/*` và giữ phiên đăng nhập trên cùng domain. Worker dùng binding `DB` trỏ tới D1 riêng. Asset build nằm ở `apps/web/dist-production`; các URL sâu của SPA dùng fallback khi tải lại.

## Kiểm tra cục bộ

Chạy từ gốc repo bằng Node 24.15 trở lên trong dòng 24 và cài dependencies theo lockfile. Bản jsdom trong lockfile yêu cầu tối thiểu Node 24.15 nếu dùng dòng 24.

~~~powershell
npm run build:cloudflare-production --workspace=apps/web

$config = 'apps/backend/production/wrangler.example.jsonc'
$state = Join-Path ([System.IO.Path]::GetTempPath()) ('codentity-production-local-' + [guid]::NewGuid())
npx wrangler@4.176.0 d1 execute DB --config $config --local --persist-to $state --file apps/backend/staging/schema.sql
npx wrangler@4.176.0 d1 migrations apply DB --config $config --local --persist-to $state
npx wrangler@4.176.0 deploy --config $config --dry-run
npx wrangler@4.176.0 dev --config $config --local --persist-to $state
~~~

`schema.sql` chỉ tạo các bảng xác thực demo để diễn tập D1 trống. Chuỗi migration dùng lại schema nghiệp vụ hiện có, gồm `0001` đến `0003`. Kiểm tra trang đăng nhập và đường dẫn sâu trả HTML, `/api/v1/auth/me` trả JSON 401 khi chưa đăng nhập, và `PRAGMA foreign_key_check` trả 0 dòng. Các lệnh D1 trên chỉ chạy local và không nạp tài khoản.

## Trước khi mở production

- Chọn domain và tài khoản Cloudflare sở hữu production. Tạo D1 production trống bằng quy trình cấp tài nguyên của nhóm. Sao chép template thành `wrangler.production.local.jsonc` cùng thư mục, điền account ID và D1 UUID thật rồi kiểm tra binding đích. Template dùng account placeholder và UUID toàn số 0. `workers.dev`, preview và Cron đều tắt; template chưa khai báo domain công khai.
- Cấp danh tính production và phân quyền Lecturer/Student. Entrypoint hiện tại vẫn là Worker của bản demo v1.4, dùng bảng `demo_*` và chỉ nhận bài mẫu synthetic. Chốt phần đăng nhập và luồng chấm dành cho người dùng thật trước khi mở domain. Dữ liệu QA và tài khoản demo chỉ dùng để diễn tập cục bộ.
- Với Judge và AI Harness, cấu hình binding private và secrets của môi trường production riêng sau khi chốt luồng chấm thật. Template không khai báo binding Judge/Gemini; xác nhận đủ Judge, Static, Similarity và ASSESS trước khi công bố kết quả chấm thật.
- Ghi lại tài nguyên đích, phiên bản Worker và bookmark D1 để phục hồi. Tách bước bootstrap/migration D1 khỏi bước deploy Worker. Kiểm tra login, F5 ở đường dẫn sâu, quyền chéo lớp và công bố/thu hồi trên môi trường riêng. Đối chiếu các ca tổng duyệt và phần Huy nghiệm thu trong [#114](https://github.com/lan1712/Assessment-Detection-Agents/issues/114) trước khi mở traffic và Cron.

Xem [tách môi trường D1](https://developers.cloudflare.com/d1/configuration/environments/) và [định tuyến Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/binding/).
