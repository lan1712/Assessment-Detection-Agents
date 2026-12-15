# Báo Cáo Tiến Độ Thực Hiện — Task MVP-TV6-04 (Worker Pipeline & Native Judge Integration)

- **Mã hạng mục**: `MVP-TV6-04`
- **Thành viên phụ trách**: TV6 (Backend Worker & Queue Pipeline)
- **Repository**: `https://github.com/lan1712/Assessment-Detection-Agents`
- **Nhánh Git**: `feature-mvp-tv6-04-worker`
- **Commit SHA**: `f1fe398f6f20c76f44413dd0426ed967e428baf9` (`f1fe398`)
- **Pull Request**: `#74` (https://github.com/lan1712/Assessment-Detection-Agents/pull/74)
- **Trạng thái**: **Hoàn thành (100% PASS — Đã nghiệm thu E2E & Runtime Cleanup)**
- **Ngày cập nhật**: 15/12/2026

---

## 1. Mục tiêu hạng mục
Nâng cấp Worker Pipeline từ chế độ giả lập (`WORKER_MODE=MOCK`) sang chế độ thực thi thực tế (`WORKER_MODE=SANDBOX`), tích hợp trực tiếp với **Native Judge** trên hạ tầng Isolate Linux thông qua kết nối nội bộ bảo mật, đồng thời duy trì toàn bộ cơ chế chịu lỗi, khóa đồng thời (`fencing_token`), và khả năng kiểm thử hồi quy (`MOCK` regression).

---

## 2. Các hạng mục đã triển khai

### 2.1. Hỗ trợ chế độ `WORKER_MODE=SANDBOX` & Xử lý lỗi/Retry
- **Cấu hình & Định tuyến (`apps/backend/src/processing/pipeline.ts`, `apps/backend/src/processing/policy.ts`)**:
  - Bổ sung nhánh `WORKER_MODE=SANDBOX` sử dụng `JUDGE_URL` và `JUDGE_API_KEY` tách biệt hoàn toàn với `AI_HARNESS_LOCAL_KEY`.
  - Kích hoạt `allowNonLocal: true` trong `SANDBOX` mode để giao tiếp qua SSH tunnel nội bộ (`127.0.0.1:8011`) tới Native Judge VM.
  - Duy trì hàng đợi đơn luồng (`concurrency: 1`) cho `JUDGE` và `STATIC` nhằm kiểm soát tải tài nguyên sandbox.
- **Chính sách Retry & Bảo vệ toàn vẹn dữ liệu (`apps/backend/src/processing/jobs.ts`, `apps/backend/src/integrations/judge/judge-adapter.ts`)**:
  - Phân loại chặt chẽ lỗi HTTP theo hợp đồng RC1: `401`, `413`, `422`, `500` không retry; `503` (`JUDGE_UNAVAILABLE`) và lỗi mạng (`TransportNotSent` / `TransportUnknown` ở stage idempotent `JUDGE`/`STATIC`) được đưa vào hàng đợi `RETRY_WAIT` với exponential backoff.
  - Bảo vệ ghi đè dữ liệu cũ bằng `generation` (`1..2`), `execution_epoch`, và `fencing_token` (`BigInt` tăng dần theo từng lần cấp lease).

### 2.2. Bộ kiểm thử SANDBOX E2E độc lập
- **`apps/backend/tests/contract/worker.sandbox.mysql.test.ts`**:
  - Kiểm tra nghiêm ngặt các điều kiện an toàn môi trường (disposable MySQL database `worker_sandbox_<12_hex>` trên cổng động `> 10000`, `WORKER_MODE=SANDBOX`, `JUDGE_URL`, `JUDGE_API_KEY`).
  - Nộp 2 bài nộp synthetic thực thi thật (**C++17** `solution.cpp` và **Python** `solution.py`) đọc dữ liệu từ `stdin` (`1 2`) và xuất kết quả ra `stdout` (`3`).
  - Xác minh toàn bộ vòng đời xử lý qua 4 stage (`JUDGE` -> `STATIC` -> `SIMILARITY` -> `ASSESS`) đến khi bài nộp chuyển sang trạng thái `PENDING_REVIEW` mà không làm rò rỉ điểm số trước khi giảng viên công bố.
- **`apps/backend/scripts/worker-sandbox-smoke.py`**:
  - Tự động kiểm tra authenticated readiness (`GET /health/ready` HTTP `200`) và đồng bộ `deployment_epoch` trực tiếp từ Native Judge.
  - Khởi tạo MySQL & Redis disposable, dịch vụ giả lập AI Harness (chuẩn RC2) và Similarity, thực thi test suite và tự động dọn dẹp database/keys sau khi hoàn tất.
  - Giữ nguyên hoàn toàn bộ test hồi quy `tests/contract/worker.mysql.test.ts` và `scripts/worker-smoke.py` ở chế độ `MOCK`.

---

## 3. Kết quả kiểm thử & Bằng chứng nghiệm thu (Evidence)

### 3.1. Kiểm thử Unit & Contract Fault-Handling (PASS)
| Nhóm kịch bản kiểm thử | File & Vị trí xác thực | Kết quả |
|---|---|---|
| Judge HTTP `401` / `413` / `422` / `500` (non-retryable) & `503` (retryable) | `tests/unit/internal-adapters.test.ts:88, :106, :177` | **PASS** |
| Lỗi sai schema hợp đồng -> `ContractViolation` (không đoán retry) | `tests/unit/internal-adapters.test.ts:114` | **PASS** |
| Lỗi kết nối (`TransportNotSent`) & Timeout (`TransportUnknown`) | `tests/unit/internal-adapters.test.ts:137` | **PASS** |
| Chặn worker cũ ghi đè khi stale `generation` / `fencing_token` | `tests/unit/internal-adapters.test.ts:22`, `tests/unit/internal-dispatch.test.ts:20-54` | **PASS** |
| Không công bố evidence & điểm AI trước khi publish | `tests/unit/submission-status.test.ts:10` | **PASS** |

### 3.2. Kiểm thử Full Worker Pipeline E2E (`WORKER_MODE=SANDBOX`)
- **Lệnh thực thi**: `python .\scripts\worker-sandbox-smoke.py`
- **Exit Code**: `0`
- **Deployment Epoch đồng bộ**: `f39c9249-572f-4a70-84c1-5ac790ec3e69`
- **Tổng hợp kết quả**: `2 HTTP 201 (C++17 & Python) | 8 jobs SUCCEEDED | 2 AC | 2 Static OK | 2 PENDING_REVIEW`

| Ngôn ngữ | Submission ID | Stage `JUDGE` (Native Judge) | Runtime / Memory | Stage `STATIC` | Stage `ASSESS` & Trạng thái cuối |
|---|---|---|---|---|---|
| **C++17** | `acb75edc-0419-45c1-b6d1-eafc430903ea` | `AC` (`1/1`, `judge_version: native-mvp-smoke`) | `31 ms` / `376 KiB` | `OK` (`loc: 8`, `fn: 1`) | `SUCCEEDED` -> `PENDING_REVIEW` (`ai_score: 8.00`) |
| **Python** | `2b740087-77d9-4f08-a141-0920b5e5fae3` | `AC` (`1/1`, `judge_version: native-mvp-smoke`) | `38 ms` / `3960 KiB` | `OK` (`loc: 2`, `fn: 0`) | `SUCCEEDED` -> `PENDING_REVIEW` (`ai_score: 8.00`) |

### 3.3. Kiểm tra Post-E2E Runtime Cleanup phía Native Judge VM
- **Trạng thái**: **10/10 PASS**
- Xác nhận `/health/live` & `/health/ready` trả về HTTP `200`, không còn tiến trình Isolate hay thư mục sandbox tồn dư, quota user sạch, service PID ổn định và không ghi nhận cảnh báo cleanup/quarantine trong log.

---

## 4. Hướng dẫn chạy lại kiểm thử cục bộ

1. **Chạy Unit & Integration tests (không cần DB/Judge ngoài)**:
   ```bash
   cd apps/backend
   npm run typecheck
   npm test
   ```

2. **Chạy SANDBOX E2E với Native Judge (yêu cầu SSH tunnel tới cổng `8011` và biến môi trường `JUDGE_URL`, `JUDGE_API_KEY`)**:
   ```powershell
   cd apps/backend
   $env:JUDGE_URL = "http://127.0.0.1:8011"
   $env:JUDGE_API_KEY = "<YOUR_INTERNAL_JUDGE_API_KEY>"
   python .\scripts\worker-sandbox-smoke.py
   ```