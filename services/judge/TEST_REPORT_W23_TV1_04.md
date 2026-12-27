# W23-TV1-04 - Local HTTP Integration Test Report

## Identification

- Issue: #23.
- Related issue: #28.
- Branch: feature-w23-tv1-04.
- Existing HEAD: 00a9883.
- Implementation under test: local uncommitted changes.
- Scope: synthetic local PoC.
- G0: OPEN.
- Independent review: pending.

## Environment

- WSL2 / Linux.
- Python: 3.12.3.
- pytest: 8.3.5.
- jsonschema: 4.26.0.
- referencing: 0.37.0.
- tree-sitter: 0.27.0.
- tree-sitter-cpp: 0.23.4.
- tree-sitter-python: 0.25.0.

During the initial pre-HTTP phase, existing local
virtual environments were reused.
A separate HTTP development environment was later
created for the approved local Mock scope.

The full RC1 run used an additional site-packages
directory through PYTHONPATH.

These versions describe the tested environment,
not approved production dependency pins.

## Historical pre-HTTP regression results

| Test group | Passed |
|---|---:|
| Existing Judge/Static baseline | 86 |
| Judge integration | 9 |
| Static integration | 12 |
| Technical error checks | 5 |
| Runtime schema validation | 8 |
| Response semantic validation | 17 |
| Total | 137 |

Final verified full RC1 regression:

- 137 passed.
- 1.95 seconds.
- Exit code 0.

Default regression after opt-in configuration:

- 86 passed.
- 3 RC1 modules skipped intentionally.
- 0.77 seconds.
- Exit code 0.

## Historical pre-HTTP test commands

Run commands from the repository root.

The following commands assume authorized private
paths have already been configured.

### Default regression

```bash
env -u JUDGE_RC1_SCHEMA \
-u STATIC_RC1_FIXTURES \
-u RUN_RC1_INTEGRATION \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$HOME/.venvs/tv1-03/bin/python" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests

echo "Default regression exit code: $?"
```

### Full RC1 regression

```bash
TV1_04_PYTHON="$HOME/.venvs/tv1-03/bin/python"
RC1_SITE="$HOME/.venvs/tv1-03-rc1/lib/python3.12/site-packages"
JUDGE_TEST_PATH="services/judge/src:$RC1_SITE"

RUN_RC1_INTEGRATION=1 \
JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
STATIC_RC1_FIXTURES="$STATIC_ZIP" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH="$JUDGE_TEST_PATH" \
"$TV1_04_PYTHON" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests

echo "Full RC1 regression exit code: $?"
```

### Missing dependency negative check

```bash
RUN_RC1_INTEGRATION=1 \
JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
STATIC_RC1_FIXTURES="$STATIC_ZIP" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$HOME/.venvs/tv1-03/bin/python" \
-m pytest -q -p no:cacheprovider \
services/judge/tests/contract/test_runtime_boundary.py

echo "Missing dependency negative check exit code: $?"
```

Observed:

- ModuleNotFoundError: jsonschema.
- Collection error.
- Exit code 2.

This was an expected negative check.
The enabled RC1 suite did not silently skip.

## TDD evidence

Runtime schema boundary:

- Initial collection error: missing boundary module.
- Exit code 2.
- After implementation: 8 passed.
- Exit code 0.

Response semantic validation:

- Red: 17 failed, 8 deselected.
- Failure: expected ResponseContractError not raised.
- Red exit code 1.
- Green: 17 passed, 8 deselected.
- Green exit code 0.

The semantic Red was a behavioral test failure.
Earlier missing-module failures were collection errors.

## Additional fixture checks

| Check | Observed result | Exit code |
|---|---|---:|
| Judge RC1 fixture validation | 9/9 PASS | 0 |
| Static fixture contract checks | 16/16 PASS | 0 |
| Contract validator smoke | 10/10 PASS | 0 |
| Judge consumer handoff | 5 pairs PASS | 0 |
| Static consumer handoff | 4 responses PASS | 0 |
| Shared handoff comparison | Identical Git blobs | 0 |
| Private contract checksum | 2 entries OK | 0 |

These checks overlap with regression coverage.
They must not be added to the pytest regression totals.

