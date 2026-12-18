# AI Harness — Assessment API và Gemini qua Worker (#52, #53, REVIEW)

PoC local của AI Harness trên Python 3.12. Worker và FastAPI mặc định dùng Mock. Mục 12 mô tả chế độ Gemini riêng cho demo. Mục 11 mô phỏng Gemini với một bài tự tạo. Không kết nối Database, Redis hoặc công bố điểm. G0 OPEN.

## 1. Setup (Windows Git Bash)

Từ root repository:

```bash
cd services/ai-harness
py -3.12 -m venv .venv  # chỉ tạo nếu chưa có
source .venv/Scripts/activate
python --version
```

PoC đã được kiểm tra với Python 3.12.10 trên Windows. Các phiên bản trong `requirements.txt` là candidate cho môi trường PoC và vẫn chờ nhóm review.

Nếu vừa tạo venv, lấy các gói từ wheelhouse nhóm cung cấp hoặc làm theo hướng dẫn của nhóm để cấu hình registry được phép. Khi dùng wheelhouse, thay đường dẫn dưới đây bằng thư mục chứa các gói và dependency gián tiếp do nhóm cung cấp:

```bash
python -m pip install --no-index --find-links "/duong/dan/wheelhouse-da-duyet" -r requirements.txt
```

Nếu dùng registry, cấu hình pip chỉ dùng nguồn được nhóm cho phép rồi chạy `python -m pip install -r requirements.txt`. Kiểm tra các phiên bản đã cài và tính tương thích trong venv:

```bash
python -m pip show fastapi pydantic uvicorn jsonschema pytest httpx
python -m pip check
```

Giữ thông tin đăng nhập, venv và Lite Pack gốc ngoài Git. Repo private đã có [bộ schema, prompt và dữ liệu kiểm thử](../../contracts/ai-harness/README.md). Chạy PowerShell từ `services/ai-harness` để dùng bộ này. Harness đọc biến môi trường của tiến trình và không tự nạp `.env`.

## 2. Kiểm thử và demo Mock Provider

```bash
python -m pytest -q
python -c "from pathlib import Path; from src.providers.mock_provider import MockProvider; p=MockProvider.from_file(Path('tests/fixtures/mock_responses.json')); print([p.generate('synthetic prompt')['status'] for _ in range(5)])"
```

Kết quả demo mong đợi: `['OK', 'TIMEOUT', 'RATE_LIMIT', 'INVALID_JSON', 'AUTH_ERROR']`. Lần thứ sáu raise `ValueError('fixture exhausted')`. Mỗi instance có cursor riêng. Prompt không được phân tích; script điều khiển output. `INVALID_JSON` ở đây là nhãn lỗi giả lập, không phải lỗi parser mạng thật. Candidate chưa phải điểm chính thức; không validate rubric ở task này. Interface `generate(prompt)` chỉ phục vụ PoC, không thay chữ ký provider cuối cùng trong LLD.

## 3. Chạy FastAPI local

Trong Git Bash (đang ở module và venv):

```bash
export AI_HARNESS_MODE=MOCK
export AI_HARNESS_LOCAL_KEY=$(python -c 'import secrets; print(secrets.token_hex(32))')
export AI_HARNESS_LOCAL_EPOCH=$(python -c 'import uuid; print(uuid.uuid4())')
python -m uvicorn src.main:create_app --factory --host 127.0.0.1 --port 8000
```

Chỉ bind loopback. Key và epoch vừa tạo là dữ liệu test cục bộ, không phải provider API key hoặc deployment epoch chính thức. Không commit/đăng log key. Để kiểm tra bằng tay trong cùng terminal Git Bash, dừng server foreground bằng Ctrl+C rồi chạy server nền như sau:

```bash
python -m uvicorn src.main:create_app --factory --host 127.0.0.1 --port 8000 &
SERVER_PID=$!
# Đợi log báo startup complete trước khi gửi request.
curl -i -H "X-Internal-API-Key: $AI_HARNESS_LOCAL_KEY" http://127.0.0.1:8000/health/live
curl -i -H "X-Internal-API-Key: $AI_HARNESS_LOCAL_KEY" http://127.0.0.1:8000/health/ready
curl -i http://127.0.0.1:8000/health/ready
kill "$SERVER_PID"
unset AI_HARNESS_LOCAL_KEY AI_HARNESS_LOCAL_EPOCH AI_HARNESS_MODE
```

