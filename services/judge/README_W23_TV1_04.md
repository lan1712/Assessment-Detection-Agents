# W23-TV1-04 - Judge/Static Local HTTP Integration

## Scope

- Issue: #23.
- Related consumer integration: #28 (TV6).
- Branch: feature-w23-tv1-04.
- Contract: private RC1 (OpenAPI 3.1.0, version 1.1-rc1).
- Synthetic local PoC only.
- G0 remains OPEN.
- Independent review remains pending.

The local HTTP Mock scope was confirmed by the Lead.
Exact dependency versions remain candidates for review.

Judge returns synthetic Mock responses.
Static uses the existing bounded Tree-sitter analyzer.

No native sandbox, compilation, source execution,
host fallback, paid/live provider or deployment
is included.

## Implementation

- src/api/integration.py:
  Judge Mock and Static response mapping.
  Source UTF-8, byte limit and SHA-256 validation.
  Explicit request and technical error classification.
- src/api/contract.py:
  Runtime validation against an external private RC1 contract.
- src/api/boundary.py:
  Request/response schema validation, response identity checks,
  Judge test count, test ID and order validation.
- src/api/http_app.py:
  FastAPI application factory, service authentication,
  bounded JSON request reading and sanitized HTTP errors.
- requirements-http-dev.txt:
  Opt-in local HTTP development dependencies.

The HTTP application uses the existing LocalIntegration
boundary rather than duplicating its validation logic.

## HTTP endpoints

| Method | Path | Local behavior |
|---|---|---|
| POST | /internal/v1/judge | Synthetic Judge AC, WA or CE |
| POST | /internal/v1/static | Bounded Static OK or PARTIAL |
| GET | /health/live | Mock liveness |
| GET | /health/ready | Mock readiness |

All four endpoints require X-Internal-API-Key.

Authentication is checked before POST body validation.
Missing, incorrect or duplicate key headers are rejected.

The application uses constant-time key comparison.
Interactive API documentation and debug mode are disabled.

The Judge Mock verdict is selected when creating the
application, not by executing submitted source.

Static parses source without executing it.

## Validation and error handling

- HTTP request body limit: 4 MiB.
- Source limit: 256 KiB of UTF-8 bytes.
- Source SHA-256 verification.
- Invalid JSON, duplicate JSON fields and non-standard
  JSON constants are rejected.
- Requests and successful responses are validated
  against the private RC1 schemas.
- Response identity is checked against the request.
- Judge test counts, test IDs and result order are checked.

| HTTP status | Error code | Retryable |
|---|---|---|
| 400 | INVALID_JSON | false |
| 401 | UNAUTHORIZED | false |
| 413 | PAYLOAD_TOO_LARGE | false |
| 422 | INVALID_REQUEST | false |
| 500 | INVALID_SERVICE_RESPONSE | false |
| 500 | INTERNAL_ERROR | false |
| 503 | JUDGE_UNAVAILABLE | true |
| 503 | STATIC_UNAVAILABLE | true |

Error responses use the RC1 Error schema with
success=false and a top-level request_id.

Technical failures do not return accepted evidence.
Unexpected internal ValueError exceptions are not
classified as client request validation failures.

The error mapping and retry flags are local PoC
behavior pending consumer alignment and review.

## Local Python interface

Construct RC1Contract using the authorized private
schema path, then pass it to LocalIntegration.

```python
from api.contract import RC1Contract
from api.boundary import LocalIntegration

contract = RC1Contract(schema_path)
service = LocalIntegration(contract)

judge_response = service.judge(
    judge_request,
    verdict="AC",
)

static_response = service.static(static_request)
```

The example assumes schema_path, judge_request
and static_request are already configured.

## HTTP development environment

Tested with Python 3.12.3 on WSL.

Create a separate local virtual environment:

```bash
python3 -m venv "$HOME/.venvs/tv1-04-http"

TV1_HTTP_PYTHON="$HOME/.venvs/tv1-04-http/bin/python"

"$TV1_HTTP_PYTHON" -m pip install \
--only-binary=:all: \
-r services/judge/requirements-http-dev.txt

"$TV1_HTTP_PYTHON" -m pip check
```

The HTTP requirements include the existing Judge
development requirements.

Candidate direct dependency versions:

| Package | Version |
|---|---|
| fastapi | 0.165.2 |
| pydantic | 2.14.4 |
| uvicorn | 0.56.0 |
| httpx | 0.29.0 |
| jsonschema | 4.26.0 |
| referencing | 0.37.0 |
| pytest | 8.3.5 |

Existing Judge requirements remain unchanged.
These are tested local candidates, not approved
production dependency pins or a complete lockfile.

## Private inputs

Run commands from the repository root.

Configure authorized local paths outside the repository:

- CONTRACT_RC1: private RC1 OpenAPI JSON file.
- STATIC_ZIP: private Static fixture ZIP.

The existing Judge fixture directory is:

```bash
JUDGE_FIXTURES="services/judge/tests/contract/fixtures/v1.1"
```

Do not copy private contracts, private fixtures
or credentials into the repository.

## Test modes

### Level 1 - Default regression

Use the existing Judge/Static development environment.

```bash
env -u RUN_RC1_INTEGRATION \
-u RUN_HTTP_INTEGRATION \
-u JUDGE_RC1_SCHEMA \
-u STATIC_RC1_FIXTURES \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$HOME/.venvs/tv1-03/bin/python" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests
```

