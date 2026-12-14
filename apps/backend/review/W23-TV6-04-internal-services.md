# W23-TV6-04 — Tích hợp các Internal Services (Judge/Static, AI Harness) — báo cáo kiểm thử cục bộ

Ngày: 2026-12-13 (ICT). Issue: #28. Nhánh: [W23-TV6-04]. Cơ sở: `origin/main` `0d1a717`.
Trạng thái: **kiểm thử cục bộ hoàn tất trong sandbox của trợ lý; chưa chạy trên máy owner; review độc lập chưa có. Issue giữ mở, G0 vẫn OPEN.**

## 1. Phạm vi và ủy quyền
Theo trao đổi: triển khai adapter theo contract RC1/RC2 và đối chiếu Job DTO với TV2. **Có:** adapter Judge/Static và AI Harness (TypeScript, không thêm package), test fixture-only, smoke với server HTTP thật chạy local. **Không có:** nối Worker/BullMQ, ghi DB, gọi Live, native sandbox, đổi schema/contract. Không đưa dữ liệu riêng vào Git.

## 2. Đầu vào
| Đầu vào | Ghi chú |
|---|---|
| `origin/main` `0d1a717` | gồm TV1-04 (PR #68) và AI Harness assess (PR #75) |
| PR #73 `95eda45` | chỉ đọc: tạo job JUDGE/STATIC khi nộp bài |
| OpenAPI RC1 (riêng) | sha256 `1f54625d…ef80` |
| ZIP fixture Static (riêng) | sha256 `c69a80ee…52e4` |
| `AI_RC2.zip` (riêng) | sha256 `0d60efd1…` |
| `TV3-TV6-28.zip` (riêng, TV3 gửi 14/12) | sha256 `b53f16a9…`; gồm `fixtures/RC2_original.json` (sha256 `61368429…D3AD`, khớp README TV3), `setup.ps1` (đã đọc: chỉ xác minh hash, tạo script Mock từ fixture trong repo, đặt biến môi trường), `README.md`. Không chạy `setup.ps1` (PowerShell); smoke tự dựng script Mock tương đương |
| `TV2_DB_Handoff_for_TV6_REVIEW.zip` | sha256 `f3379b1c…`; `schema.prisma` và SQL trùng byte với bản đã dùng trước |
| Bộ Request/Response nhóm 1.1 | dùng ở mục 7 |

## 3. Môi trường (sandbox, tham khảo)
Linux, Node v22.23.5 (repo yêu cầu Node 24), Python 3.12.3, `npm ci --ignore-scripts --engine-strict=false`. Prisma client chưa sinh nên `tsc` toàn dự án báo lỗi sẵn có (module `@prisma/client`); **0 lỗi ở file mới**.

## 4. Lệnh và kết quả
| Lệnh | Exit | Kết quả |
|---|---|---|
| Judge `pytest` mức 1 (không env riêng) | 0 | 86 passed, 4 skipped |
| Judge mức 2 (`RUN_RC1_INTEGRATION=1`, RC1 + Static ZIP) | 0 | 137 passed, 1 skipped |
| Judge mức 3 (thêm `RUN_HTTP_INTEGRATION=1`) | 0 | **175 passed** (khớp README TV1-04) |
| AI Harness `pytest` với `TV3_SCHEMA_DIR=AI_RC2`, không có `TV3_SNAPSHOT_VECTORS` | 0 | 121 passed, 29 skipped |
| AI Harness `pytest` **đủ** `TV3_SCHEMA_DIR` + `TV3_SNAPSHOT_VECTORS` (main `0d1a717`) | 0 | **150 passed, 0 skipped**, 1 cảnh báo Starlette/httpx (khớp kết quả TV3) |
| Backend `node --import tsx --test tests/unit/*.test.ts` | 0 | 30 tests: 29 pass, 1 skip (kiểm chéo Python cần env) |
| Adapter: unit + fixture (`internal-dispatch`, `internal-adapters`), có `AI_HARNESS_PYTHON` | 0 | **26 passed, 0 skipped** |
| Smoke server thật, đủ env riêng gồm `TV3_SNAPSHOT_VECTORS` | 0 | **14 passed, 0 skipped** (gồm `assess 200` + replay 409 qua adapter) |
| Smoke server thật, không đặt env | 0 | skip sạch, 0 test chạy |
| Độ ổn định: unit + fixture x8 lần | 0 (cả 8) | 26/26 mỗi lần |
| Độ ổn định: smoke server thật x5 lần (bản có vectors) | 0 (cả 5) | 14 pass, 0 skip mỗi lần; không còn server sót. Trước khi có vectors: 5/5 lần 13 pass, 1 skip |
| Đột biến assertion `assess 200` (kỳ vọng 3 câu Viva thay vì 2) | 1 (đúng kỳ vọng) | 1 test đỏ, chứng minh assertion thật sự chạy |
| Đột biến adapter (10 phép, có lần chạy đối chứng 26/26) | 1 (đúng kỳ vọng) | Mỗi phép làm đỏ 1–2 test: bỏ reject `execution_epoch` NULL, cho `generation` 3, cho token âm, bỏ kiểm identity Judge, bỏ kiểm thứ tự test, bỏ kiểm binding AI, nhận validation chưa PASSED, coi mọi lỗi kết nối là "chưa gửi", bỏ chặn host ngoài loopback, bỏ kiểm `request_id` AI |
| `mock-similarity` sau patch contract v1 (`SIM_CONTRACT_DIR`) | 0 | 58 passed |
| `job_dto_diff.mjs` (schema TV2 handoff) | 0 | 27/27 cột, 4 loại job, không thiếu/thừa |

Smoke server thật phủ: Judge Mock (AC/WA/CE) với 3 request fixture RC1, Static OK/PARTIAL cho C++ và Python (parse_status, metrics, diagnostics khớp fixture RC1), 401/422/413 từ server thật; AI Harness: live 200, ready 503 `not_ready` khi chưa bật assessment, ready 200 khi bật script + schema, assess 503 `NOT_READY`, 401, 422 `INVALID_REQUEST`, và **assess 200** (OFFICIAL, `total_score` `5.50`, `tool_coverage` 3 với 3 `result_sha256` hợp lệ, 2 `viva_questions` có `evidence_lines` trong phạm vi source) rồi **replay 409 `RESERVATION_REPLAY`** khi gửi lại cùng reservation. Server được tự khởi động và tắt; không còn cổng nào lắng nghe.

Lưu ý quá trình: lần chạy đột biến đầu tiên dùng bản sao sai độ sâu thư mục (test không thấy fixture trong repo) nên cho số fail giả; đã phát hiện, chạy lại đúng kèm lần đối chứng, số liệu trên là của lần chạy lại.

## 5. Đối chiếu Job DTO với TV2
**Khớp:** `buildJobRecord()` của TV6-02 trùng đủ 27 cột `jobs` cho JUDGE/STATIC/SIMILARITY/ASSESS. `createMany` của PR #73 gán đủ 12 cột bắt buộc (không NULL, không default), không có cột lạ; các cột còn lại đều nullable.

| Trường | Contract | DB (`jobs`) | Xử lý trong adapter |
|---|---|---|---|
| `job_id` | UUID | `id` | `job_id = jobs.id`, từ chối nếu không phải UUID |
| `generation` | ≥ 1 (RC1) | `ck_jobs_2`: 1..2 (RC2 cũng 1..2) | reject ngoài 1..2 |
| `fencing_token` | chuỗi `^[0-9]+$` | `BIGINT ≥ 0` (`ck_jobs_3`) | BigInt -> chuỗi; reject âm hoặc > 2⁶³-1. Token khởi tạo 0 (PR #73) hợp lệ với contract |
| `deployment_epoch` | UUID, bắt buộc | `execution_epoch` NULL được | `deployment_epoch = execution_epoch`; **NULL -> reject dispatch**, không gọi mạng (TV2 đã xác nhận) |
| `submission_id` | UUID | NULL được theo stage (`ck_jobs_1`) | JUDGE/STATIC bắt buộc có, và không có `scan_batch_id` |

### Phát hiện cần TV2/TV6 quyết (job_key)
1. **PR #73 tạo `job_key = <STAGE>:<submission_id>:gen1`, và PoC TV6-02 sinh `…:gen<N>` theo từng generation.** LLD-01/LLD-02 (T9) quy định retry là CAS `FAILED -> PENDING_DISPATCH` trên **cùng logical job**, chỉ tăng `generation` và token. Hệ quả: hậu tố `:gen1` sẽ lệch sau retry (key nói gen1, cột nói gen2); nếu Worker sinh key mới cho gen2 thì tạo thêm logical job cho cùng một subject.
2. `uq_jobs_1` chỉ ràng buộc `UNIQUE(job_key)`; nó **không** tự bảo đảm một job mỗi subject/batch. Bảo đảm này chỉ đúng khi `job_key` được sinh tất định và **không chứa generation**.
3. Đề xuất (chờ TV2/Nghĩa): `job_key` cố định (không `gen`, hoặc hậu tố chỉ là nhãn tạo ban đầu và không bao giờ sinh lại); Worker dùng `dispatchKey(job) = <job.id>:g<generation>` cho BullMQ. Adapter đã có `dispatchKey`; test xác nhận key DB giữ nguyên còn dispatch key đổi.
4. Token khởi tạo: PR #73 dùng 0, PoC TV6-02 dùng 1. Cần LLD-03 (lease/fencing) làm rõ ai tăng token và khi nào.

## 6. Khác biệt giữa các service
- **Readiness:** Judge Mock `/health/ready` 200 (readiness của Mock local, không phải Native Judge); AI Harness trả 503 khi chưa bật assessment. Adapter xử lý cả hai; chính sách chung (đề xuất 200/503) chờ TV1-TV3.
- **Lỗi:** Judge `Error` có `request_id` cấp ngoài, không có identity job; AI `ai_error` để `request_id` trong `error` kèm `attempt`. Adapter đọc cả hai và kiểm `request_id` khớp request (AI). Với Judge, TV6 correlate bằng `request_id` + context Worker (TV1 xác nhận).
- Judge server hiện không có đường kích hoạt 503 qua HTTP; 500/503 của Judge được kiểm bằng stub loopback (nhãn rõ trong test), không phải server TV1.

## 7. Bộ Request/Response nhóm 1.1 (Similarity)
Bộ trong gói qua validator của `mock-similarity` (bản main): POST request, `processing`, `done` đều PASS. Ghi nhận cho bước đồng bộ sau (chưa làm trong task này): header `X-API-Key` (khác `X-Internal-API-Key`), `report_url` dạng `https://example.com/…`, `matched_lines` `{3,4}` trên source 4 dòng, trong khi mock đang trả 12–34.

## 8. Bằng chứng theo loại
| Loại | Phạm vi |
|---|---|
| Smoke server thật | Judge/Static (TV1-04); AI Harness: health, not-ready, lỗi, assess 200 và replay 409 |
| Fixture-only | Job DTO -> request tái tạo đúng 5 cặp fixture Judge RC1; response chấp nhận qua kiểm identity; `technical_error.json` -> `ServiceError` |
| Stub loopback | Ánh xạ lỗi 500/503, JSON sai, sai identity/thứ tự test, timeout, kết nối bị từ chối; hình dạng response AI 200/409 |
| Chưa chạy | Không còn mục nào trong phạm vi task này bị bỏ qua khi đủ đầu vào riêng. Chưa kiểm: Worker thật, Job DTO ghi DB, E2E, G0 |

## 9. Blocker và giới hạn
1. ~~Thiếu `TV3_SNAPSHOT_VECTORS`~~ — **đã gỡ** (TV3 gửi `RC2_original.json` ngày 14/12; 150/150 và smoke 14/14). Lưu ý: nếu dùng nhánh PR #76 của TV3 thì cần thêm `config/prompt_registry.json` và `prompts/v1,v2,v3.effective.md` đúng bộ; bản này chỉ kiểm trên `main` `0d1a717`.
2. Quyết định `job_key`/retry (mục 5) chờ TV2/TV6; adapter không thay đổi DB nên chưa bị chặn.
3. Chưa nối Worker/BullMQ, chưa ghi kết quả (T4) và fencing/lease ở DB; không có bằng chứng E2E.
4. Chưa chạy trên Node 24, MySQL 8.4 hay Redis. Trên Windows, README TV3 cảnh báo Static có thể trả 503 dù ready 200 (thiếu `resource`); chạy Judge/Static trên Ubuntu WSL; test backend tích hợp hiện có (cần DB) không chạy trong sandbox.
5. Adapter kiểm identity và cấu trúc cần thiết, **không** thay thế validate đầy đủ theo schema RC1/RC2 (chưa có thư viện JSON Schema trong backend).
6. Hợp đồng RC1/RC2 là bản review, không phải baseline đã duyệt; phiên bản phụ thuộc là candidate.

## 10. Bàn giao review
Đề nghị review độc lập (người review:nghia1408, huytpd1501, lan1712) qua kênh nội bộ. Chưa có kết quả review. Báo cáo này không đóng Issue và không tuyên bố G0 PASS.
