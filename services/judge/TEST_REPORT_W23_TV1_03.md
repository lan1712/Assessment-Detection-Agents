# W23-TV1-03 - Static Analysis PoC Test Report

## 1. General Information

- Task: W23-TV1-03 - Static Analysis PoC
- Issue: #17
- Priority: P0
- Branch: feature-w23-tv1-03
- Base commit: d7f354a
- Test date: 2026-12-10
- Scope: Local PoC only

## 2. Test Environment

- OS: Ubuntu 24.04 (WSL)
- Python: 3.12.3
- pytest: 8.3.5
- tree-sitter: 0.27.0
- tree-sitter-cpp: 0.23.4
- tree-sitter-python: 0.25.0

Dependency check: No broken requirements found.

## 3. Implemented Features

- C++ and Python syntax parsing using Tree-sitter.
- Physical nonblank line count (LOC).
- Function definition count.
- Maximum nested loop depth.
- Partial evidence for syntax errors.
- Bounded syntax diagnostics.
- UTF-8 source size validation.
- Separate analysis worker process.
- Worker address-space memory limit.
- Subprocess timeout handling.
- Technical error handling.
- Normalized PoC JSON output.
- Synthetic golden fixtures for C++ and Python.

Submitted source is parsed only, never compiled or executed.

## 4. Test Results

| Test group | Passed | Failed |
|---|---:|---:|
| Static analysis tests | 40 | 0 |
| Worker, error and security tests | 17 | 0 |
| TV1-02 regression tests | 29 | 0 |
| Full test suite | 86 | 0 |

Observed full test suite duration: 0.69 seconds.

Earlier development smoke checks: 85/85 passed.

Smoke checks overlap with the final test suite and are not
counted as additional independent test cases.

## 5. Golden Fixture Results

| Language | LOC | Function count | Max loop depth | Status |
|---|---:|---:|---:|---|
| C++ | 17 | 2 | 2 | OK |
| Python | 11 | 2 | 2 | OK |

Both actual results matched the manually defined expected JSON.

## 6. Resource and Error Handling

| Check | Result | Verification |
|---|---|---|
| Source size limit | PASS | Oversized input tests |
| UTF-8 byte limit | PASS | Multibyte input test |
| Diagnostics limit | PASS | Maximum 100 diagnostics |
| Memory limit | PASS | Actual RLIMIT_AS configuration |
| Memory limit setup failure | PASS | Mocked failure |
| Parser timeout handling | PASS | Mocked timeout |
| Real subprocess timeout | PASS | Synthetic sleeping process |
| Worker environment allowlist | PASS | Environment configuration test |
| Safe module path | PASS | Worker launch configuration test |
| Worker crash handling | PASS | Mocked nonzero exit |
| Invalid worker response | PASS | Invalid response tests |
| Partial evidence | PASS | C++ and Python syntax errors |

Configured limits:

- Maximum source size: 256 KiB.
- Worker virtual address space: 256 MiB.
- Subprocess timeout: 10 seconds.
- Maximum diagnostics: 100.

## 7. Regression Verification

All 29 existing TV1-02 tests passed after synchronizing
the feature branch with origin/main at d7f354a.

No existing TV1-02 files were modified by this task.
All 15 staged files are new TV1-03 files.
No unstaged differences were detected.

## 8. Security Hardening

- Worker environment uses an explicit allowlist.
- Parent environment variables are not inherited.
- Python safe-path mode (-P) is enabled.
- Python user site-packages are disabled.
- Worker working directory is explicitly configured.
- A real subprocess timeout was verified using a
  trusted synthetic sleeping process.
- Private contracts are maintained outside the repository.

## 9. Known Limitations

- Actual parser timeout under a long-running workload
  has not been verified.
- Actual memory exhaustion has not been tested.
- Worker crash handling was verified using simulation.
- RLIMIT_AS limits virtual address space, not RSS.
- OS-level network isolation is not implemented.
- The PoC is not a production sandbox.
- JSON output version tv1-03-poc-1 is provisional.
- Official contract compatibility has not been established.
- Only synthetic source fixtures were used.
- Final security review and release approval remain pending.

## 10. Reproducible Test Evidence

Evidence collected on 2026-12-10 using Python 3.12.3
and pytest 8.3.5 on branch feature-w23-tv1-03.
The final test run used base commit d7f354a.

All commands below were run from the repository root.

### 10.1. Dependency Check

    python -m pip check
    echo $?

Result: No broken requirements found.
Exit code: 0.

### 10.2. Static Analysis Tests

    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/judge/src python -m pytest -q -p no:cacheprovider services/judge/tests/unit/test_static_analysis.py
    echo $?

Result: 40 passed in 0.39 seconds.
Exit code: 0.

### 10.3. Worker, Error and Security Tests

    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/judge/src python -m pytest -q -p no:cacheprovider services/judge/tests/unit/test_static_analysis_worker.py
    echo $?

Result: 17 passed in 0.35 seconds.
Exit code: 0.

### 10.4. TV1-02 Regression Tests

    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/judge/src python -m pytest -q -p no:cacheprovider services/judge/tests/unit/test_mock_judge.py services/judge/tests/contract/
    echo $?

Result: 29 passed in 0.05 seconds.
Exit code: 0.

### 10.5. Full Judge Test Suite

    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/judge/src python -m pytest -q -p no:cacheprovider services/judge/tests
    echo $?

Result: 86 passed in 0.69 seconds.
Exit code: 0.

### 10.6. Repository Verification

| Command | Observed result |
|---|---|
| `git diff --exit-code` | Exit code 0 |
| `git diff --cached --check` | Exit code 0 |
| `git diff --cached --name-only` | 15 staged files |
| `git fetch origin` | Exit code 0 |
| `git merge --ff-only origin/main` | Exit code 0 |
| `git rev-list --left-right --count origin/main...HEAD` | 0 / 0 |
| Staged binary diff comparison against local backup | Exit code 0 |
| `git ls-files --others --exclude-standard` | No output |

The feature branch was fast-forwarded from 429727c
to d7f354a without creating a merge commit.
Seven upstream commits were incorporated.
No upstream changes affected services/judge/.

All 15 staged files were preserved during synchronization.
The staged binary diff matched the pre-sync backup.

These checks were performed after synchronization
and before updating this report.

Private contract integrity was verified separately.
Both local files passed checksum verification.
Exit code: 0.

No private contract contents, checksums or local
storage paths are included in this report.

### 10.7. Blockers and Pending Review

- No dependency or test execution blocker was observed
  in the tested local PoC environment.
- Official contract compatibility remains unverified.
- Dependency versions remain subject to reviewer approval.
- Scaffold PR #4 was reported merged on 2026-12-06.
  The exact merge commit and formal approval evidence
  have not been independently verified.
- The feature branch was synchronized with origin/main
  at d7f354a, and all Judge tests passed afterward.
- Fixture handoff and reviewer acceptance remain
  to be confirmed.
- Production sandbox limitations remain as documented
  in Section 9.
- G0 remains OPEN. No security gate PASS is claimed.
- Issue closure requires actual evidence and review.

## 11. Conclusion

PASS for the tested local PoC scope.

All 86 tests in the current Judge test suite passed
on base commit d7f354a after branch synchronization.

The synthetic C++ and Python fixtures are available
for preliminary integration.

This result does not constitute production readiness,
security gate approval, or official contract approval.