Verified: 86 passed, 4 modules skipped intentionally.
Exit code 0.

### Level 2 - Local RC1 integration

Requires jsonschema, referencing and the private inputs.

The verified run reused the existing local environments:

```bash
TV1_04_PYTHON="$HOME/.venvs/tv1-03/bin/python"

RC1_SITE="$HOME/.venvs/tv1-03-rc1/lib/python3.12/site-packages"

JUDGE_TEST_PATH="services/judge/src:$RC1_SITE"

env -u RUN_HTTP_INTEGRATION \
RUN_RC1_INTEGRATION=1 \
JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
STATIC_RC1_FIXTURES="$STATIC_ZIP" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH="$JUDGE_TEST_PATH" \
"$TV1_04_PYTHON" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests
```

Verified: 137 passed, 1 HTTP module skipped intentionally.
Exit code 0.

### Level 3 - Full HTTP integration

Requires the separate HTTP development environment
and authorized private inputs.

```bash
TV1_HTTP_PYTHON="$HOME/.venvs/tv1-04-http/bin/python"

RUN_RC1_INTEGRATION=1 \
RUN_HTTP_INTEGRATION=1 \
JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
STATIC_RC1_FIXTURES="$STATIC_ZIP" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$TV1_HTTP_PYTHON" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests
```

Verified: 175 passed, exit code 0.

The full suite includes 38 HTTP integration tests.
HTTP tests use HTTPX ASGITransport.

HTTP integration requires both opt-in flags.
Enabled suites must not silently skip missing
dependencies or required private inputs.

## Local HTTP server

The following is a local consumer startup example.
The underlying application and loopback transport
were verified by the Uvicorn smoke test.

Use only a temporary synthetic API key.

```bash
read -r -s -p "Temporary local Mock API key: " LOCAL_MOCK_KEY
printf '\n'

JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
LOCAL_MOCK_KEY="$LOCAL_MOCK_KEY" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$TV1_HTTP_PYTHON" - <<'PY'
import os

import uvicorn

from api.contract import RC1Contract
from api.http_app import create_app

app = create_app(
    contract=RC1Contract(
        os.environ["JUDGE_RC1_SCHEMA"]
    ),
    api_key=os.environ["LOCAL_MOCK_KEY"],
    mock_verdict="AC",
)

uvicorn.run(
    app,
    host="127.0.0.1",
    port=8765,
    access_log=False,
)
PY

unset LOCAL_MOCK_KEY
```

Local base URL: http://127.0.0.1:8765

The consumer must supply the same temporary key
through X-Internal-API-Key and use authorized
synthetic RC1 request fixtures.

The client must validate response schemas and
request/response identity before accepting evidence.

Stop the server with Ctrl+C after local testing.

Do not expose the service on a public interface,
create a tunnel or use production credentials.

The startup example does not establish cross-machine
connectivity or TV6 Worker integration.

## Verified local HTTP smoke

The Uvicorn loopback smoke completed 7/7 checks:

- GET /health/live: 200.
- GET /health/ready: 200.
- Judge Mock AC: 200.
- Static OK: 200.
- Judge missing key: 401.
- Static missing key: 401.
- Invalid Judge request: 422.

Startup and shutdown passed.
The local listening port was released.
Smoke exit code: 0.

These checks are separate from the 175 pytest tests.

## Consumer handoff

Existing shared fixture smoke:

apps/backend/tests/contract/w23_handoff.py

TV1 and TV6 were verified to use identical committed
versions of this script.

Verified fixture-only evidence:

- Five Judge request/response pairs.
- Four Static responses.

Inspected TV6 remote commit: 200a1fc.

The inspected TV6 integration directory did not
contain a Judge/Static HTTP adapter implementation.

No matching Judge/Static HTTP endpoint or
authentication references were found in the
inspected backend source and tests.

This is a consumer integration blocker at the
inspected remote revision, not proof that TV6
has no unpublished local implementation.

TV1 HTTP Mock and loopback evidence are available.
TV6 adapter runtime integration remains pending.

## Limitations and blockers

- TV6 adapter and Worker E2E integration are unverified.
- No Worker T4 lease/fencing persistence proof.
- No canonical test set hash recomputation.
- Full aggregate verdict and weight validation
  are not implemented at the integration boundary.
- Static style fields remain placeholders.
- Health readiness is synthetic.
- Health authentication/status contract alignment
  remains pending.
- Health 503 behavior is not implemented.
- Incoming request correlation is not implemented.
- Error mapping and retry policy require alignment.
- HTTP body limit tests use a reduced test threshold.
- Judge technical HTTP 503 is verified by injected failure.
- Exact dependency pins require independent review.
- Clean-environment dependency reproduction is pending.
- Native sandbox and security gates are not verified.
- Independent review and Lead acceptance remain pending.

Issue #23 remains OPEN.
G0 remains OPEN.

## Independent localhost client verification

The documented Uvicorn startup example was verified
using two separate terminals in Ubuntu 24.04 WSL2.

- Documented server startup: PASS.
- Loopback listener at 127.0.0.1:8765: PASS.
- Independent HTTPX client: 7/7 PASS.
- Client exit code: 0.
- Graceful server shutdown: PASS.
- No remaining listener on port 8765: PASS.
- Temporary shell key cleanup: PASS.

This verifies the local startup procedure and HTTP
request/response behavior across separate processes.

TV6 adapter runtime and Worker E2E integration
remain unverified.

G0 remains OPEN.