## Consumer handoff smoke command

```bash
PYTHONDONTWRITEBYTECODE=1 \
"$HOME/.venvs/tv1-03-rc1/bin/python" \
- "$CONTRACT_RC1" "$JUDGE_FIXTURES" "$STATIC_ZIP" <<'PY'
import sys

from pathlib import Path
from types import SimpleNamespace

from apps.backend.tests.contract.w23_handoff import (
    verify_judge,
    verify_static,
)

args = SimpleNamespace(
    judge_schema=Path(sys.argv[1]),
    judge_fixtures=Path(sys.argv[2]),
    static_zip=Path(sys.argv[3]),
)

verify_judge(args)
verify_static(args)

print("TV1 fixture handoff smoke completed.")
PY

echo "TV1 consumer handoff smoke exit code: $?"
```

Observed:

- Judge: five request/response pairs passed.
- Static: four responses passed.
- Exit code 0.

TV1 and TV6 shared handoff script blob:

83d3e9392afe376980d549e363fca7538be76f59

Inspected TV6 remote commit: 200a1fc.

This confirms fixture compatibility only.
It does not establish HTTP or Worker integration.

## Verified behavior

- Synthetic Judge AC, WA and CE responses.
- C++ and Python Static OK/PARTIAL responses.
- Request and response schema validation.
- Source UTF-8 byte limit and SHA-256 checks.
- Invalid requests rejected before handler invocation
  in the tested cases.
- Invalid response schema rejected.
- Response identity mismatches rejected.
- Judge test count, test ID and order mismatches rejected.
- Synthetic technical failures rejected without
  accepted academic evidence in the tested cases.

## Historical pre-HTTP blockers

The following records describe the earlier phase.
See the final HTTP results for current status.

- HTTP API transport is not implemented.
- FastAPI, HTTPX and Uvicorn were not installed
  in the inspected local integration environment.
- Exact dependency approval remains pending.
- HTTP status/error mapping and retry policy
  require alignment.
- TV6 adapter and Worker integration are not verified.
- The inspected remote TV6 branch contained fixture
  handoff evidence but no Judge adapter implementation
  in the inspected integration directory.
- No Worker T4 lease/fencing persistence proof.
- No canonical test set hash recomputation.
- No complete aggregate verdict/weight validation.
- Static style issues remain placeholders.
- No native execution or production sandbox proof.
- Independent review remains pending.

## Historical pre-HTTP conclusion

Local synthetic contract integration and fixture
handoff tests passed in the recorded environment.

The result is suitable for review as local Mock
and fixture-only evidence, with the listed blockers.

It does not establish HTTP integration, Worker E2E,
native sandbox readiness or production readiness.

Issue #23 remains OPEN.
G0 remains OPEN.

## Additional reproduction commands

### Judge RC1 fixture validation

```bash
PYTHONDONTWRITEBYTECODE=1 \
"$HOME/.venvs/tv1-03-rc1/bin/python" \
services/judge/tests/contract/validate_w23_tv1_fixtures_9.py \
--schema "$CONTRACT_RC1" \
--fixtures "$JUDGE_FIXTURES"

echo "Judge fixture validation exit code: $?"
```

Previously observed: 9/9 PASS, exit code 0.

### Shared consumer handoff comparison

```bash
git rev-parse HEAD:apps/backend/tests/contract/w23_handoff.py

git rev-parse origin/feature-w23-tv6-04:apps/backend/tests/contract/w23_handoff.py

git diff HEAD origin/feature-w23-tv6-04 \
-- apps/backend/tests/contract/w23_handoff.py

echo "Shared handoff comparison exit code: $?"
```

Previously observed: identical Git blobs, no diff,
exit code 0.

### Private contract integrity

Run sha256sum -c contracts.sha256 from the authorized
private workspace containing the existing checksum manifest.

Previously observed: two entries OK, exit code 0.

This verifies consistency with the local manifest,
not independent authenticity or approval of the contract.

## Local file verification

Before final documentation corrections:

- Nine new files inspected.
- Python syntax checks passed.
- Whitespace issues: 0.
- File verification exit code: 0.
- Tracked and staged changes: none.

This is a local verification result, not an independent
security review or approval to publish.

