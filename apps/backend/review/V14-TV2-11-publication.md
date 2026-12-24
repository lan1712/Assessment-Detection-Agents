# Issue #112 — Duyệt và công bố có điều kiện

Branch `v14-tv2-11`, base `f78c3fd`.

## Phạm vi được duyệt

Người dùng yêu cầu thực hiện #112 và cho phép chọn phương án phù hợp bằng
“bạn cứ làm phương án nào ok là được”. Phạm vi chọn là API v2 hiện có,
kiểm thử AC11 synthetic local theo Review 05. Không đổi schema, DTO, migration
hoặc lịch Worker. Chưa push, tạo PR, deploy hay đánh dấu G0/G1.

## Thay đổi

API kiểm tra bằng chứng của thế hệ JUDGE, STATIC và ASSESS mới nhất trước
khi duyệt tay và ngay trong INSERT quyết định. High cần thêm VIVA thành công
ở thế hệ mới nhất, hash kết quả, 2–3 câu hỏi có đáp án và khoảng dòng hợp lệ,
cùng xác nhận trực tiếp của giảng viên. Gỡ giữ vẫn yêu cầu xác nhận Viva.
Giữ điểm trả 409 HELD. Bằng chứng thiếu trả 409 INCOMPLETE_EVIDENCE.
Nếu trạng thái đổi giữa kiểm tra và ghi, giao dịch từ chối với 409 STALE_PREVIEW.

Trigger Review 05 tiếp tục kiểm tra chủ lớp, phiên bản, trạng thái giữ,
quyền công bố lại và chính sách quyết định. Quyết định, event và idempotency
receipt nằm trong batch hiện có. Không có endpoint mới.

Đọc điểm qua current_publications vẫn là nguồn kết quả công khai.
Medium và NO_PEER duyệt tay. Low chỉ AUTO ở Worker sau hạn máy chủ.
Client gửi AUTO bị từ chối. REVOKE ẩn điểm và không được Worker tự công bố lại.

## Bằng chứng kiểm thử

Node 24.23.0, SQLite 3.54.1, cơ sở dữ liệu trong bộ nhớ.
Không gọi Gemini, Judge, Similarity hay D1 từ xa. Mock được khai báo trong fixture.

```powershell
$env:REVIEW05_DIR=(Resolve-Path docs/v1.4/review05).Path
node --test apps/backend/staging/publication.test.mjs
node --test apps/backend/staging/*.test.mjs
node docs/v1.4/review05/verify.cjs
git diff --check
```

| Kiểm tra | Kết quả thực tế |
|---|---|
| AC11 mới | 10/10 thành công, exit 0 |
| Toàn bộ staging | 38/38 thành công, exit 0 |
| Review 05 SQL | Các assertion thành công, exit 0 |
| Diff whitespace | exit 0 |
| Worker + D1 local (Miniflare) | 2/2 thành công, exit 0 |
| SPA + Edge + D1 local | 2/2 thành công, exit 0 |
| Build SPA chế độ staging API | thành công, exit 0, cảnh báo chunk trên 500 kB |

AC11 bao phủ low trước hạn và đúng hạn máy chủ, hai lượt AUTO, medium,
NO_PEER, high và Viva sai, lượt VIVA mới đang chờ, lỗi JUDGE, phản hồi AI
không hợp lệ, hash mất giữa đọc và ghi, hai yêu cầu duyệt, lặp idempotency,
hai thứ tự tranh chấp giữ/AUTO, rollback cả quyết định và event khi receipt lỗi.
API tests đi qua worker.fetch với Bearer session synthetic. Kiểm tra quyền
chủ lớp, sinh viên khác, đọc lại sau đăng nhập, thu hồi và điều chỉnh điểm.
Phản hồi sinh viên được so sánh toàn bộ và có Cache-Control no-store.

Trước sửa có 4/7 test thất bại. Sau review phát hiện thêm VIVA cũ, test mới
tái hiện lỗi 200 thay vì 409 trước khi sửa. Các kết quả cuối ở bảng trên.

## Rà soát độc lập và giới hạn

Reviewer độc lập `/root/review112` phát hiện và yêu cầu kiểm tra lượt VIVA
mới nhất ngay lúc ghi. Đã sửa và reviewer rà lại, không thấy lỗi chặn mới
trong phạm vi TV2. Reviewer chạy riêng AC11 đạt 10/10 và diff check exit 0.
Đây là rà soát bằng agent, vẫn cần owner TV2/TV6 duyệt tích hợp.

Tranh chấp giữ/duyệt tay được kiểm thử qua Bearer API và batch D1 local
trên Miniflare. Một yêu cầu trả 200, yêu cầu còn lại trả 409, trạng thái cuối
khớp bên ghi thành công. Reviewer độc lập đã rà thêm diff integration và
không thấy lỗi chặn. Hai thứ tự ghi giữ/AUTO dùng thao tác chèn tại ranh giới
trước batch trên SQLite. Chưa xác nhận bằng D1 từ xa.
SPA staging chạy trên Edge với Miniflare D1, chặn truy cập ngoài origin local.
Đã kiểm tra tải lại trang trước và sau công bố, high phải xác nhận Viva,
NO_PEER duyệt tay và thu hồi ẩn điểm.
Sau khi bổ sung assertion F5 sau thu hồi, chạy riêng ca browser NO_PEER
đạt 1/1, exit 0. Điểm và lý do riêng vẫn không hiển thị sau F5.
Quy tắc hash gắn đúng snapshot và vô hiệu hóa ready khi chấm lại vẫn thuộc
Worker theo Review 05. Test lỗi AI dùng INVALID_EVIDENCE đã chuẩn hóa,
không thực thi phản hồi từ dịch vụ thật.

Không tìm thấy văn bản BR-12 và AC-23 v1.3 trong các tài liệu Markdown
được kiểm tra ở repo. Đối chiếu hiện tại dựa trên chính sách Review 05 được
issue dẫn chiếu. Cần chủ tài liệu đối chiếu bản v1.3 trước khi bật AUTO staging.

## Chạy bổ sung theo yêu cầu hoàn tất #112

Tooling tạm gồm Miniflare 5.20261216.0 và Playwright
1.67.0-alpha-2026-12-17 trong tmp/issue112-tools, không đổi dependency hay
lockfile của dự án. Cài dependency hiện có bằng npm install với
--ignore-scripts --package-lock=false để khắc phục lỗi build do thiếu CKEditor
và DOMPurify. Lượt build đầu exit 1, build lại exit 0.
Lượt browser đầu dùng nhầm API base /api/v1 khiến đường dẫn bị lặp,
đã dừng và build lại đúng cấu hình dưới đây. Không tính lượt đó là đạt.

```powershell
$env:NODE_PATH=(Resolve-Path tmp/issue112-tools/node_modules).Path
node --test tests/integration/staging-v14.test.mjs
$env:VITE_AUTH_MODE='api'
$env:VITE_API_BASE_URL='/'
$env:VITE_STAGE_AUTH='1'
npm run build --workspace=apps/web
node --test tests/integration/staging-browser.test.mjs
```

Các lỗi 422 (đề không hỗ trợ Mock), 503 (Gemini chưa bật) và 404
(chưa nộp bài) trong log browser là ca kiểm tra chủ đích.
Không bật dịch vụ AI thật. Lịch staging, DB từ xa và quyền truy cập giữ nguyên.
