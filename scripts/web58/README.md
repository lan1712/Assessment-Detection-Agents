# Web58 — bàn giao TV3 / TV6

Chạy ở thư mục gốc repo, PowerShell 7. Đây là công cụ chẩn đoán demo synthetic, không phải bản sửa retry của Worker. Không đưa khóa, mật khẩu, báo cáo phiên hay hợp đồng Judge vào Git.

## Kiểm tra nhanh, không gọi dịch vụ

```powershell
pwsh -NoProfile -File scripts/web58/Test-Access58.ps1
python -B scripts/web58/test_sample58.py
& .\services\ai-harness\.venv\Scripts\python.exe -B scripts/web58/test58.py
```

Hai lệnh đầu chỉ cần PowerShell và Python chuẩn. Lệnh thứ ba cần venv AI Harness. Test IAM dùng đồng hồ giả. Test SQL dùng SQLite với SHA2 mô phỏng; kiểm tra cả Python và C++.

## Web offline cho Tài

Cần cài dependencies của repo, generate Prisma và build web ở API mode, venv AI Harness, Docker Desktop (Linux containers), WSL Ubuntu có Python và dependencies Judge. Hai image đã có sẵn tại máy: Redis 7.4-alpine và MySQL theo digest trong Web58.ps1 (không tự pull). Để trống cổng 3000, 5191, 3308, 6380. Dùng bản RC1 đã được cấp riêng, không commit. Thay đường dẫn ví dụ theo máy:

```powershell
$env:WEB58_JUDGE_PYTHON='/path/to/judge-venv/bin/python'
$env:WEB58_JUDGE_SCHEMA='C:\path\to\approved-rc1.json'
.\scripts\web58\Web58.ps1 -Offline -SelfTest -Language cpp
.\scripts\web58\Web58.ps1 -Offline -Language python
```

SelfTest chỉ kiểm tra khởi động và đăng nhập rồi dừng. Offline giả lập Google, Judge, Static, Similarity; không dùng để nghiệm thu provider thật. Phiên thường có DB tạm, tự xóa khi dừng hoặc sau 40 phút. Chỉ mở một phiên. Tạo đề theo terminal, đúng thứ tự correctness rồi style. Sau 5 giây nhấn Enter xem tiến độ đề mới nhất. Nộp đúng file script sinh cho ba tài khoản, đợi qua hạn. DUNG để dừng.

- WAIT: chưa có bài hoặc chưa có scan. MISMATCH: so lại trường được báo; kiểm tra chữ hoa/thường, thứ tự, xuống dòng và đúng file. Không tự thêm digest. OK không thay thế kiểm tra của Harness.
- TV6: theo dõi JUDGE/STATIC trong apps/backend/src/processing/pipeline.ts và workers/judge.ts. Đối chiếu AdapterError.code của integrations/shared/internal-http.ts với mã lưu trong processing/jobs.ts. Kiểm tra NOT_SENT và RESPONSE_UNKNOWN không bị mất thành WORKER_ERROR; phân biệt lỗi queue với lỗi lưu trữ. Không tự phát lại ASSESS khi chưa biết kết quả.
- TV3: SYNTHETIC_SAMPLE_REQUIRED thuộc kiểm tra mẫu; FREE_TIER_UNVERIFIED thuộc xác minh Billing và khóa. Không tự chuyển sang Mock.

## Chỉ dành cho người vận hành được duyệt

-CheckGeminiAccess đọc IAM qua Google Cloud CLI, cần WEB58_PROJECT_ID và GEMINI_PROJECT_NUMBER của dự án demo. Không cấp quyền. Cần cả hai quyền còn ít nhất 50 phút. Token được ước tính theo thời hạn yêu cầu, không bảo đảm dịch vụ khả dụng.
-CheckJudge cần WEB58_SSH_HOST là IP SSH đã xác minh, tunnel 2223 tới loopback 8011 và khóa nhập ẩn. Không dùng địa chỉ không tin cậy.
-Gemini chỉ dùng trên main đã review, do người vận hành tự khởi động theo giới hạn #53, với mẫu được duyệt và Billing tắt. Không chạy trong CI. Đặt GEMINI_KEY_ID nếu không dùng tên khóa mặc định. Không gửi thông tin đăng nhập qua chat.
