# Codentity AI · Schema D1 và API chung v1.4
**Bản rà soát nội bộ 05 · 21/12/2026 · #102–#114**

## Schema D1 dùng chung

Mở [schema.sql](schema.sql) ngay tại thư mục gốc. Tệp này tạo đủ 24 bảng, chỉ mục, view và trigger, gồm jobs.lease_owner. Chỉ dùng một lần trên cơ sở dữ liệu local trống. Với SQLite, bật `PRAGMA foreign_keys=ON` cho từng kết nối. Không chạy trên staging hoặc database đã có dữ liệu.

Các tệp 00, 01 và 02 là bản tách để đối chiếu, đã nằm trong schema.sql. Đừng chạy lại chúng sau khi nạp schema.sql. Các truy vấn 03, 04, 05 dùng khi xử lý nghiệp vụ và không thuộc bước tạo schema. Chạy `node verify.cjs` để kiểm tra bản gộp trong bộ nhớ.

**Review 05 thay Review 04 cho Auto Publish.** Lân xác nhận TV2 và TV6 đã đồng ý hướng xử lý. Đọc [quyết định và phân công](09-Publication.md). Giữ đủ Job Monitoring, 24 bảng và 32 thao tác. Bổ sung trạng thái trả về và các view, không thêm cột trạng thái. Phạm vi đợt này chỉ gồm Auto Publish. Các đề xuất khác của FE chưa đưa vào hợp đồng này.

- Nghĩa rà quyền, ánh xạ lỗi và phân trang. Tài rà điều kiện nhận việc, trả lease và thử lại. Đình dùng [JSON mẫu](Job-examples.json) rà bộ lọc và thông báo.
- Chỉ dùng OpenAPI-v1.4.json có version 1.4.0-review.5. Không chạy prepare.cjs từ bộ cũ vì nó có thể ghi đè hợp đồng mới.

Đọc [chính sách công bố](09-Publication.md) trước. 04-auto.review.sql là lệnh nội bộ, không phải migration. TV2 và TV6 đối chiếu triển khai với các ca kiểm thử bên dưới. Bộ này thay phần ERD và API của gói Cloudflare ngày 21/12 cho mục đích thảo luận. Giữ bản gốc đối chiếu. Chưa phê duyệt migration, endpoint mới, dịch vụ trả phí hoặc gọi AI thật.

## Đọc theo thứ tự
1. [ERD và quy tắc ghi](04-ERD.md) cùng 00-staging.sql (schema xác thực hiện có), 01-domain.review.sql và 02-guards.review.sql (đề xuất).
2. [API chung](05-API.md) và [bảng đối chiếu chức năng, quyền, bảng dữ liệu](06-API-DB.md). Mở OpenAPI-v1.4.json bằng công cụ nội bộ. Giữ hợp đồng nhóm 1.1 riêng trong 08-Similarity.md.
3. Chạy `node verify.cjs` bằng Node 24 trong thư mục giải nén. Script chỉ tạo SQLite trong bộ nhớ và đọc file nội bộ. Xem kết quả mẫu trong verification.txt. Dữ liệu tổng hợp và mã định danh rút gọn chỉ dùng để kiểm tra SQL.

## Cần phản hồi trước khi viết code
| Người rà | Việc cần xác nhận |
|---|---|
| Nghĩa · TV2 | Quyền chủ lớp, nhận theo MSSV, mã tham gia, phiên v1, DTO v2, idempotency và giữ/công bố điểm. |
| Tài · TV6 | Khóa ghép, đợt chấm, snapshots, job theo generation, lease, fence, phân nhóm và khôi phục. |
| Đình · TV5 | F5, hiển thị lớp và trạng thái cá nhân, các trường mới, cách đọc lỗi v2. |
| Huy · TV1 | Runtime, giới hạn, tính sẵn sàng sandbox và đầu ra chạy thử. |
| Lân · TV3 | Rubric, kiểm chứng test, phạm vi Mock, Viva và ghi chú nội bộ. |
| Vũ · TV4 | Thử chéo quyền, hai lớp, hai ngôn ngữ, cạnh tranh ghi, thiếu bằng chứng và phục hồi. |

Ghi ý kiến theo mục, đề xuất sửa, người chịu trách nhiệm, ca kiểm chứng và ngày duyệt. TV2, TV6 và bên sử dụng cần đồng thuận. Còn mở quy tắc khi lớp trống, thành viên rời lớp, hạn cá nhân, thời gian lưu và giới hạn tải.

## Điều kiện trước staging

Xem [quy trình kiểm tra và phục hồi #102](STAGING-102.md) trước khi đề xuất thay đổi staging.
Kiểm thử riêng trên D1 thử nghiệm sau khi được duyệt. Đo truy vấn, kích thước batch, rollback và đồng thời thật. Xác minh phiên cũ còn dùng được, kiểm quyền HTTP và phục hồi bản sao. Không dùng file SQL này để chạy trực tiếp trên codentity-staging. Không có khóa, thông tin người thật hay file seed tài khoản trong gói.

## Chạy lại kiểm thử sau khi giải nén
Dùng Node 24.14.1 hoặc bản tương thích. Chạy từng lệnh trong thư mục chứa README. Không cần tài khoản Cloudflare, không đặt biến môi trường chứa khóa.

| Lệnh | Điều kiện | Kiểm tra |
|---|---|---|
| `node verify.cjs` | Node có node:sqlite | Khóa ngoại, giới hạn truy cập mẫu, rollback khi lỗi giữa chừng, hai ngôn ngữ, Viva và công bố. |
| `node verify-api.cjs` | Có sẵn @apidevtools/swagger-parser 10.1.1 và ajv 8.20.0 | Cấu trúc OpenAPI, danh mục, 62 trường hợp DTO gồm ví dụ hợp lệ và dữ liệu phải từ chối. Ajv chỉ kiểm cấu trúc, chưa kiểm định dạng. |
| `node verify-d1.cjs` | Có sẵn miniflare 5.20261216.0 và workerd tương thích | D1 mô phỏng trên loopback, hai yêu cầu cạnh tranh, rollback của batch và chốt theo hạn. |
| `node verify-upgrade.cjs` | Node 24 trong repo có apps/backend/staging/schema.sql | Kiểm tra schema xác thực, mô phỏng nâng cấp, rollback và đọc bản sao SQLite. |

Các thư viện tùy chọn phải được Node phân giải từ môi trường phát triển. ZIP không đóng gói node_modules. Node có thể cảnh báo tính năng thử nghiệm của node:sqlite. Các tệp 03-close, 04-auto và 05-jobs là câu lệnh tham khảo nội bộ. Không đưa vào danh sách migration.

Kết quả đo ở máy phát triển được lưu tại verification.txt. Các test mô phỏng trạng thái và lịch, không chạy mã sinh viên hay dịch vụ từ xa. Chưa đo độ trễ thực, giới hạn tài khoản, RBAC HTTP, phục hồi D1 thật hay khả năng chịu tải.
