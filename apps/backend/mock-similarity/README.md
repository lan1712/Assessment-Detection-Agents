# Mock Similarity Adapter (Issue #22, W23-TV6-03)

Mock của dịch vụ Similarity (Nhóm 1.1) theo mục 2 đề Nhóm 1.2, chạy local, không gọi Live. Chỉ dùng module built-in của Node (không thêm package).

## Chạy
```
node mock-similarity-server.mjs --port 8099          # [--polls 2] [--post-mode ...] [--get-mode ...] [--scenario default|all_low|mixed]
node --test "test/*.test.mjs"                        # 55 test (27 + 28); log: logs/similarity_unknown_recovery.log
node tools/gen-fixtures.mjs [--check]                # sinh / kiểm fixture bàn giao (tất định)
```
Lưu ý: truyền thư mục (`node --test test/`) không chạy được trên Node 22; dùng glob có dấu nháy như trên.

## Hợp đồng (mục 2.1–2.3)
`POST /api/v1/similarity/scans` body `{assignment_id, language, template_code, submissions:[{submission_id, student_id, source_code}]}` → `202 {scan_id, status:"processing"}`.
`GET /api/v1/similarity/scans/{scan_id}` (poll 3–5 giây) → `processing` rồi `done` + `results[]` (`max_similarity`, `risk_level`, `matched_with_submission_id`, `matched_lines`, `ai_explanation`, `report_url`).

**Giả định (contract không nêu, cần nhóm 1.1 xác nhận):** `language` ∈ {python, cpp}; trạng thái `failed`; 401/403/429/503 và `Retry-After`; ngưỡng rủi ro của mock (≥70 high, ≥40 medium) chỉ để mô phỏng, ngưỡng thật do Nhóm 1.2 cấu hình.

## Dùng adapter
```js
import { SimilarityAdapter } from './similarity-adapter.mjs';
const a = new SimilarityAdapter('http://127.0.0.1:8099', { stateFile: './state.json' });   // host ngoài loopback bị chặn (LiveCallBlocked)
a.loadJobs();                                                                               // sau restart
const job = await a.submit('BT01', [{ submission_id: 'sub_001', student_id: 'SV01', source_code: '...' }], { language: 'python', templateCode: 'def solve():\n    pass' });
const results = await a.wait(job);                                                          // { sub_001: { max_similarity, risk_level, report_url, ... } }
```

## Quy tắc xử lý lỗi
| Tình huống | Kết quả | Gửi lại? |
|---|---|---|
| Lỗi trước khi kết nối (`ECONNREFUSED`) | `POST_FAILED_NOT_SENT` | An toàn |
| Đã gửi mà timeout / đứt / 5xx / `202` thiếu `scan_id` / process chết giữa POST | `POST_UNKNOWN`, `wait()` bị chặn | **Không tự gửi.** Chỉ `resolveUnknown(job, scanId, evidence)` hoặc `resend(job, {confirmNotReceived:true, evidence})` do người xác nhận với nhóm 1.1 |
| POST 4xx (kể cả 401/403) | `POST_REJECTED` | Sửa rồi gửi mới |
| GET: 401/403 | `FAILED` (`AuthError`), dừng | Sửa cấu hình |
| GET: 429/503 | Chờ `max(Retry-After, backoff 5s·2ⁿ⁻¹ ≤ 60s)`, tối đa 5 lần, vượt hạn poll thì dừng | Tự hỏi lại (GET, không POST) |
| GET: `failed` | `FAILED` (`RemoteFailed`), giữ `scan_id` | — |
| GET: 3 timeout liên tiếp | `TIMEOUT`, giữ `scan_id` | — |
| Quá 15 phút | `TIMEOUT` | — |
| Kết quả sai (thiếu/trùng/lạ bài, sai chủ bài, điểm ngoài 0–100, `high` thiếu match/dòng, không match mà điểm ≠ 0) | `FAILED`, `MalformedResponse` kèm mã | — |

Restart: `stateFile` lưu trạng thái job, `scan_id`, hạn poll tuyệt đối, số lỗi GET liên tiếp. **Không lưu `source_code`**, nên `resend()` sau restart bị từ chối (xác minh rồi tạo job mới).

## Chế độ lỗi của mock
`post-mode`: `ok | hang_after_store | drop_after_store | drop_before_store | http500_after_store | malformed_202 | auth_401`
`get-mode`: `ok | hang | stuck | malformed_json | malformed_done | failed | auth_error | throttle | throttle_always | drop_member | duplicate_member | student_mismatch | score_out_of_range | high_missing_lines`

## Ánh xạ sang DB (giả định A7, schema bản REVIEW)
`dbStatus(job)` / `toAttemptRow(job, ctx)` chiếu job lên `scan_attempts` (6 trạng thái; chi tiết vào `error_code`, `recovery_json`). `FAILED` do `remote_failed` → `FAILED`; mọi lỗi kỹ thuật khác → `TECHNICAL_FAILED`.

## Fixture bàn giao cho TV3/TV5 (`fixtures/`)
`sim_post_202`, `sim_scan_processing`, `sim_scan_done` (response contract) · `sim_scan_failed` (GIẢ ĐỊNH) · `sim_job_done`, `sim_job_post_unknown` (trạng thái Job) · `sim_attempt_done`, `sim_attempt_post_unknown` (dòng `scan_attempts`). `sim_scan_done` và `sim_job_post_unknown` trùng khớp từng byte với bản nhóm cung cấp.

## Demo #41
`report_url` mở được trang HTML mẫu: `GET /reports/{scan_id}/{submission_id}` (do mock phục vụ).
