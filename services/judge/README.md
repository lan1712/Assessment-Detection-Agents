# Judge & Static — REVIEW

Python 3.12 candidate; local setup and synthetic fixture review. Never execute untrusted source or fall back to host execution; Native Isolate requires authorized environment and SG gate.

Start with the assigned W23 issue and private Lite Pack. Exact dependencies are pending. No production Judge business logic or source execution is included; the synthetic Mock Judge PoC is documented below. Record real test output and blockers. P0 before P1.

## Environment Inventory & Verification

**Check date:** 2026-12-07
**Working environment:** Ubuntu on WSL2
**Branch:** `feature-w23-tv1-01`

### 1. Environment inventory

| Component | Detected version / status |
|---|---|
| OS | Ubuntu 24.04.5 LTS (Noble) |
| Environment | WSL2 |
| Linux kernel | 6.6.87.2-microsoft-standard-WSL2 |
| Python | 3.12.3 |
| GCC | 13.3.0 |
| G++ | 13.3.0 |
| C++ standard | C++17 syntax check passed |
| Isolate | Not installed in current WSL environment |

Exact dependency pins remain pending review.

### 2. Verification evidence

| Check | Command / result | Status |
|---|---|---|
| Ubuntu version | `lsb_release -a` — Ubuntu 24.04.5 LTS | Checked |
| Linux kernel | `uname -r` — WSL2 kernel | Checked |
| Python | `python3 --version` — Python 3.12.3 | Checked |
| GCC | `gcc --version` — 13.3.0 | Checked |
| G++ | `g++ --version` — 13.3.0 | Checked |
| C++17 syntax | `g++ -std=c++17 -x c++ -fsyntax-only -` — exit code 0 | Passed |
| Isolate availability | `command -v isolate` — command not found | Blocked |
| Project directory permissions | Read, write and execute checks — all OK | Passed |

The C++17 check validates syntax only. It does not execute a submitted program.

### 3. MiniJudge / Isolate investigation

Reviewed the archived MiniJudge sandbox results dated 2026-11-27.

- Archived results identify Isolate version 2.7.
- The archived logs contain successful Isolate return codes for multiple test cases.
- H01 / TC05 has `isolate_returncode = 1`, with metadata status `TO` and message `Time limit exceeded`.
- Searches in the reviewed logs did not find `Permission denied` or `Operation not permitted`.
- The archived logs are historical evidence and do not represent a fresh test on the current WSL environment.

**Finding:** The root cause of the reported Permission denied issue has not been established.

### 4. Blockers and required support

1. Isolate is not installed in the current WSL environment.
2. No dedicated authorized VM has been verified as available.
3. Actual Isolate setup and execution require an authorized environment and the applicable security gate approval.
4. The Permission denied issue cannot be reproduced or diagnosed conclusively from the available archived logs.

**VM request:** A dedicated Linux VM with the approved Isolate environment is required for further verification. VM request has not yet been submitted. No Isolate-related privilege escalation has been attempted.

### 5. Security and scope

- No untrusted source code was executed during these environment checks.
- No host execution fallback was used.
- No Isolate-related privilege escalation or access-control changes were attempted.
- No production Judge/Isolate implementation is included. The synthetic Mock/Contract PoC is documented below.
- Further Isolate testing must wait for the authorized environment and required approval.

### 6. Review status

Environment inventory and initial investigation evidence have been collected.

**Issue status:** Review preparation in progress. Not ready to mark complete until the documentation is reviewed and remaining blockers are acknowledged.

### 7. Recorded exit codes

| Command | Exit code | Observation |
|---|---:|---|
| `lsb_release -a` | 0 | Ubuntu 24.04.5; displays a non-fatal LSB warning |
| `uname -r` | 0 | WSL2 kernel detected |
| `python3 --version` | 0 | Python 3.12.3 |
| `gcc --version` | 0 | GCC 13.3.0 |
| `g++ --version` | 0 | G++ 13.3.0 |
| C++17 syntax check | 0 | Syntax-only check passed |
| `command -v isolate` | 1 | Isolate executable not found |
| `test -r services/judge` | 0 | Readable |
| `test -w services/judge` | 0 | Writable |
| `test -x services/judge` | 0 | Directory accessible |

Exit code 1 for `command -v isolate` is expected because Isolate is not installed in the current WSL environment.

### 8. Linux Server Requirements for Judge / Isolate

The overall system design proposes:
- OS: Ubuntu 24.04 LTS
- CPU: 8 vCPUs
- Memory: 16 GB RAM
- Storage: 100 GB SSD

Additional requirements for Judge / Isolate:

| Requirement | Expected condition | Current WSL2 result |
|---|---|---|
| Linux environment | Ubuntu 24.04 LTS | Ubuntu 24.04.5 |
| Python | Python 3.12 | 3.12.3 available |
| C++ compiler | GCC/G++ with C++17 support | 13.3.0; syntax check passed |
| Isolate | Approved Isolate installation | Not installed |
| Cgroups | cgroups v2 | Available (`cgroup2fs`) |
| Cgroup controllers | CPU, memory and process controllers | `cpu`, `memory`, `pids` available |
| Cgroup delegation / permissions | Isolate must be able to manage job cgroups through approved permissions | Not verified; current user cannot write to `/sys/fs/cgroup` |
| Namespaces | Required Linux namespace features | Not verified |
| Resource limits | CPU, memory, process and execution-time limits | Not verified |
| Storage limits | Temporary job files and disk usage controls | Not verified |

#### Current WSL2 assessment

The current WSL2 environment provides Ubuntu 24.04.5, Python 3.12.3, GCC/G++ 13.3.0 and cgroups v2.

The available cgroup controllers include `cpu`, `memory` and `pids`.

However:
- The current user has read access but no write access to `/sys/fs/cgroup`.
- Isolate is not installed.
- Cgroup delegation and Isolate sandbox execution have not been verified.
- Namespace support and enforcement of resource limits have not been tested.

Therefore, WSL2 is suitable for the verified basic development checks, but its suitability for running Judge / Isolate remains unconfirmed.

#### Deployment recommendation

The proposed Ubuntu 24.04 server should be verified for:
- cgroups v2 and required controllers;
- appropriate cgroup delegation and permissions for Isolate;
- required namespace support;
- enforceable CPU, memory, process and execution-time limits;
- temporary storage and disk usage controls;
- Python 3.12 and a compatible GCC/G++ toolchain.

The overall server resources (8 vCPUs, 16 GB RAM and 100 GB SSD) are system-level proposals. Per-job resource limits and concurrency limits for Judge must be defined separately.

---

## W23-TV1-02 — Mock / Contract PoC Update

**Update date:** 2026-12-09
**Working branch:** `feature-w23-tv1-02`

### 1. Implemented scope

The current PoC contains:

- A synthetic Mock Judge implementation in `src/mocks/mock_judge.py`.
- Synthetic JudgeRequest and JudgeResponse fixtures for OpenAPI 1.1 RC1.
- Unit tests for request validation and mock response generation.
- Contract tests for request, response, verdict and technical error structures.
- Multi-test and Python-language mock fixtures.

This is a mock/contract PoC only. It is not a production Judge Service and does not compile or execute submitted source code.

### 2. Local verification results

Environment: Python 3.12.3, local WSL2 virtual environment.

| Check | Command | Result |
|---|---|---|
| Unit + Contract tests | `PYTHONPATH=services/judge/src python -m pytest -v services/judge/tests/unit services/judge/tests/contract` | 29 passed |
| RC1 fixture validation | `python3 services/judge/tests/contract/validate_w23_tv1_fixtures_9.py --schema "/path/to/private/openapi.json"` | 9/9 PASS |
| Python syntax compilation | `python -m compileall -q ...` | PASS |
| Source SHA-256 consistency | SHA-256 of UTF-8 source_code compared with request field | 3/3 PASS |
| Request/Response identity | 8 identity fields compared with response.data | 5/5 PASS |

The compileall command completed without errors.

The identity check covered:
`job_id`, `generation`, `fencing_token`, `submission_id`,
`source_sha256`, `test_set_hash`, `resource_profile`,
and `deployment_epoch`.

### 3. Limitations

- JSON Schema validation establishes structural conformance to the RC1 component schemas only.
- Source SHA-256 consistency was checked against the exact UTF-8 source_code bytes in the three request fixtures.
- Worker/Python canonical UTF-8 test-set hashing was verified with 12 synthetic vectors, including Vietnamese text. Native Judge does not independently recompute `test_set_hash`; the normative contract requirement remains pending confirmation.
- Mock runtime and memory metrics are illustrative, not measured execution evidence.
- No actual compilation, source execution, Isolate execution, or resource-limit enforcement was performed.
- OpenAPI 1.1 RC1 remains a review candidate, not an approved baseline.

### 4. Review and handoff

TV3 and TV6 review/integration confirmation was reported by the task owner.

The current PoC results are available for review. This update does not independently establish security-gate approval, production readiness, or G0/G1 PASS.

### 5. Current status

Mock/Contract PoC implementation and the listed local checks have passed.

Actual Judge/Isolate execution remains outside the verified scope and requires the authorized environment and applicable security-gate approval.


## Native Judge MVP - Current Status

Native C++17 and Python execution through Isolate has been
validated on a dedicated Linux VM using synthetic fixtures.

- Full regression: 881 passed.
- Native HTTP integration: 20/20 passed.
- Static HTTP and failure-handling checks passed.
- CPU, memory, output and disk quota enforcement tested.
- No host execution fallback.

Deployment reference:
[Native deployment guide](deploy/native/README.md).

Verification results:
[Native verification evidence](deploy/native/EVIDENCE.md).

Earlier mock-only descriptions above represent historical
development stages, not the current Native MVP capability.

Synthetic Worker SANDBOX integration has been verified with Native Judge through PR #85. Independent security review and formal Security Gate approval remain pending. Not approved for real submissions.