## Historical pre-HTTP verification

- Branch: feature-w23-tv1-04.
- Nine new files within services/judge.
- No tracked or staged changes before commit.
- Private data pattern screening: 0 potential findings.
- Private data screening exit code: 0.
- Python syntax and whitespace verification: PASS.
- Markdown fence verification: PASS.
- File verification exit code: 0.

Final default regression:

- 86 passed, 3 opt-in modules skipped.
- Duration: 1.79 seconds.
- Exit code: 0.

Final full RC1 regression:

- 137 passed.
- Duration: 4.70 seconds.
- Exit code: 0.

No native execution, deployment or new dependency
installation was performed.

Private data screening is preliminary and does not
replace independent security review.

HTTP transport, TV6 adapter integration and Worker
E2E remain unverified.

Independent review and Lead acceptance remain pending.

Issue #23 remains OPEN.
G0 remains OPEN.

## HTTP implementation phase

The Lead confirmed the local HTTP Mock scope,
including FastAPI, HTTPX and Uvicorn dependencies.

Exact dependency versions remain subject to
independent review.

The implementation remains synthetic and local.
G0 remains OPEN.

### HTTP development environment

- WSL2 / Linux.
- Python: 3.12.3.
- pytest: 8.3.5.
- fastapi: 0.165.2.
- pydantic: 2.14.4.
- uvicorn: 0.56.0.
- httpx: 0.29.0.
- starlette: 1.10.0.
- anyio: 4.16.0.
- jsonschema: 4.26.0.
- referencing: 0.37.0.
- tree-sitter: 0.27.0.
- tree-sitter-cpp: 0.23.4.
- tree-sitter-python: 0.25.0.

A separate virtual environment was created:

$HOME/.venvs/tv1-04-http

Existing virtual environments were preserved.

Dependency installation completed successfully.
pip check reported no broken requirements.

A Starlette TestClient deprecation warning was
observed during the initial compatibility smoke.

HTTP integration tests therefore use HTTPX
AsyncClient with ASGITransport.

No additional httpx2 dependency was introduced.

### HTTP implementation

- FastAPI application factory.
- Four RC1 HTTP endpoints.
- Service API key authentication.
- Authentication before POST body validation.
- Bounded JSON request reading.
- Request and response schema validation.
- Existing LocalIntegration semantic checks.
- Sanitized HTTP error responses.
- Explicit request validation exception classification.
- Explicit Judge and Static technical error handling.

The Judge Mock does not compile or execute source.

Static uses the existing bounded analyzer.

### HTTP TDD evidence

| Stage | Observed result | Exit code |
|---|---|---:|
| Initial HTTP module collection | Missing module | 2 |
| HTTP skeleton Red | 14 failed | 1 |
| Initial HTTP Green | 14 passed | 0 |
| Expanded HTTP coverage | 35 passed | 0 |
| Internal ValueError Red | 2 failed, 35 deselected | 1 |
| Exception classification Green | 37 passed | 0 |
| Judge technical failure Red | 1 failed, 37 deselected | 1 |
| Judge technical failure Green | 38 passed | 0 |

The initial missing-module result was a collection
error, not a behavioral test failure.

The HTTP skeleton returned 501 before implementation.

The internal ValueError tests initially received
422 instead of the expected 500.

RequestValidationError was introduced to distinguish
client validation errors from unexpected internal errors.

The Judge technical failure test initially received
500 instead of the expected 503.

JudgeTechnicalError was mapped to the existing
synthetic technical error helper.

The final HTTP regression passed:

- 38 passed.
- Duration: 1.53 seconds.
- Exit code: 0.

### Verified HTTP behavior

- Judge synthetic AC, WA and CE.
- Static OK and PARTIAL for synthetic C++ and Python.
- Authenticated health liveness and readiness.
- Missing and incorrect service credentials.
- Authentication before malformed JSON processing.
- Invalid request schema rejection.
- Source SHA-256 mismatch rejection.
- Malformed JSON rejection.
- Duplicate JSON field rejection.
- Non-standard JSON constant rejection.
- HTTP body limit rejection using a reduced test limit.
- Invalid service response handling.
- Unexpected internal exception handling.
- Internal ValueError mapped to HTTP 500.
- Injected Judge technical failure mapped to HTTP 503.
- Injected Static technical failure mapped to HTTP 503.
- Sanitized error responses in the tested cases.

