# #51 · Worker chạy local trên dữ liệu synthetic

Bản thử nghiệm cho Tài và Nghĩa review. Nhánh được tách từ main 92f8370, có các adapter từ PR #83 tại 62b0b4c cùng bản sửa để input không ghi đè identity Job. Khi ghép với #83 cần giữ các test generation và fencing. Không thay schema, route, DTO chung hoặc giao diện.

## Kiểm tra từ thư mục gốc

Dùng Node 24, Docker local với image MySQL 8.4 và redis:7.4-alpine có sẵn, Python 3.12 của AI Harness và Python Linux có dependencies trong services/judge/requirements-http-dev.txt. Trên Windows dùng PowerShell 7 và Ubuntu WSL. Giữ bộ RC1 của TV1 và Offline_Toolkit của TV3 ở ngoài Git.

```powershell
npm ci --ignore-scripts
npm run prisma:generate --workspace=apps/backend
npm run build --workspace=apps/backend
$py = Read-Host 'Python cua AI Harness (duong dan tuyet doi)'
$env:AI_HARNESS_PYTHON = $py
$env:PYTHONUTF8 = '1'
npm test --workspace=apps/backend
$kit = Read-Host 'Thu muc Offline_Toolkit'
$judge = Read-Host 'Python Linux cua Judge'
$rc1 = Read-Host 'Duong dan Linux den OpenAPI RC1'
$check = @('-B','apps/backend/scripts/worker-smoke.py','--toolkit',$kit,'--judge-python',$judge,'--judge-schema',$rc1)
& $py @check --case ok
& $py @check --case drop_member
```

Nếu image MySQL 8.4 có tên khác, thêm `--mysql-image <image-id>`. Script không pull image. Mỗi lần chạy tạo hai container tạm với cổng loopback riêng và database trống, khởi chạy HTTP Mock TV1, Similarity và AI Harness SCRIPT. Dùng token synthetic để nộp multipart qua Express với repository Prisma thật, giả lập xác thực phiên. Test chủ động đưa deadline về quá khứ trong DB tạm để chạy batch. Script dừng các tiến trình và container do nó tạo khi kết thúc. Không cần .env hay Gemini key.

- `ok` nhận ba HTTP 201, sáu Job đầu, một scan và ba ASSESS. Score Mock 8,00 mỗi bài gồm 5,00 correctness và 3,00 style. Bài high nhận hai câu Viva. GET /submissions/me chỉ trả PENDING_REVIEW và ẩn điểm.
- `drop_member` yêu cầu Mock bỏ một kết quả. Cả batch bị chặn, không lưu điểm hoặc tạo Job ASSESS.
- Kiểm tra claim trùng, epoch sai, lease hết hạn, từ chối ghi bằng token cũ và khởi động lại khi đã lưu scan_id. Chỉ GET tiếp, không POST trùng.

## Chạy Worker cùng API với dữ liệu synthetic

Sau khi đã cấu hình các dịch vụ Mock cục bộ, chạy `npm run worker --workspace=apps/backend`. Worker đọc biến môi trường và apps/backend/.env nếu có. Dùng DB thử riêng, không dùng DB có dữ liệu thật.

| Biến | Giá trị |
|---|---|
| APP_PROFILE, WORKER_MODE | synthetic, MOCK |
| DATABASE_URL, DEPLOYMENT_EPOCH | MySQL tại 127.0.0.1 và cùng UUID với API nộp bài và AI Harness |
| WORKER_REDIS_URL | Redis dành cho BullMQ, ví dụ redis://127.0.0.1:6379. Tách Redis Auth 6380 |
| JUDGE_MOCK_URL, JUDGE_MOCK_KEY | HTTP Mock TV1 và khóa riêng |
| AI_MOCK_URL, AI_HARNESS_LOCAL_KEY | AI Harness MOCK với script đúng rubric và khóa nội bộ riêng |
| SIMILARITY_MOCK_URL | HTTP Mock TV6 |
| WORKER_PROMPT_V3 | File prompts/v3.effective.md của bộ TV3. Worker ghi phiên bản vào prompt_versions trong MySQL thử nghiệm |

URL dịch vụ có dạng http://127.0.0.1:PORT, không thêm đường dẫn. Dùng đề đã mở với rubric correctness và style, mỗi mục 5 điểm, test case trọng số bằng nhau. Chương trình mẫu dùng Judge Mock trả AC. Tuyệt đối không trỏ tới Judge Native hoặc provider thật.

## Phạm vi review

- MySQL giữ trạng thái chính. Kiểm tra định kỳ 2 giây. Redis chỉ nhận job_id, generation, expected_fence. Claim và ghi kết quả có kiểm tra epoch, generation, fencing và lease 60 giây. Heartbeat 15 giây. Poll scan sau ít nhất 5 giây. Lỗi POST chưa rõ kết quả cần đối soát thủ công.
- Khi quá deadline, khóa dòng đề như API nộp bài, chốt batch và chuyển OPEN sang GRADING. Chỉ áp dụng cho đề có bài nộp cùng epoch. Chưa xử lý đóng sớm, đề trống hoặc tự chuyển COMPLETED.
- Chỉ ASSESS khi có ba evidence hợp lệ. Kiểm tra lại snapshot, các hash và tổng điểm. Ghi evaluation, tiêu chí, câu hỏi và trạng thái Job cùng transaction. Giữ PENDING_REVIEW cho mọi mức rủi ro chờ TV2 xử lý #54. Không tự công bố điểm.
- TV6 review retry, khôi phục khi dịch vụ lỗi, hình thức tính test_set_hash và đồng bộ #83. TV2 review lifecycle, transaction và #54. TV1 review Judge trước khi ghép sandbox được duyệt. TV3 review profile và ngân sách của #53. Chưa nghiệm thu sandbox thật, Gemini thật, UI, hiệu năng hay xử lý chi phí.

## Kết quả kiểm tra local ngày 15/12/2026

Windows, Node 24.14.1, Python 3.12, Ubuntu WSL cho Judge Mock, MySQL 8.4 và Redis 7.4 riêng trong Docker. Dùng AI Harness từ main 92f8370 ở chế độ SCRIPT.

| Kiểm tra | Kết quả | Exit |
|---|---|---|
| npm ci --ignore-scripts, prisma:generate, build, typecheck | Đạt. npm cảnh báo dependency gián tiếp node-abort-controller đã cũ | 0 |
| npm test --workspace=apps/backend với Python UTF-8 | 157 qua, 0 bỏ qua | 0 |
| worker-smoke.py --case ok | 3 HTTP 201, 10 Job SUCCEEDED, 3 evaluation, 6 criterion_scores, 2 Viva, 0 published. GET của cả ba Student ẩn điểm | 0 |
| worker-smoke.py --case drop_member | INVALID_SCAN, 0 similarity_results, 0 ASSESS, 0 evaluations | 0 |

Các ca trên chưa chứng minh điều kiện chạy sandbox thật của #51. Chưa dùng Gemini, không chạy mã nộp và không sử dụng dữ liệu sinh viên thật.
