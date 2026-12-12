# AI Harness — W23-TV3-01 (Issue #7, REVIEW)

PoC local của AI Harness. Python mục tiêu 3.12. Chỉ Mock, không kết nối LLM thật, Database, Redis hoặc dịch vụ Live. Không thay thế contract RC2, không cho phép chấm/công bố điểm. G0 OPEN.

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

Không ghi credentials hoặc venv vào Git. Lite Pack, schema RC2 và offline toolkit giữ ở ngoài repo.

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
- `/health/ready`: 503 `not_ready`, UUID epoch test và instance ID riêng cho app. Cố ý không trả `ready` vì chưa có assessment/reservation/safety gate.
- Thiếu/sai key: 401; config thiếu hoặc mode LIVE: không khởi động.
- `/internal/v1/assess`: chưa triển khai (404); không mở Swagger/OpenAPI public. Chưa có production auth/error parity. Không dùng local key làm credential thật.

## 4. Phạm vi và bàn giao

`src/providers/`: interface nhỏ và scripted Mock Provider, thích nghi từ hành vi MockLLM của toolkit gốc. `src/api/`: hai health routes; `src/config.py`: fail-closed local config; `tests/`: synthetic fixture mới và unit/HTTP tests. Không nhập tài liệu, schema hoặc code toolkit nội bộ nguyên khối. Không kết nối network từ Provider.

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

Chạy từ thư mục module, trong venv có `jsonschema`. Đặt `TV3_SCHEMA_DIR` thành đường dẫn tới thư mục AI_RC2 được cấp riêng. Các lệnh dưới dùng PowerShell.

```powershell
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