### Local HTTP error mapping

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

These mappings describe the local implementation.
Consumer alignment and independent review remain pending.

## Final regression results after HTTP opt-in separation

| Test group | Passed |
|---|---:|
| Existing Judge/Static baseline | 86 |
| Judge integration | 9 |
| Static integration | 12 |
| Technical error checks | 5 |
| Runtime schema validation | 8 |
| Response semantic validation | 17 |
| HTTP integration | 38 |
| Total | 175 |

### Verified regression modes

| Mode | Passed | Skipped modules | Duration | Exit code |
|---|---:|---:|---:|---:|
| Level 1 - Baseline | 86 | 4 | 1.60s | 0 |
| Level 2 - Local RC1 | 137 | 1 | 4.59s | 0 |
| Level 3 - Full HTTP | 175 | 0 | 6.07s | 0 |

Skipped modules are intentional opt-in exclusions.

The regression modes overlap.
Their passed counts must not be added together.

### Reproduction commands

Run from the repository root.

Configure CONTRACT_RC1 and STATIC_ZIP using
authorized private paths outside the repository.

#### Level 1 - Baseline

```bash
env \
-u RUN_RC1_INTEGRATION \
-u RUN_HTTP_INTEGRATION \
-u JUDGE_RC1_SCHEMA \
-u STATIC_RC1_FIXTURES \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$HOME/.venvs/tv1-03/bin/python" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests

echo "Level 1 baseline regression exit code: $?"
```

#### Level 2 - Local RC1

```bash
TV1_04_PYTHON="$HOME/.venvs/tv1-03/bin/python"

RC1_SITE="$HOME/.venvs/tv1-03-rc1/lib/python3.12/site-packages"

JUDGE_TEST_PATH="services/judge/src:$RC1_SITE"

env \
-u RUN_HTTP_INTEGRATION \
RUN_RC1_INTEGRATION=1 \
JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
STATIC_RC1_FIXTURES="$STATIC_ZIP" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH="$JUDGE_TEST_PATH" \
"$TV1_04_PYTHON" \
-m pytest -q -rs -p no:cacheprovider \
services/judge/tests

echo "Level 2 local RC1 regression exit code: $?"
```

#### Level 3 - Full HTTP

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

echo "Level 3 full HTTP regression exit code: $?"
```

#### HTTP integration only

```bash
RUN_RC1_INTEGRATION=1 \
RUN_HTTP_INTEGRATION=1 \
JUDGE_RC1_SCHEMA="$CONTRACT_RC1" \
STATIC_RC1_FIXTURES="$STATIC_ZIP" \
PYTHONDONTWRITEBYTECODE=1 \
PYTHONPATH=services/judge/src \
"$TV1_HTTP_PYTHON" \
-m pytest -q --tb=short -p no:cacheprovider \
services/judge/tests/contract/test_http_integration.py

echo "HTTP integration regression exit code: $?"
```

## Uvicorn localhost smoke

The local application was started using Uvicorn.

- Host: 127.0.0.1.
- Port: 8765.
- Judge verdict: synthetic AC.
- Authentication: temporary generated synthetic key.
- HTTP client: HTTPX.

| Smoke check | Observed result |
|---|---|
| GET /health/live | 200 PASS |
| GET /health/ready | 200 PASS |
| Judge Mock AC | 200 PASS |
| Static OK | 200 PASS |
| Judge missing key | 401 PASS |
| Static missing key | 401 PASS |
| Invalid Judge request | 422 PASS |

Observed:

- Uvicorn startup: PASS.
- Local HTTP smoke: 7/7 PASS.
- Uvicorn shutdown: PASS.
- Exit code: 0.
- No remaining listener on port 8765 after shutdown.

Port inspection command:

```bash
ss -ltn 'sport = :8765'
```

This is actual loopback HTTP transport evidence.

It is separate from the ASGITransport pytest tests.
It does not establish TV6 adapter or Worker E2E behavior.

See README_W23_TV1_04.md for the local server
startup example.

The documented startup example was subsequently
verified using a separate HTTP client process.
See the independent localhost client verification.

## Dependency requirements verification

Added:

services/judge/requirements-http-dev.txt

Existing requirements files remain unchanged.

The HTTP requirements inherit requirements-dev.txt
and declare the tested direct dependency candidates.

Verification commands:

```bash
"$TV1_HTTP_PYTHON" -m pip install \
--dry-run \
--no-index \
--only-binary=:all: \
--disable-pip-version-check \
-r services/judge/requirements-http-dev.txt