- `/health/live`: 200 nếu key local hợp lệ.
- `/health/ready` trả 503 `not_ready` khi chỉ cấu hình health. Xem mục 7 để bật assessment với dữ liệu giả.
- Thiếu/sai key: 401; config thiếu hoặc mode LIVE: không khởi động.
- `/internal/v1/assess` trả 503 khi chưa bật kịch bản Mock và request đã xác thực có X-Request-ID hợp lệ. Swagger và OpenAPI public đều tắt.

## 4. Phạm vi và bàn giao

`src/providers/` chứa Mock Provider đọc phản hồi có sẵn. `src/api/` xử lý health và assessment. `src/config.py` kiểm tra cấu hình local. Provider Mock không gọi mạng. Dùng schema và mẫu RC2 tại `contracts/ai-harness` trong cùng bản checkout.

PoC scoring #19 và hướng dẫn bàn giao nằm ở mục 6. Task #25 phụ trách sinh câu hỏi Viva. Reviewer của PoC local là TV4 và TV6.

## 5. Evidence và Prompt Pipeline local (W23-TV3-02, Issue #13)

Chạy từ `services/ai-harness/` trong venv Python 3.12 đã chuẩn bị ở trên.

```bash
python -B -m pytest -q -p no:cacheprovider
python -B -m src.assessment.mock_pipeline A tests/fixtures/evidence_synthetic.json tests/fixtures/mock_responses.json
python -B -m src.assessment.mock_pipeline B tests/fixtures/evidence_synthetic.json tests/fixtures/mock_responses.json
python -B -m src.assessment.mock_pipeline C tests/fixtures/evidence_synthetic.json tests/fixtures/mock_responses.json
```

Mỗi lần chạy dùng một Mock Provider mới và in trạng thái từ fixture.
A đưa đề, source và rubric vào prompt. B thêm evidence sandbox và static.
C đưa sandbox, static và similarity vào ba kết quả tool giả lập, tách khỏi phần đề, source và rubric.
Instructions được định nghĩa trong builder. Source và evidence được đưa vào dưới dạng dữ liệu JSON.

