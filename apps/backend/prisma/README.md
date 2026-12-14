# Prisma cho PoC nội bộ

- `schema.prisma` mô tả model dùng để tạo Prisma Client cho API và Worker.
- `schema_bootstrap_REVIEW.sql` tạo bảng và ràng buộc CHECK trên MySQL 8.4 trống của PoC.

Chạy `npm run poc:setup --workspace=apps/backend` từ thư mục gốc theo [hướng dẫn backend](../README.md). Không cần thư mục ngoài. Lệnh cũ có `--source-dir` hoặc `POC_SCHEMA_DIR` chỉ đối chiếu hai file với bản trong repo. Nếu khác, setup dừng trước khi gọi Docker.

Nếu đã có schema cục bộ khác bản nhóm, sao lưu ngoài repo trước khi chuyển nhánh và nhờ TV2/TV6 đối chiếu. Giữ nguyên `.env`, `.env.poc-bootstrap.json` và volume khi dùng lại DB. Không sửa mã kiểm tra để bỏ qua lỗi.

Hai file giữ trạng thái REVIEW, chỉ chia sẻ trong repo riêng tư. Không dùng SQL này để nâng cấp DB đã có dữ liệu. Mọi thay đổi cấu trúc cần TV2, TV6 và các bên sử dụng cùng review.