echo "HTTP requirements dry-run exit code: $?"

"$TV1_HTTP_PYTHON" -m pip check

echo "HTTP requirements consistency exit code: $?"
```

Observed:

- Requirements dry-run: PASS, exit code 0.
- pip check: PASS, exit code 0.
- Existing requirements unchanged: PASS, exit code 0.
- HTTP opt-in separation: PASS.
- Python syntax verification: PASS.

The requirements dry-run verifies consistency with
the installed environment, not clean-environment
reproduction or dependency security.

## TV6 consumer integration status

Related issue: #28.

Remote inspection:

- TV1 HEAD: 00a9883.
- origin/main: a2cb71f.
- origin/feature-w23-tv6-04: 200a1fc.
- Git fetch exit code: 0.

Inspection commands:

```bash
git ls-tree -r --name-only \
origin/feature-w23-tv6-04 \
-- apps/backend/src/integrations

git ls-tree -r --name-only \
origin/feature-w23-tv6-04 \
-- apps/backend/tests/contract

git grep -n -E \
'/internal/v1/(judge|static)|X-Internal-API-Key|JUDGE_BASE_URL|STATIC_BASE_URL' \
origin/feature-w23-tv6-04 \
-- apps/backend/src apps/backend/tests
```

Observed:

- Judge integration directory contained .gitkeep.
- Shared fixture handoff script was present.
- No matching HTTP integration references were found
  in the inspected backend source and tests.

Existing fixture-only evidence:

- Five Judge request/response pairs passed.
- Four Static responses passed.
- Shared TV1/TV6 handoff script blobs were identical.

The inspected remote revision does not provide
evidence of a usable Judge/Static HTTP adapter.

TV6 may have unpublished local work.
Its current local implementation has not been inspected.

TV1 local HTTP implementation and smoke evidence
are available for consumer handoff.

Actual TV6 adapter runtime integration remains pending.

## Current limitations and blockers

- TV6 adapter and Worker E2E integration are unverified.
- No Worker T4 lease/fencing persistence proof.
- No canonical test set hash recomputation.
- No complete aggregate verdict and weight validation.
- Static style issues remain placeholders.
- Health readiness is synthetic.
- Health authentication/status contract alignment is pending.
- Health HTTP 503 behavior is not implemented.
- Incoming request correlation is not implemented.
- HTTP error mapping and retry policy require alignment.
- The actual 4 MiB body boundary was not directly tested.
- Judge HTTP 503 was verified through injected failure.
- Clean-environment dependency reproduction is pending.
- Exact dependency versions remain candidates.
- Native sandbox and security gates are unverified.
- Independent review remains pending.
- Lead acceptance remains pending.

## Current conclusion

The local Judge/Static HTTP Mock implementation
passed the recorded regression and loopback tests.

- Baseline: 86 passed, 4 modules skipped.
- Local RC1: 137 passed, 1 module skipped.
- Full HTTP regression: 175 passed.
- HTTP integration subset: 38 passed.
- Uvicorn localhost smoke: 7/7 passed.
- All recorded final regression exit codes: 0.

Fixture-only consumer evidence is available.

The result supports independent review of the local
PoC and handoff to TV6, with the listed limitations.

It does not establish Native sandbox readiness,
Worker E2E integration or production readiness.

At the documentation update stage, implementation
changes remain local and uncommitted.

No native execution, host fallback or deployment
was performed.

Issue #23 remains OPEN.
G0 remains OPEN.

## Independent localhost client verification

### Environment

- Ubuntu 24.04 / WSL2.
- Branch: feature-w23-tv1-04.
- Server: Uvicorn.
- Client: HTTPX in a separate Python process.
- Host: 127.0.0.1.
- Port: 8765.
- Authentication: temporary synthetic key.
- Contract and fixtures: authorized private inputs.

The server was started using the documented README
startup example.

Application startup completed successfully.

### Initial client failure

The first independent client attempt failed while
loading the Static fixture ZIP.

- Exception: KeyError.
- Cause: incorrect archive member paths.
- Client exit code: 1.
- HTTP request checks were not reached.

ZIP inspection command:

    "$TV1_HTTP_PYTHON" -m zipfile -l "$STATIC_ZIP"

Observed ZIP listing exit code: 0.

The archive contained eight files at its root.

The client script was corrected to read:

- static_response_cpp.json
- sample.cpp

No implementation or fixture changes were required.

### Corrected independent client results

| Check | Expected status | Observed result |
|---|---:|---|
| RC1 contract and synthetic fixtures | N/A | PASS |
| GET /health/live | 200 | PASS |
| GET /health/ready | 200 | PASS |
| Judge Mock AC | 200 | PASS |
| Static parse OK | 200 | PASS |
| Judge missing key | 401 | PASS |
| Static missing key | 401 | PASS |
| Invalid Judge request | 422 | PASS |

The client also validated response schemas, echoed
identity fields, the Judge Mock verdict and Static
metrics against the authorized synthetic fixtures.

Observed:

- Independent local HTTP client: 7/7 PASS.
- Independent HTTP client exit code: 0.

### Shutdown and cleanup

The server was stopped using Ctrl+C.

Observed:

- Application shutdown complete.
- Server process finished.
- No remaining listener on port 8765.
- Temporary shell key cleanup: PASS.
- Branch unchanged.
- Twelve expected untracked files remained.

Port verification command:

    ss -ltn 'sport = :8765'

### Interpretation

The documented local server startup procedure
and separate-process HTTP transport are verified.

This evidence overlaps the earlier localhost smoke
and must not be added to pytest regression totals.

The initial client failure was a test script path
error, not an observed HTTP service failure.

No Native execution, host fallback, public endpoint
or deployment was performed.

TV6 adapter runtime integration, Worker E2E,
dependency review and independent review remain pending.

Issue #23 remains OPEN.
G0 remains OPEN.

## Final local verification before staging

### Source integrity

- Expected file inventory: 12/12 PASS.
- Python files: 9.
- Total lines before this report addition: 3638.
- Python AST syntax: PASS.
- UTF-8 decoding: PASS.
- Final newline: PASS.
- Trailing whitespace: NONE.
- Markdown fences: PASS.
- Source integrity exit code: 0.

### Private data and input integrity

- Files screened: 12.
- Potential secret pattern findings: 0.
- Private data screening exit code: 0.
- Private RC1 contract checksum: PASS.
- Zone.Identifier checksum: PASS.
- Private contract checksum exit code: 0.
- Static fixture ZIP integrity: PASS.
- Static ZIP integrity exit code: 0.

Pattern screening is not a complete security audit.

### Final regression rerun

| Mode | Passed | Skipped | Duration | Exit code |
|---|---:|---:|---:|---:|
| Level 1 - Baseline | 86 | 4 | 1.71s | 0 |
| Level 2 - Local RC1 | 137 | 1 | 4.65s | 0 |
| Level 3 - Full HTTP | 175 | 0 | 6.07s | 0 |

All skipped modules were intentional opt-in exclusions.

No regression failures were observed.

The regression modes overlap and must not be
added together.

### Final Git and environment verification

- Branch: feature-w23-tv1-04.
- HEAD before implementation commit: 00a9883.
- Tracked diff exit code: 0.
- Staged diff exit code: 0.
- Expected untracked files: 12.
- Local port 8765: no remaining listener.
- Final pip check: no broken requirements.
- Final pip check exit code: 0.

### Handoff readiness

The synthetic local HTTP Mock implementation
is ready for consumer handoff and independent review.

The recorded evidence does not establish TV6 Worker
E2E integration or Native sandbox readiness.

Exact dependency versions and clean-environment
reproduction remain subject to review.

No implementation commit, push, merge or deployment
was performed during this verification.

Issue #23 remains OPEN.
G0 remains OPEN.
