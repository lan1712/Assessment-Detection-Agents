# Test Report — W23-TV1-02: Judge Service PoC

**Date:** 2026-12-09
**Branch:** `feature-w23-tv1-02`
**Environment:** Ubuntu 24.04.5 LTS on WSL2
**Python:** 3.12.3
**Scope:** Synthetic Mock / Unit / Contract testing only

## 1. Objective

Verify the local Mock Judge implementation and synthetic request/response fixtures against the OpenAPI 1.1 RC1 component schemas.

This report covers structural validation, mock verdict handling, request validation, fixture consistency and Python syntax compilation.

It does not claim real Judge Service execution or sandbox security validation.

## 2. Test Environment

| Component | Version / Status |
|---|---|
| OS | Ubuntu 24.04.5 LTS (WSL2) |
| Python | 3.12.3 |
| Pytest | 9.2.0 |
| JSON Schema | 4.26.0 |
| Branch | `feature-w23-tv1-02` |
| Isolate | Not installed in current WSL2 environment |

## 3. Unit and Contract Tests

Command:

`PYTHONPATH=services/judge/src python -m pytest -v services/judge/tests/unit services/judge/tests/contract`

Result:

- Collected: 29 tests
- Passed: 29
- Failed: 0
- Exit status: 0

| Test group | Passed | Failed |
|---|---:|---:|
| Unit tests | 22 | 0 |
| Contract tests | 7 | 0 |
| Total | 29 | 0 |

## 4. JSON Schema Fixture Validation

Command:

Original verification command on `feature-w23-tv1-02`: `python3 validate_w23_tv1_fixtures_9.py`.

To reproduce with the local-schema validator, run `python3 services/judge/tests/contract/validate_w23_tv1_fixtures_9.py --schema "/path/to/private/openapi.json"`.

Local recheck (2026-12-09, Windows, Python 3.12, jsonschema 4.26.0): all nine fixtures passed (exit 0). A synthetic invalid UUID and an absent fixture each produced 8/9 (exit 1). Omitting the schema argument or supplying a missing file produced exit 2. The Judge unit and contract suites passed all 29 tests (exit 0).

Result: 9/9 PASS.

All 9 JSON fixtures passed structural validation against the corresponding RC1 component schemas.

## 5. Python Syntax Compilation

Command:

`python -m compileall -q services/judge/src/mocks/mock_judge.py services/judge/tests/unit/test_mock_judge.py services/judge/tests/contract/test_contract_fixtures.py services/judge/tests/contract/validate_w23_tv1_fixtures_9.py`

Result: No syntax errors reported.

## 6. Fixture Consistency Checks

### Source SHA-256

The SHA-256 digest of each request's exact UTF-8 `source_code` bytes was compared with its `source_sha256` field.

| Request fixture | Result |
|---|---|
| `judge_request.json` | PASS |
| `judge_request_multi.json` | PASS |
| `judge_request_python.json` | PASS |

Total: 3/3 PASS.

### Request / Response Identity

Five request/response pairings were checked against these fields:

- `job_id`
- `generation`
- `fencing_token`
- `submission_id`
- `source_sha256`
- `test_set_hash`
- `resource_profile`
- `deployment_epoch`

| Request | Response | Result |
|---|---|---|
| `judge_request.json` | `judge_response_ac.json` | PASS |
| `judge_request.json` | `judge_response_wa.json` | PASS |
| `judge_request.json` | `judge_response_ce.json` | PASS |
| `judge_request_multi.json` | `judge_response_multi.json` | PASS |
| `judge_request_python.json` | `judge_response_python_ac.json` | PASS |

Total: 5/5 PASS.

## 7. Security and Scope Limitations

- All fixtures contain synthetic data.
- No submitted source code was compiled or executed.
- No Isolate execution was performed.
- No host execution fallback was used.
- No actual CPU, memory, process or disk enforcement was tested.
- Runtime and memory metrics in mock responses are illustrative only.
- `limits_json` is empty; no resource enforcement is claimed.
- `test_set_hash` canonical calculation rules remain unresolved.
- OpenAPI 1.1 RC1 remains a review candidate, not an approved baseline.

## 8. Blockers and Pending Items

1. Isolate is not installed in the current WSL2 environment.
2. An authorized environment for actual Isolate testing has not been verified.
3. Resource-limit enforcement has not been verified.
4. Canonical `test_set_hash` calculation remains unresolved.
5. Actual Judge Service execution remains outside this PoC's verified scope.

No untrusted source execution or privilege escalation was attempted.

## 9. Review and Handoff

The task owner reported that TV3 and TV6 reviewed/integrated the supplied TV1 mock/contract fixtures.

This report records local verification results. It does not independently establish security-gate approval, production readiness, or G0/G1 PASS.

## 10. Overall Result

**Mock / Contract PoC local verification: PASS for the checks listed in this report.**

This result is limited to synthetic fixtures, mock behavior, structural contract validation and local consistency checks.

It must not be interpreted as evidence of real Judge Service execution, sandbox security, or resource-limit enforcement.
