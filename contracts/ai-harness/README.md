# AI Harness · Kiểm thử offline nội bộ

Dùng bộ RC2 này trong repo Private. Trước khi công khai repo, rà soát cả lịch sử Git và các nhánh. Giữ nguyên byte của prompt để khớp SHA-256. Bộ này dành cho test offline, không cấp quyền gọi Gemini thật.

## PowerShell từ thư mục gốc repo

Cần Python 3.12, Node 24, dependencies backend và môi trường Python theo README trong services/ai-harness. Với PR #88, dùng phiên bản đã tích hợp thư mục này hoặc trỏ $kit đến thư mục contracts/ai-harness của bản checkout main.

~~~powershell
$kit = (Resolve-Path ./contracts/ai-harness).Path
$env:TV3_SCHEMA_DIR = Join-Path $kit 'schemas'
$env:TV3_SNAPSHOT_VECTORS = Join-Path $kit 'fixtures/RC2_original.json'
$env:TV6_BACKEND_DIR = (Resolve-Path ./apps/backend).Path
$env:PYTHONUTF8 = '1'
$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
Push-Location services/ai-harness
try {
    & ./.venv/Scripts/python.exe -B -m pytest -p no:cacheprovider -q --tb=short
} finally {
    Pop-Location
}
~~~

Mốc 261 test áp dụng cho code PR #88 tại b25ee3e. Số test trên main có thể khác. Không cần khóa Gemini để chạy bộ test này.
