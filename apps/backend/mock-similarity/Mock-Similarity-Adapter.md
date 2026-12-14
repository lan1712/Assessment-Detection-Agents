# Báo cáo: Xây dựng Mock Similarity Adapter (Issue #22, W23-TV6-03)

Ngày: 2026-12-11 (ICT), đúng hạn chót. Trạng thái: **mã và test hoàn tất trong sandbox của trợ lý; chưa chạy trên máy của bạn; chưa có review độc lập; Issue chưa được đóng.**

## 1. Phạm vi và ràng buộc
* Thư mục: `apps/backend/mock-similarity/`. Phụ thuộc: W23-TV6-01. Contract bên ngoài (mục 2 đề Nhóm 1.2) không đổi. Không gọi Live: adapter chặn mọi host không phải loopback (`LiveCallBlocked`).
* Chỉ dùng module built-in của Node, không thêm package.
* Đầu vào đã dùng: mục 2.1–2.3 đề Nhóm 1.2 (body POST, GET, cách dùng kết quả); đặc tả kịch bản `Similarity_Mock_Scenarios_v1.0.json` (MOCK-01…16); `schema.prisma` và `schema_bootstrap_REVIEW.sql` (bản REVIEW, chưa là baseline); hai fixture do nhóm cung cấp.

## 2. Hành vi
| Thao tác | Kết quả |
|---|---|
| `POST /api/v1/similarity/scans` body `{assignment_id, language, template_code, submissions[{submission_id, student_id, source_code}]}` | `202` + `{"scan_id","status":"processing"}` |
| `GET /api/v1/similarity/scans/{scan_id}` (poll 3–5 giây) | `processing`, sau đó `done` + `results[]` |
| Kết quả theo `submission_id` | `{ [submission_id]: result }`; cặp `sub_001`/`sub_014` đúng JSON mẫu |
| `report_url` | mở được `GET /reports/{scan_id}/{submission_id}` (demo #41) |

**POST_UNKNOWN:** đã gửi mà chưa rõ server có nhận (timeout, đứt kết nối, 5xx, `202` thiếu `scan_id`, hoặc process chết giữa POST) → `POST_UNKNOWN`; adapter KHÔNG tự gửi lại và chặn `wait()`. Lối thoát duy nhất do người xác nhận với nhóm 1.1: `resolveUnknown(job, scanId, evidence)` hoặc `resend(job, {confirmNotReceived:true, evidence})`. Bằng chứng và lịch sử các lần gửi được ghi vào `recovery_json`. Lỗi trước khi kết nối (`ECONNREFUSED`) là `POST_FAILED_NOT_SENT`, an toàn để gửi lại.

## 3. Kiểm thử
* **Lệnh:** `node --test "test/*.test.mjs"` (thư mục `apps/backend/mock-similarity/`). `node --test test/` (truyền thư mục) không chạy được trên Node 22.
* **Môi trường của bạn:** OS, Node.js
* **Kết quả trên máy của bạn:** 
PS C:\Users\Admin\Assessment-Detection-Agents\apps\backend\mock-similarity> node --test "test/*.test.mjs"
▶ Body POST theo mục 2.1 đề Nhóm 1.2
  ✔ adapter gửi đúng assignment_id, language, template_code, submissions[source_code] (33.3636ms)
  ✔ validator POST từ chối body thiếu/sai các field của mục 2.1 (1.051ms)
  ✔ log và state file KHÔNG chứa source_code (24.7972ms)
✔ Body POST theo mục 2.1 đề Nhóm 1.2 (60.097ms)
▶ Quy tắc kết quả theo schema DB (MOCK-01..08, 15)
  ✔ MOCK-04 high-missing-lines: từ chối batch (HIGH_MISSING_LINES), giữ scan_id, không POST lại (9.2531ms)
  ✔ MOCK-05 missing-member: từ chối batch (MISSING_MEMBER), giữ scan_id, không POST lại (5.4928ms)
  ✔ MOCK-06 duplicate-member: từ chối batch (DUPLICATE_MEMBER), giữ scan_id, không POST lại (5.1232ms)
  ✔ MOCK-07 student-mismatch: từ chối batch (STUDENT_MISMATCH), giữ scan_id, không POST lại (5.5615ms)
  ✔ MOCK-08 score-out-of-range: từ chối batch (SCORE_OUT_OF_RANGE), giữ scan_id, không POST lại (4.4113ms)
  ✔ MOCK-01 all-low: mọi bài low, qua validator (5.8569ms)
  ✔ MOCK-02 mixed-risk: có đủ low/medium/high, high có dòng cụ thể (6.0121ms)
  ✔ MOCK-03 grounded-high: cặp mẫu high kèm matched_lines + ai_explanation cho AI Harness (4.6274ms)
  ✔ MOCK-15 singleton: không match, 0, [] hợp lệ (3.4561ms)
  ✔ validator: các tổ hợp vi phạm CHECK similarity_results bị từ chối đúng mã (0.9328ms)
  ✔ ngưỡng rủi ro là cấu hình (mục 2.3 "vượt ngưỡng cài đặt"), mặc định của mock chỉ mô phỏng (0.428ms)
✔ Quy tắc kết quả theo schema DB (MOCK-01..08, 15) (51.8403ms)
▶ GET failed / xác thực / giới hạn tải (MOCK-09, 13, 14)
  ✔ MOCK-09 remote-failed: dừng, giữ scan_id, ánh xạ FAILED (5.3386ms)
  ✔ MOCK-14 auth-error (GET 401): dừng ngay, không thử lại (4.1983ms)
  ✔ MOCK-14 auth-error (POST 401): PostRejected, server không lưu gì (2.9347ms)
  ✔ MOCK-13 429/503: tôn trọng Retry-After, backoff có chặn, vẫn ra kết quả, chỉ 1 POST (8.8347ms)
  ✔ MOCK-13 throttle kéo dài: số lần thử lại bị chặn (7.3922ms)
  ✔ MOCK-13 Retry-After vượt ngân sách: dừng ngay, không ngủ (3.4053ms)
  ✔ MOCK-10 always-processing: hạn mặc định 15 phút (207.9051ms)
✔ GET failed / xác thực / giới hạn tải (MOCK-09, 13, 14) (240.3808ms)
▶ Lưu bền & restart (MOCK-11, 12, 16)
  ✔ MOCK-16 restart giữa polling: cùng scan_id, hạn poll giữ nguyên, không POST lại (10.464ms)
  ✔ MOCK-11 process chết giữa lúc POST: nạp lại là POST_UNKNOWN, không tự gửi lại (821.6752ms)
  ✔ MOCK-12 số lỗi GET liên tiếp được lưu bền qua restart (493.4509ms)
  ✔ profile không khớp khi nạp lại bị chặn (5.1759ms)
✔ Lưu bền & restart (MOCK-11, 12, 16) (1331.2264ms)
▶ Ánh xạ sang scan_attempts (giả định A7)
  ✔ DONE: attempt_no=1, mốc thời gian ISO, trạng thái thuộc 6 giá trị DB (10.3437ms)
  ✔ POST_UNKNOWN rồi resend có xác nhận: attempt_no=2, lịch sử ghi lại, mới có POST thứ hai (6.0289ms)
  ✔ resolveUnknown có bằng chứng: ghi vào recovery_json, không POST lại (6.9506ms)
✔ Ánh xạ sang scan_attempts (giả định A7) (23.5187ms)
▶ Mock server theo contract v1
  ✔ POST trả 202, scan_id, status processing (khớp fixture) (28.3797ms)
  ✔ GET processing rồi done, đúng fixture (8.8377ms)
  ✔ sub_001 đúng JSON mẫu của đề (7.4756ms)
  ✔ request sai bị từ chối và không lưu (6.8548ms)
  ✔ report_url mở được trang báo cáo mẫu (demo #41) (6.7972ms)
  ✔ report không bị chèn HTML từ student_id/submission_id (5.6094ms)
✔ Mock server theo contract v1 (65.2585ms)
▶ Adapter: luồng thường
  ✔ submit + wait, poll 3–5 giây, kết quả theo submission_id (10.5817ms)
  ✔ pollIntervalMs ngoài 3000–5000 bị từ chối (2.933ms)
  ✔ POST bị từ chối 422 (5.3806ms)
  ✔ scan_id không tồn tại -> ScanNotFound (5.5193ms)
  ✔ không gọi Live: host không phải loopback bị chặn (0.6585ms)
✔ Adapter: luồng thường (25.4797ms)
▶ POST_UNKNOWN: không tự gửi lại
  ✔ timeout sau khi server đã lưu (321.0144ms)
  ✔ kết nối bị đứt sau khi server đã lưu (3.7311ms)
  ✔ kết nối bị đứt trước khi server lưu (client không phân biệt được) (2.9334ms)
  ✔ HTTP 500 sau khi server đã lưu (2.8762ms)
  ✔ 202 nhưng thiếu scan_id (3.6ms)
  ✔ kết nối bị từ chối (chưa gửi) -> PostNotSent, an toàn để gửi lại (2.7363ms)
  ✔ recovery: resolveUnknown(scan_id) nối lại polling, không POST lại (6.4113ms)
  ✔ recovery: resend chỉ chạy khi có xác nhận chưa-nhận (6.1321ms)
✔ POST_UNKNOWN: không tự gửi lại (351.8147ms)
▶ GET: timeout, sai cấu trúc
  ✔ timeout từng request -> retry rồi ScanTimeout (633.5165ms)
  ✔ kẹt ở processing -> quá hạn tổng (deadline) (18.1874ms)
  ✔ GET trả không phải JSON -> MalformedResponse (4.456ms)
  ✔ GET done sai cấu trúc -> MalformedResponse, không POST lại (4.6637ms)
  ✔ lỗi kết nối khi GET (server tắt) -> ScanTransportError (4.9256ms)
✔ GET: timeout, sai cấu trúc (666.0725ms)
▶ Validator
  ✔ fixture hợp lệ đều qua (0.7483ms)
  ✔ các biến thể sai cấu trúc đều bị từ chối (2.4838ms)
  ✔ POST response sai (0.4613ms)
✔ Validator (3.8503ms)
ℹ tests 55
ℹ suites 10
ℹ pass 55
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1825.6468

* **Log UNKNOWN/recovery:** `logs/similarity_unknown_recovery.log` (tạo lại mỗi lần chạy; sự kiện `post_unknown`, `unknown_resolved_with_scan_id`, `resend_confirmed`, `post_not_sent`, `poll_resumed`…)

**Đã chạy trong sandbox của trợ lý (tham khảo, KHÔNG thay thế lần chạy của bạn):** Linux, Node v22.23.5.

| Lệnh | Exit | Kết quả |
|---|---|---|
| `node --test "test/*.test.mjs"` (5 lần liên tiếp) | 0 (cả 5) | 55 test, 55 pass, 0 fail; khoảng 2,8–3,0 giây mỗi lần |
| `node tools/gen-fixtures.mjs --check` | 0 | 8/8 fixture trùng đầu ra của mock |
| `node --check` cho mọi `.mjs` | 0 | Không lỗi cú pháp |
| 8 phép đột biến (xem dưới) | 1 (đúng kỳ vọng) | Mỗi phép làm 1–8 test đỏ |

Lưu ý trung thực về quá trình: lần chạy kiểm tra độ ổn định đầu tiên dùng sai lệnh (`node --test test/`), cho kết quả giả "fail"; đã phát hiện, sửa lệnh và chạy lại toàn bộ. Test mới phát hiện thêm một lỗi của mock (sub_001 luôn "giống" sub_014 kể cả khi sub_014 không có trong lô) và đã sửa.

**Đột biến đã thử (test phải đỏ):** (M1) process chết giữa POST không thành POST_UNKNOWN; (M2) bỏ kiểm đúng chủ bài; (M3) bỏ qua Retry-After; (M4) reset hạn poll khi resume; (M5) bỏ quy tắc `high` thiếu dòng; (M6) `wait()` đi tiếp khi POST_UNKNOWN; (M7) coi timeout POST là "chưa gửi"; (M8) không lưu số lỗi GET liên tiếp. Cả 8 đều bị bắt.

### Độ phủ theo đặc tả kịch bản
| MOCK | Nội dung | Test |
|---|---|---|
| 01–03 | all-low, mixed-risk, grounded-high | file `extra`, mục "Quy tắc kết quả" |
| 04 | high thiếu dòng khớp | `HIGH_MISSING_LINES` |
| 05, 06 | thiếu / trùng bài | `MISSING_MEMBER`, `DUPLICATE_MEMBER` |
| 07 | sai chủ bài | `STUDENT_MISMATCH` |
| 08 | điểm 120 | `SCORE_OUT_OF_RANGE` |
| 09 | GET failed | `RemoteFailed`, giữ scan_id |
| 10 | luôn processing | dừng sau 15 phút |
| 11 | POST mất phản hồi | file gốc (timeout/đứt/500/202 sai/recovery) + process chết giữa POST |
| 12 | 3 timeout GET liên tiếp | file gốc + số lỗi lưu bền qua restart |
| 13 | 429/503 | Retry-After, backoff có chặn, vượt ngân sách |
| 14 | 401/403 | GET → `AuthError`; POST → `PostRejected` |
| 15 | singleton | không match, 0, `[]` hợp lệ |
| 16 | restart giữa polling | cùng scan_id, hạn poll giữ nguyên, không POST lại |

Nhóm test: file gốc 27 (mock theo contract 6, adapter luồng thường 5, POST_UNKNOWN 8, GET lỗi 5, validator 3); file bổ sung 28 (body POST 3, quy tắc kết quả 11, GET failed/auth/throttle 7, lưu bền 4, ánh xạ DB 3).

## 4. Fixture bàn giao cho TV3/TV5 (`fixtures/`)
| File | Nội dung |
|---|---|
| `sim_post_202`, `sim_scan_processing`, `sim_scan_done` | response đúng contract |
| `sim_scan_failed` | **giả định** (contract không nêu `failed`) |
| `sim_job_done`, `sim_job_post_unknown` | trạng thái Job của adapter |
| `sim_attempt_done`, `sim_attempt_post_unknown` | dòng `scan_attempts` tương ứng (giả định A7) |

`sim_scan_done` và `sim_job_post_unknown` trùng khớp từng byte với bản nhóm cung cấp. Tất cả do `tools/gen-fixtures.mjs` sinh và kiểm bằng `--check`.

## 5. Liên kết demo #41
Bảng điểm cần `risk_level` và `report_url`; mock cung cấp cả hai. Phần hiển thị thuộc nhóm khác, chưa kiểm ở đây. Địa chỉ thật của `report_url` là `<dia-chi-nhom-1.1>` (chưa biết); mock dùng `localhost`.

## 6. Giả định và điều chưa rõ (cần nhóm 1.1 / owner xác nhận)
1. `language`: chỉ `python` có trong đề; `cpp` là suy đoán theo Judge.
2. Trạng thái `failed`, mã 401/403/429/503 và `Retry-After`: contract không nêu; mock mô phỏng theo hướng thận trọng (chỉ hỗ trợ `Retry-After` dạng số giây).
3. Ngưỡng `risk_level` (≥70 high, ≥40 medium) chỉ là mô phỏng; đề nói ngưỡng do Nhóm 1.2 cấu hình.
4. Quy tắc kết quả (`high` cần match và dòng; không match thì điểm 0 và không dòng; đúng chủ bài) lấy từ CHECK trong `schema_bootstrap_REVIEW.sql` (bản REVIEW) và được **tái hiện bằng tay trong validator**, chưa kiểm trên MySQL. Lưu ý từ TV2-02: DDL do Prisma sinh không có CHECK và khác collation so với bootstrap.
5. Ánh xạ trạng thái sang `scan_attempts` (A7), đặc biệt `FAILED` / `TECHNICAL_FAILED`, là lựa chọn của adapter, cần owner xác nhận.
6. Chưa có G0-06 và bảng J01–J11: không tạo fixture riêng cho J01–J11, và chưa biết tên trạng thái của G0-06 có khác `JobState` ở đây không.
7. Chưa nối vào stage `SIMILARITY` của W23-TV6-02. Lưu bền là file JSON mức mock (không khóa đồng thời, không lưu `source_code` nên không `resend()` sau restart).
8. Chưa gọi dịch vụ thật (đúng yêu cầu): hành vi thật của nhóm 1.1 khi mất phản hồi POST chưa được kiểm chứng. Có nên bắt buộc idempotency key hay API tra cứu theo khóa client không là câu hỏi cho nhóm 1.1 (qua kênh nội bộ).

## 7. Checklist nghiệm thu
[x] Mock theo JSON mẫu mục 2: POST `202` + `scan_id`, GET đến `done`, kết quả theo `submission_id`.

[x] Test timeout, phản hồi sai cấu trúc, `POST_UNKNOWN`; không tự gửi lại khi chưa rõ.

[x] Contract tests và log xử lý UNKNOWN/recovery (trong sandbox).

[x] Ghi lệnh, exit code, blocker từ lần chạy thật trên máy bạn.

[ ] Bàn giao fixture cho TV3/TV5 ⟦điền mục 4⟧.

[ ] Review độc lập thực tế (chưa có). Chỉ đóng Issue #22 sau khi có bằng chứng và review.
