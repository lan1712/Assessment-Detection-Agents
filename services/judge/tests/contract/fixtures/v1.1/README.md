# Judge Contract Fixtures — OpenAPI 1.1 RC1

All data in this directory is synthetic and for local contract/mock tests only.

**No source code in these fixtures may be compiled or executed.**

## Request fixtures

- `judge_request.json`: synthetic C++ JudgeRequest with one test case.
- `judge_request_multi.json`: synthetic C++ JudgeRequest with five test cases.
- `judge_request_python.json`: synthetic Python JudgeRequest with one test case.

## Response fixtures

- `judge_response_ac.json`: mock AC response.
- `judge_response_wa.json`: mock WA response.
- `judge_response_ce.json`: mock CE response; tests are NOT_RUN and metrics are null.
- `judge_response_multi.json`: mock mixed result with three AC and two WA; passed weight is `3.00` out of `5.00`.
- `judge_response_python_ac.json`: mock Python AC response.
- `technical_error.json`: mock technical failure using the Error schema; IE is not an academic verdict.

## Validation results — 2026-12-09

- All 9 JSON fixtures passed structural validation against the RC1 component schemas.
- `source_sha256` matches the SHA-256 of the exact UTF-8 `source_code` bytes in all 3 request fixtures.
- All 5 request/response pairings passed identity comparison for the 8 fields checked by the local validation script.

## Important limitations

- Runtime and memory values are illustrative mock values, not measured execution evidence.
- `compiler_version` and `isolate_version` use mock markers; no compilation or Isolate execution is performed.
- `limits_json` is empty because no runtime enforcement is being claimed.
- `test_set_hash` canonical calculation rules have not been finalized. Structural validation does not prove hash semantics.
- These fixtures validate request/response structure and mock verdict/weight handling only. They do not demonstrate real Judge Service execution, sandbox security, or resource-limit enforcement.

OpenAPI 1.1 RC1 remains a review candidate, not an approved baseline.