Fixture là dữ liệu synthetic đã được lọc trước dành cho demo local. Builder kiểm tra
các nhóm bắt buộc, kiểu dữ liệu JSON và các tên trường cấm trong evidence được chọn.
Test kiểm tra cả trường hợp thiếu evidence, input sai và việc từ chối xảy ra trước
khi Mock Provider lấy phản hồi. Đầu ra demo là trạng thái mock. Fixture đã qua
validation để TV4 đánh giá A/B/C thuộc bước TV3-03 (#19).

### Kết quả kiểm thử local ngày 09/12/2026

- Python 3.12.10 trên Windows. Lệnh pytest ở trên chạy với
  `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`, cho kết quả 43 pass, exit 0.
  Còn một cảnh báo deprecation Starlette/HTTPX từ bộ test health của TV3-01.
- Demo A, B và C đều in `MOCK OK`, exit 0.
- CLI trả exit 1 khi thiếu similarity ở C hoặc khi rubric sai kiểu ở A.
- `git diff --check` trả exit 0. AI DevKit lint offline chưa chạy được vì cache
  npm thiếu package (`ENOTCACHED`).

## 6. TV3-03 — Kiểm tra điểm và bàn giao mẫu offline (#19)

Chạy PowerShell từ `services/ai-harness` trong venv có `jsonschema`. Giữ nguyên vị trí tương đối của `schemas`, `config` và `prompts` trong bộ thư mục chung.

```powershell
$env:TV3_SCHEMA_DIR = (Resolve-Path '../../contracts/ai-harness/schemas').Path
$f = 'tests/fixtures/scoring'
python -B -m pytest -q -p no:cacheprovider
foreach ($m in 'A','B','C','OFFICIAL') {
    python -B -m src.assessment.score_mock $m "$f/input.json" "$f/scripts.json" $env:TV3_SCHEMA_DIR
}
python -B -m src.assessment.score_mock A "$f/input.json" "$f/invalid_ref.json" $env:TV3_SCHEMA_DIR
```

**Vũ (TV4).** `validated.json` chứa bốn kết quả cho cùng mẫu synthetic `tv3_sum_01`. Dùng ba record A/B/C để thử ánh xạ #26. Lấy `method`, `repair_rounds`, `source_mode` từ record và tạo `scores` bằng các cặp `criterion_key: score` trong `output.criterion_scores`. `viva_count` là độ dài `output.viva_questions`. Với fixture hợp lệ dùng `status=VALID`, với ca `invalid_ref.json` dùng `status=INVALID`, `scores=null` và mã lỗi từ CLI. Mẫu smoke này có ID riêng. Để tạo run JSONL thật, ghép đúng bài và rubric của manifest, run plan, trace và Ground Truth độc lập. Số liệu ví dụ không dùng để kết luận chất lượng AI.

**Tài (TV6).** Dùng trường `output` của record C/OFFICIAL để thử luồng nhận kết quả local. Rubric mẫu có correctness tối đa 6.00. Worker fixture cung cấp 4.50, khớp 3/4 trọng số test. Harness kiểm lại, giữ 4.50 và cộng style 3.00 thành 7.50. A/B giữ điểm của mock, không repair. C/OFFICIAL chỉ yêu cầu lại phần sai, dùng chung tối đa hai lượt sửa trong một lần chạy. CLI chỉ in kết quả khi kiểm tra thành công.

**Giới hạn PoC.** Source và kết quả Judge là dữ liệu mô phỏng. Evidence ref trong mẫu trỏ tới nhóm dữ liệu theo phương pháp. Kiểm tra feedback chặn khối code có hàng rào Markdown và nguyên văn source của fixture. Reviewer vẫn cần đọc nội dung để phát hiện lộ lời giải diễn đạt lại. Câu vấn đáp rủi ro cao do script test cung cấp để kiểm tra phạm vi dòng. Có thể tiếp tục cùng lượt chấm offline từ checkpoint local khi gặp lỗi transport.

**Kiểm chứng ngày 10/12/2026.** Python 3.12.10, đủ schema local, pytest 66 pass, exit 0; một cảnh báo Starlette/HTTPX từ test health cũ. CLI A/B/C/OFFICIAL lần lượt trả 8.00, 7.00, 7.50, 7.50 và exit 0. Ca A tham chiếu similarity trả `EVIDENCE_REFERENCE_INVALID`, exit 1 như dự kiến.

### Kiểm chứng local ngày 11/12/2026

Runner nhận snapshot T6 hoặc input synthetic rút gọn của CLI. Với B/C/OFFICIAL, phần sandbox phải có hình dạng evidence RC2 và khớp source. Runner kiểm thứ tự, ID, số dòng test, số AC, verdict đầu tiên bị lỗi và điểm theo rubric. CE yêu cầu toàn bộ test NOT_RUN và metrics null. IE dừng trước Mock Provider. Với B, điểm trả về vẫn là điểm candidate đã validate.

Khi thử transport retry của C/OFFICIAL, truyền cùng đường dẫn `--run-state` từ lần gọi đầu tiên. Mỗi lần chấm độc lập dùng một đường dẫn mới. Nếu bỏ tùy chọn này, CLI chạy một lần trong bộ nhớ. Checkpoint chỉ dùng local cho mock, lưu các thành phần đã validate, số lượt sửa và lỗi đang chờ. Script cho lần retry bắt đầu từ thành phần đang chờ. Khi cần mô phỏng mức cấp thấp hơn hai lượt, đặt `--repair-limit 0` hoặc `1` ngay từ đầu và giữ nguyên khi retry.

```powershell
$state = Join-Path $env:TEMP ("tv3-" + [guid]::NewGuid() + ".json")
python -B -m src.assessment.score_mock C "$f/input.json" "$f/scripts.json" $env:TV3_SCHEMA_DIR --run-state $state
```

Đầu ra A/B/C/OFFICIAL vẫn khớp `validated.json`. Với ca 3/5 và correctness tối đa 6.00, Harness xác nhận điểm Worker 3.60 rồi cộng style 3.00 thành 6.60. Review độc lập TV4/TV6 còn mở.

**Chuẩn bị #25.** `tests/fixtures/viva/high_risk_sum.json` ghép với source của `tests/fixtures/scoring/input.json`. Hai câu mock bám dòng 2 và có đáp án kỳ vọng cho giảng viên. Chạy riêng ca high hợp lệ, thiếu đoạn dòng, đoạn vượt source, câu hỏi ngoài đoạn nghi chép và medium bằng lệnh dưới.

```powershell
python -B -m pytest -q -p no:cacheprovider tests/unit/test_scoring.py -k viva_handoff
```

**Viva mock #25.** Từ module, chạy `python -B -m src.viva.demo $env:TV3_SCHEMA_DIR --method C` (hoặc `OFFICIAL`). Demo dùng cùng runner scoring. Lượt yêu cầu Viva chỉ nhận nội dung và số dòng của các đoạn đã kiểm tra. Mỗi phương pháp trả hai câu cho dòng 2 của source synthetic và dùng 0 lượt repair, exit 0. Đáp án thuộc phần giảng viên.

Fixture scan ở PR #45 dùng dòng 12–34. Source hai dòng của demo này thuộc mẫu khác. Để test liên module, TV6 cần cung cấp source và kết quả scan của cùng submission. G0 OPEN.

## 7. Assessment HTTP API cho Worker (#52)

### Kiểm tra bằng Node và Uvicorn

Từ `services/ai-harness`, dùng Python 3.12 trong venv và Node 24. Dùng bộ dữ liệu trong chính repo để kiểm tra HTTP.

```powershell
$toolkit = (Resolve-Path '../../contracts/ai-harness').Path
$env:TV3_SCHEMA_DIR = Join-Path $toolkit 'schemas'
$env:TV3_SNAPSHOT_VECTORS = Join-Path $toolkit 'fixtures/RC2_original.json'
& .\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q -s tests/contract/test_worker_http.py
```

Test tự khởi động Uvicorn trên loopback với key tạm, chạy Node gọi HTTP, sau đó tắt server. Dòng kết quả mong đợi chứa `ready 200 | assess 200 | 3 evidence hashes OK | score 5.50 | 2 Viva | replay 409`. Nếu pytest báo skipped, kiểm tra Node và hai biến đường dẫn. Chạy toàn bộ bằng `& .\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q`.

### Ghép Worker local

Dùng đúng một process. Sau khi đặt TV3_SCHEMA_DIR, chạy trong PowerShell trên máy test. Script có sẵn bên dưới dành cho đề có correctness và style, rủi ro thấp. Với rủi ro cao, cần thêm phản hồi Viva khớp source và dòng nghi chép như trong test HTTP.

```powershell
$env:AI_HARNESS_MODE = 'MOCK'
$env:AI_HARNESS_LOCAL_KEY = [guid]::NewGuid().ToString('N')
$env:AI_HARNESS_LOCAL_EPOCH = [guid]::NewGuid().ToString()
$env:AI_HARNESS_MOCK_SCRIPT = (Resolve-Path 'tests/fixtures/scoring/scripts.json').Path
& .\.venv\Scripts\python.exe -B -m uvicorn src.main:create_app --factory --host 127.0.0.1 --port 8000 --workers 1
```

- Trong phiên tích hợp, Worker và Harness dùng chung key nội bộ và epoch đã thống nhất. Không in key, gửi qua chat hay dùng key của nhóm 1.1. Chỉ tạo epoch mới cho phiên thử độc lập.
- Gọi `GET /health/ready` với `X-Internal-API-Key`. Chỉ gửi khi nhận 200, kiểm tra epoch và lấy instance hiện hành. Sau restart phải lấy lại instance.
- Gửi `POST /internal/v1/assess` theo schema chung qua JSON, thêm `X-Request-ID` khớp body. Giới hạn request 4 MiB, response 1 MiB. Trong chế độ mặc định chỉ nhận luồng OFFICIAL với profile MOCK, dữ liệu synthetic và đủ ba evidence. A/B/C tiếp tục chạy offline ở mục 6.
- Worker kiểm lại binding, reservation, kết quả, version và quyền ghi trước T7. Mỗi reservation chỉ dùng một lần. Không tự gửi lại khi mất phản hồi. 401 kiểm tra key, 409 kiểm tra binding hoặc replay, 413 kiểm tra kích thước, 422 kiểm tra input và hạn mức, 503 kiểm tra readiness hoặc lượt đang chạy, 504 kiểm tra deadline.
- Mock dùng phản hồi có sẵn và giới hạn byte bảo thủ để thử ngân sách. Không có hóa đơn hay bằng chứng sử dụng token thật. `usage_complete=false` và `settlement=null` nên Worker không được tự hoàn ngân sách. Chống phát lại chỉ trong bộ nhớ của một instance. Bộ test không xác nhận Worker thật, lưu điểm, LLM thật hoặc G0.

**Đề nghị review độc lập.** TV6 kiểm tra tương thích request, hash, reservation, replay và xử lý kết quả. TV4 kiểm tra rubric, các dòng chứng cứ, repair và Viva. TV1 đối chiếu verdict và tính đúng của dữ liệu Judge. Không đưa bộ tài liệu hay fixture riêng vào PR.

### Bằng chứng local ngày 13/12/2026

Python 3.12.10, Node 24.14.1 và schema RC2 được cấp riêng. Lệnh `python -B -m pytest -p no:cacheprovider -q` trả exit 0, 150 test qua, không bỏ qua test. Có một cảnh báo deprecation của Starlette TestClient với httpx. `python -B -m pip check` và `node --check tests/contract/mock_worker.mjs` đều trả exit 0.

Smoke HTTP nằm trong 150 test trên. Khi chạy riêng, Node nhận 200 từ readiness và assessment, đối chiếu đủ ba hash, nhận 5.50 điểm theo kịch bản và hai câu Viva. Gửi lại cùng reservation trả 409. Test bổ sung đã phát hiện ký tự chuyển trang có thể làm lệch số dòng. Sau khi sửa, cả khâu kiểm tra và trích đoạn Viva chỉ tính xuống dòng LF hoặc CRLF. Cần đối chiếu với Worker của TV6 trước nghiệm thu tích hợp.

## 8. Demo chấm điểm, tự kiểm tra và Viva (#53)

Chạy trong PowerShell tại `services/ai-harness`. Chương trình chỉ đọc dữ liệu synthetic và các phản hồi có sẵn. Không thực thi bài nộp.

```powershell
$toolkit = (Resolve-Path '../../contracts/ai-harness').Path
$env:TV3_SCHEMA_DIR = Join-Path $toolkit 'schemas'
$env:TV3_SNAPSHOT_VECTORS = Join-Path $toolkit 'fixtures/RC2_original.json'
& .\.venv\Scripts\python.exe -B -m src.viva.demo $env:TV3_SCHEMA_DIR --method OFFICIAL --risk high --simulate-repair
& .\.venv\Scripts\python.exe -B -m src.viva.demo $env:TV3_SCHEMA_DIR --method OFFICIAL --risk low --prompt-version v2
& .\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q -s
```

Mẫu cộng hai số dùng ba nguồn chứng cứ Judge, Static và Similarity. Judge quyết định 4,50 điểm correctness, Mock cho 3,00 điểm style theo rubric. Cả hai lượt đều được 7,50/10. Lượt high mặc định dùng v3, mô phỏng một feedback lộ lời giải, sửa riêng feedback một lần và trả hai câu Viva bám dòng 2. Lượt low dùng v2, không sửa và không có Viva. Mẫu HTTP ở mục 7 dùng dữ liệu Judge khác nên đạt 5,50.

### Bàn giao và đề nghị review

- **Tài (TV6)** kiểm tra Worker với `POST /internal/v1/assess` ở mục 7. Harness nạp `config/prompt_registry.json` và kiểm SHA-256 của từng file `prompts/v*.effective.md` theo byte gốc khi khởi động. Chốt `prompt_version` và `prompt_sha256` tương ứng trước khi tính `snapshot_sha256` và tạo reservation. Giữ phiên bản và hash khi thử lại. Sai cặp trả 409 `PROMPT_MISMATCH` trước khi dùng reservation. Mẫu RC2 có hash tạm nên test tính lại trong bộ nhớ. Không sửa bộ gốc.
- **Vũ (TV4)** đối chiếu `tests/fixtures/scoring/` và `tests/fixtures/viva/high_risk_sum.json`. Kiểm tra A/B dùng v1, C/OFFICIAL dùng v2 hoặc v3. C/OFFICIAL cho phép tối đa hai lượt sửa trong hạn mức được cấp. Khi hết lượt, API trả 422 `VALIDATION_EXHAUSTED` và không trả điểm một phần. Đối chiếu cả lỗi timeout, rate limit và xác thực trong `tests/contract/test_assess.py`.
- **Chỉ giảng viên** được xem câu hỏi và đáp án kỳ vọng trong `lecturer_questions` của demo và `assessment.viva_questions` của API. Không chuyển nguyên response cho sinh viên. Cờ high chỉ gợi ý cần xem lại. Kiểm tra bằng mẫu văn bản có thể bỏ sót cách diễn đạt khác hoặc chặn nhầm. Nếu phát hiện dữ liệu nhạy cảm trước khi gọi Mock, API trả 422 `SAFETY_REVIEW_REQUIRED`.

### Kiểm chứng ngày 14/12/2026

Python 3.12.10 và Node 24.14.1. Hai lệnh demo và lệnh pytest ở trên đều trả exit 0. Có 190 test qua, không test nào bị bỏ qua, một cảnh báo Starlette TestClient về httpx. `python -B -m pip check` và `node --check tests/contract/mock_worker.mjs` trả exit 0. Test HTTP dùng Worker mô phỏng trên loopback, nhận 200, đối chiếu ba hash và nhận 409 khi gửi lại cùng reservation.

Chỉ xác nhận phạm vi Mock. Chờ review độc lập, ghép Worker thật và phê duyệt provider cùng phạm vi dữ liệu trước khi thử LLM thật. G0 OPEN.

## 9. Kiểm thử giao tiếp Gemini cho #53

Từ `services/ai-harness`, đặt `TV3_SCHEMA_DIR` như mục 8. Chạy các lệnh sau bằng PowerShell.

```powershell
& .\.venv\Scripts\python.exe -B -m src.assessment.grade_v1 $env:TV3_SCHEMA_DIR --method A
& .\.venv\Scripts\python.exe -B -m src.assessment.grade_v1 $env:TV3_SCHEMA_DIR --method C
& .\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q tests/unit/test_grade_v1.py
```

CLI dùng `httpx.MockTransport` và dữ liệu synthetic trong `tests/fixtures`. Trường `target_model` cho biết model đích `gemini-3.1-flash-lite` của request mô phỏng. Trường `source_mode` vẫn là `MOCK`. Chương trình tách chỉ dẫn khỏi bài nộp, đọc JSON trả về và chạy cùng bộ kiểm tra điểm của #53. CLI không đọc API key, không gửi dữ liệu qua mạng và không thay đổi Worker hay FastAPI.

- A chỉ xét đề, source và rubric. Kịch bản trả 8,00/10, không tạo Viva.
- C dùng ba nguồn chứng cứ đã xử lý. Judge quyết định correctness. Kịch bản trả 7,50/10 và hai câu Viva dành cho giảng viên.

Ngày 14/12/2026, cả hai lệnh demo trả exit 0. Lệnh `python -B -m pytest -p no:cacheprovider -q -s --tb=short` trả exit 0 với 208 test qua, trong đó có 18 test giao tiếp Gemini. Có một cảnh báo Starlette/httpx. Test bao gồm lỗi xác thực, timeout, quá hạn mức, chuyển hướng, JSON trùng trường, thiếu chứng cứ và sửa feedback.

Các điểm trên do kịch bản cung cấp. Chưa xác minh khả năng tương thích của schema với model thực tế. Các CLI này chỉ dùng Mock. Không lưu khóa trong Git.

## 10. Ghép Worker với Gemini mô phỏng (#53)

Từ thư mục module, đặt hai biến đường dẫn như mục 7. Chạy thử bằng Node và Uvicorn trên máy local.

```powershell
& .\.venv\Scripts\python.exe -B -m pytest -q -s -p no:cacheprovider tests/contract/test_worker_http.py
```

Test chạy hai lần với cùng request Worker mô phỏng. Mặc định `SCRIPT` đọc trực tiếp kịch bản. Chế độ `GEMINI` dựng ba request generateContent cho style, feedback và Viva, nhận phản hồi qua HTTP giả lập trong bộ nhớ rồi kiểm tra schema và điểm. Cả hai giữ nguyên DTO và profile MOCK, trả 5,50 điểm và hai câu Viva. Gửi lại cùng reservation trả 409.

Để Tài ghép Worker local, thêm dòng dưới trước lệnh khởi động Uvicorn ở mục 7. Giữ `AI_HARNESS_MODE=MOCK` và chọn kịch bản khớp bài. Không cần API key Google. Đặt lại giá trị `SCRIPT` rồi khởi động lại để trở về mặc định.

```powershell
$env:AI_HARNESS_MOCK_ADAPTER = 'GEMINI'
```

Kiểm chứng local bằng `python -B -m pytest -q -p no:cacheprovider -s --tb=short` trả exit 0, 218 test qua, một cảnh báo Starlette/httpx. Đã sửa lỗi thiếu trạng thái OK của phản hồi Viva trong demo C và bổ sung test cho cả hai CLI. Chưa chạy Worker thật hay gọi Google. Cần review độc lập và xác nhận phạm vi provider của mentor cho #53.

## 11. Demo Gemini offline trên bài tự tạo (#53)

Chạy từ `services/ai-harness` với `TV3_SCHEMA_DIR` đã đặt như mục 8. CLI bắt buộc có `--mock`, dùng `httpx.MockTransport` và không đọc API key. Cờ cũ `--live-free-tier` bị từ chối. Chế độ ở mục 12 chỉ dùng qua Worker.

```powershell
& .\.venv\Scripts\python.exe -X utf8 -B -m src.assessment.gemini_demo $env:TV3_SCHEMA_DIR --method C --mock
```

CLI kiểm tra SHA-256 của bài cộng hai số và dùng kịch bản synthetic cục bộ. Với C, ba lượt giả lập tạo điểm style, feedback và hai câu Viva. Kết quả có `source_mode=MOCK`, tổng 7.50, không sửa. Đổi sang `--method A` để kiểm tra một lượt baseline. Chỉ giảng viên xem đầu ra đầy đủ. Điểm mẫu không đánh giá chất lượng Gemini thật.

## 12. #53 · Gemini qua Worker cho demo MVP

Đường gọi là Worker → `POST /internal/v1/assess` → Gemini. Worker chỉ biết khóa nội bộ. Không dùng CLI ở mục 11 để gọi thật. Không chạy provider thật trong CI. Mặc định vẫn là Mock.

### Điều kiện trước khi bật

1. Dùng `TV3_SCHEMA_DIR` ở mục 7. Cả `ai_assessment_request` và `t6_evidence_snapshot` trong `contracts/ai-harness/schemas` đã hỗ trợ `GEMINI`. Nếu gặp `GEMINI_SCHEMA_REQUIRED`, kiểm tra nhánh và đường dẫn, rồi khởi động lại Harness với đúng bộ schema. Giữ nguyên provider thực tế khi gửi yêu cầu.
2. TV6 gửi OFFICIAL, provider GEMINI, model_id `gemini-3.1-flash-lite`, temperature/top_p/seed và price_schedule_sha256 bằng null, cost_micro_usd trong granted là chuỗi `"0"`. Tính lại profile_sha256, snapshot_sha256 và cả hai binding. Dùng epoch chung, đọc instance từ readiness và cấp reservation mới. Điều chỉnh timeout của adapter theo deadline vì có nhiều lượt gọi. Readiness kiểm tra cấu hình cục bộ, không gọi Google.
3. Duyệt thủ công từng bài synthetic và profile Mock Similarity trước khi đưa vào danh sách cho phép. Không dùng dữ liệu thật, nội dung nội bộ hoặc tự động duyệt bài vừa nộp. Với JSON snapshot thuần của mẫu đã kiểm tra, chạy tại `services/ai-harness` để lấy mã duyệt.

```powershell
$sample = Read-Host 'Duong dan snapshot synthetic da duyet'
& .\.venv\Scripts\python.exe -B -c "import json,sys; from src.providers.gemini_worker import sample_digest; print(sample_digest(json.load(open(sys.argv[1],encoding='utf-8-sig'))))" $sample
```

Mã trên ràng buộc ngôn ngữ, nội dung bài và đề, danh sách tiêu chí cùng hash profile Similarity. Thay một trong những dữ liệu này cần duyệt lại. Không gửi ID, hidden test, diagnostics, giải thích Similarity hay chỉ dẫn riêng của toolkit tới Gemini. Feedback chỉ nhận đề và mã nguồn. Viva chỉ nhận đoạn trích đã khoanh vùng.

### Chạy bằng PowerShell 7 sau khi đủ điều kiện

Dùng dự án [Free Tier](https://ai.google.dev/gemini-api/docs/billing) riêng chưa liên kết thanh toán. Không liên kết billing trong suốt demo. Dùng key mới nếu từng lộ khóa. Dùng token OAuth ngắn hạn, giới hạn quyền đọc [billingInfo](https://docs.cloud.google.com/billing/docs/reference/rest/v1/projects/getBillingInfo) và [getKeyString](https://docs.cloud.google.com/api-keys/docs/reference/rest/v2/projects.locations.keys/getKeyString) trên dự án thử nghiệm. Không cung cấp hai khóa này cho Worker, FE hay chat.

Trong terminal riêng của Harness đã cấu hình `AI_HARNESS_LOCAL_KEY`, `AI_HARNESS_LOCAL_EPOCH` và `TV3_SCHEMA_DIR` như mục 7, chạy thủ công:

```powershell
Remove-Item Env:AI_HARNESS_MOCK_SCRIPT, Env:AI_HARNESS_MOCK_ADAPTER -ErrorAction SilentlyContinue
$env:AI_HARNESS_MODE = 'GEMINI'
$env:GEMINI_MODEL = 'gemini-3.1-flash-lite'
$env:GEMINI_PROJECT_NUMBER = Read-Host 'Project number'
$env:GEMINI_KEY_ID = Read-Host 'Key ID (khong phai gia tri key)'
$env:AI_HARNESS_SYNTHETIC_SHA256 = Read-Host 'SHA-256 da duyet, cach nhau bang dau phay, khong co khoang trang'
try {
    $env:GEMINI_API_KEY = Read-Host 'Gemini key' -MaskInput
    $env:GEMINI_VERIFY_TOKEN = Read-Host 'Google OAuth access token' -MaskInput
    & .\.venv\Scripts\python.exe -B -m uvicorn src.main:create_app --factory --host 127.0.0.1 --port 8000
} finally {
    Remove-Item Env:GEMINI_API_KEY, Env:GEMINI_VERIFY_TOKEN -ErrorAction SilentlyContinue
}
```

Trước từng lượt sinh, Harness yêu cầu billingEnabled=false, không có tài khoản thanh toán liên kết và key khớp dự án. Không xác minh được thì trả 503 FREE_TIER_UNVERIFIED. Kiểm tra này không khóa được thay đổi thanh toán đồng thời. Hạn mức được kiểm tra cục bộ theo byte, không phải báo cáo token hay hóa đơn Google.

Worker giữ mã lỗi và không ghi điểm khi nhận lỗi. 422 SYNTHETIC_SAMPLE_REQUIRED hoặc GEMINI_PROFILE_REQUIRED yêu cầu kiểm tra lại dữ liệu. 503 GEMINI_QUOTA_EXCEEDED, GEMINI_AUTH_ERROR, GEMINI_UNAVAILABLE và 504 PROVIDER_TIMEOUT phải được báo rõ. Không gửi lại cùng reservation. Nếu cần dự phòng, dừng tiến trình, chạy lại mục 7 với MODE=MOCK và cấp snapshot, binding, reservation mới. Ghi rõ kết quả mô phỏng.

Test tại `tests/contract/test_assess.py` đọc trực tiếp bộ schema đã cấu hình và giả lập HTTP tới Google. Chỉ ca kiểm tra lỗi `GEMINI_SCHEMA_REQUIRED` mới loại `GEMINI` khỏi bản sao tạm của từng schema. Đây là bằng chứng kiểm tra adapter, không xác nhận chất lượng model, trạng thái tài khoản Google hay nghiệm thu toàn bộ Worker.

### Kiểm tra với adapter TV6 trong repo

Từ `services/ai-harness`, đặt `TV3_SCHEMA_DIR` và `TV3_SNAPSHOT_VECTORS` như mục 7. Dùng Node 24 và bản checkout đã review có `apps/backend/src/integrations/ai-harness/ai-harness-adapter.ts` cùng dependency `tsx` đã cài. Có thể trỏ tới checkout khác để giữ nguyên nhánh đang làm.

```powershell
$env:TV6_BACKEND_DIR = (Resolve-Path '../../apps/backend').Path
& .\.venv\Scripts\python.exe -B -m pytest -q -s tests/contract/test_assess.py -k tv6_gemini_adapter
```

Hai ca này chạy adapter TypeScript qua HTTP tới Uvicorn trên loopback. Test thay thế các cuộc gọi Google bằng phản hồi giả trong bộ nhớ. Không cần khóa thật. Nếu thiếu `TV6_BACKEND_DIR`, pytest bỏ qua hai ca.

- Ca thành công kiểm tra binding, ba hash evidence, điểm 5,50 và hai câu Viva.
- Ca hết quota khi tạo Viva phải trả `503 GEMINI_QUOTA_EXCEEDED`. Worker không được lưu điểm dở dang hoặc tự chuyển sang Mock.
- Trong cả hai ca, gửi lại cùng reservation phải trả `409 RESERVATION_REPLAY`.

Khi thay đổi schema dùng chung, TV2 và TV6 cần đối chiếu lại cả hai file. TV6 kiểm tra mã lỗi và giới hạn thời gian. Kiểm thử này chưa chạy BullMQ, ghi DB hoặc thao tác trên web.

Ngày 15/12/2026, dùng adapter TV6 tại `62b0b4c`, Node 24.14.1 và đủ ba biến đường dẫn trên. Lệnh `python -B -m pytest -p no:cacheprovider -q --tb=short` trả exit 0 với 261 test qua, 0 bỏ qua và một cảnh báo Starlette/httpx. CLI ở mục 11 trả exit 0 với `--mock`, từ chối `--live-free-tier` với exit 2. Không gọi Google.
