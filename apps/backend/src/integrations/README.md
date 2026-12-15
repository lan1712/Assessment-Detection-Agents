# Adapter dịch vụ nội bộ (W23-TV6, local PoC)

Chỉ dùng cho local/synthetic: chặn host không phải loopback, không log `source_code`/payload/key, không thêm package (fetch của Node). Worker #51 sử dụng các adapter này. Hướng dẫn chạy nằm trong [Worker-51.md](../../Worker-51.md).

| Thư mục | Nội dung |
|---|---|
| `shared/internal-http.ts` | Client HTTP (timeout, không redirect, giới hạn 1 MiB), lớp lỗi, `canonicalJson`/`digest` (khớp `runtime.digest` của AI Harness) |
| `shared/job-dispatch.ts` | Job DTO (bảng `jobs`) -> identity gửi service; **reject dispatch** nếu sai quy tắc (`execution_epoch` NULL, `generation` ngoài 1..2, `fencing_token` âm/ngoài BigInt, sai subject/stage); `dispatchKey` |
| `judge/judge-adapter.ts` | `POST /internal/v1/judge`, `/internal/v1/static`, health; kiểm identity phản hồi và thứ tự test |
| `ai-harness/ai-harness-adapter.ts` | health, `POST /internal/v1/assess` (X-Request-ID, binding, reservation, replay 409) |

Phân biệt hai khái niệm: **`jobs.job_key`** là khóa logic cố định của một job (retry giữ nguyên, chỉ tăng `generation`/`fencing_token`), còn **`dispatchKey(job)`** = `<job.id>:g<generation>` là nhãn theo generation. Worker #51 dùng SHA-256 của job_id, generation và expected_fence làm jobId BullMQ.

Phân loại lỗi truyền tải: `TransportNotSent` (chưa kết nối, an toàn gửi lại) / `TransportUnknown` (đã gửi, chưa rõ kết quả) / `ContractViolation` (phản hồi sai, không dùng làm bằng chứng) / `ServiceError` (Error schema, kèm `retryable` của service) / `DispatchRejected` (không gọi mạng).

## Chạy test (từ `apps/backend`)
```bash
# Mặc định: Job DTO + fixture RC1 trong repo + stub loopback (không cần dữ liệu riêng)
node --import tsx --test tests/unit/internal-dispatch.test.ts tests/unit/internal-adapters.test.ts
# Kiểm chéo canonical JSON với Python (tùy chọn)
AI_HARNESS_PYTHON=<python có fastapi> node --import tsx --test tests/unit/internal-dispatch.test.ts
# Smoke với server thật (tự khởi động/tắt, chỉ loopback). Dữ liệu riêng giữ NGOÀI repo
RUN_HTTP_INTEGRATION=1 JUDGE_RC1_SCHEMA=<openapi RC1> STATIC_RC1_FIXTURES=<zip Static> TV1_HTTP_PYTHON=<python> \
AI_HARNESS_PYTHON=<python> TV3_SCHEMA_DIR=<AI_RC2> [TV3_SNAPSHOT_VECTORS=<RC2_original.json>] \
node --import tsx --test tests/integration/internal-services.http.test.ts
```
Python cần các gói của `services/judge/requirements-http-dev.txt` và `services/ai-harness/requirements.txt`. Test nhánh `assess 200 + replay 409` bị bỏ qua nếu thiếu `TV3_SNAPSHOT_VECTORS`.
