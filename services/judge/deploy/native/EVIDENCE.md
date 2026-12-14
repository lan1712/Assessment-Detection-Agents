# Native Judge MVP - Verification Evidence

Issue: #48
Verification date: 2026-12-13
Tester: Huy
Environment: Dedicated Ubuntu VirtualBox VM and WSL2

Status: Native MVP candidate validated with synthetic tests.
Independent review and full security gate approval remain pending.

## Regression

- Final full WSL regression: 859 passed (5.30 s).
- One existing Starlette deprecation warning.
- git diff --check: passed.

## Native HTTP integration

Batch 5D.1: 20/20 passed, exit code 0.

Both C++ and Python passed:

- AC
- WA
- CE
- RE
- TLE
- MLE
- OLE

Additional checks:

- Multi-test execution with 5 and 30 test cases.
- Response identity and test order.
- Metrics and decimal weights.
- Unauthorized request rejection.
- Invalid source hash rejection.
- Runtime cleanup and empty quota.

## Synthetic benchmark

End-to-end HTTP elapsed time, including lifecycle overhead.

| Test cases | C++ | Python |
|---|---:|---:|
| 1 | 1.776 s | 0.848 s |
| 5 | 2.406 s | 1.888 s |
| 30 | 9.629 s | 10.573 s |

Single-run observations using simple synthetic programs.
Not a worst-case latency or throughput guarantee.

## Resource enforcement

CPU timeout evidence:

- C++: 2075 ms CPU, 2112 ms wall time.
- Python: 4024 ms CPU, 4109 ms wall time.

Memory limit evidence:

- C++: 131072 KiB, MLE.
- Python: 262144 KiB, MLE.

Earlier dedicated native CPU regression: 10/10 passed.

Disk block and inode quota enforcement were verified
using synthetic quota tests.

Runtime and quota were clean after the recorded tests.

## Static and failure handling

Batch 5D.2 and 5D.2-R:

- Static C++ OK and PARTIAL: passed.
- Static Python OK and PARTIAL: passed.
- Busy retryable=True: passed.
- Exclusive execution: passed.
- Client disconnect followed by safe cleanup: passed.
- Unavailable retryable=False: passed.
- Service restoration and subsequent AC: passed.

Test harness deviations:

- Initial script failed with exit code 1 because a function
  shadowed the imported HTTP module.
- Corrected script passed the remaining functional checks.
- Corrected script exited with code 5 because its EXIT trap
  attempted to stop an already removed transient service.
- Separate final runtime verification exited with code 0.

No Judge source changes were required for these harness errors.

## Security evidence

| Gate | Observed evidence |
|---|---|
| SG01 | Dedicated account and restricted permissions verified |
| SG02 | CPU and wall-time enforcement tested |
| SG03 | Memory cgroup enforcement tested |
| SG04 | Disk, inode quota and output limits tested |
| SG05 | Process limit tested |
| SG06 | Network isolation with reachable host listener tested |
| SG07 | Filesystem isolation with readable host canary tested |
| SG08 | Fresh sandbox isolation tested |
| SG09 | Exclusive lifecycle ownership tested |
| SG10 | Normal, failure and timeout cleanup tested; crash coverage incomplete |
| SG11 | Worker fencing and stale commit protection pending |
| SG12 | Unavailable fail-closed behavior tested; full fault coverage incomplete |

Batch 5D.3: both positive-control isolation tests passed.
Exit code 0.

This table records evidence, not formal gate approval.

## Configuration integrity

Batch 5E: export and import passed.

Archive SHA256:

914e71bdc3dcac5b587ae5ef1efde4907ab56a1667bb5ef816352bf782da38ad

All eight exported configuration files passed checksum verification.

## Remaining limitations

- Worker integration is pending coordination.
- Canonical test-set hash interoperability with Worker is unverified.
- Crash recovery and forced shutdown coverage are incomplete.
- Submission deadline uses checkpoints, not a hard cancellation guarantee.
- Client disconnect does not imply immediate execution cancellation.
- Compiler exit code 1 can remain ambiguous for toolchain failures.
- Readiness contention can cause transient busy responses.
- Inode limit 128 is a validated candidate, pending policy review.
- Configuration contains VM-specific values.
- Dependency and privileged helper review remain pending.
- Log leakage and cleanup fault coverage require further review.
- Production launcher, deployment security and operational recovery
  require independent approval.

Do not claim production readiness or full Security Gate completion.

## Final hardening verification - 2026-12-13

- Native launcher: PASS.
- Loopback-only HTTP listener: PASS.
- Synthetic journal leakage screening: PASS.
- Real process lifecycle ownership: PASS.
- SIGKILL with isolated lifecycle state: PASS.
- Persistent quarantine and stale marker detection: PASS.
- Graceful shutdown during active execution: PASS.
- Reusable Native HTTP smoke test: PASS.
- Historical MiniJudge unit tests: 11/11 PASS.
- BT01 synthetic C++/Python regression: 10/10 PASS.
- Submission deadline including cleanup: 33/33 targeted tests PASS.
- Final VM deployment and smoke test: PASS.
- Final runtime clean and quota empty: PASS.

Final test_runner.py SHA-256:

c49fbc822e9e674988ce1000f2e0ae0c59c6eaef15777efea97e4d77b66b8407

### Remaining limitations

- Compiler exit code 1 may include toolchain failures.
- Submission deadline uses checkpoints, not a hard request timeout.
- Abrupt crash during actual Isolate execution remains unverified.
- Worker integration and fencing validation remain pending.
- Independent security review and gate approval remain pending.
- BT01 regression used synthetic implementations, not original submissions.

Status: Native Judge MVP candidate, not production approved.

## PR #74 P1 review regression - 2026-12-14

Reviewer findings addressed:
- Oversized regular compilation artifacts are rejected without
  quarantining a successfully cleaned runtime.
- Confirmed natural process exits during output overflow are
  accepted as OLE when metadata and cleanup evidence are valid.

Regression evidence:
- Artifact targeted regression: 97 passed.
- Output overflow targeted regression: 109 passed.
- Full WSL regression: 881 passed, 1 existing warning.
- Added 22 regression test cases.

Native Isolate VM evidence:
- Environment: Ubuntu 24.04.5, Isolate 2.7.
- Tester: Huy.
- Oversized 17 MiB artifact: HTTP 503, runtime clean.
- Subsequent C++ submission: AC.
- Stdout overflow by one byte: OLE, 3/3.
- Stderr overflow by one byte: OLE, 3/3.
- Exact 1 MiB output boundary: AC.
- Subsequent Python submission: AC.
- Total: 10/10 passed.
- Final runtime cleanliness confirmed; smoke service stopped.

Limitations:
- Natural-exit scheduling is covered by deterministic unit tests;
  the native HTTP runs do not identify the exact cancellation branch.
- Worker integration, cross-language canonical test-set hashing,
  crash/deadline hardening and independent security review remain open.
- No production deployment or security gate approval is implied.

## Native in-flight crash test - 2026-12-14

Environment: Ubuntu 24.04.5, Isolate 2.7.
Tester: Huy.
Baseline commit: 1d5ce33.

Observed:
- Clean runtime before execution.
- Active lifecycle marker and populated Python sandbox confirmed.
- Judge main process terminated by SIGKILL.
- In-flight HTTP client disconnected.
- Active marker persisted after the crash.
- Remaining sandbox cgroup reported populated 0.
- Restart rejected by native runtime preflight.
- HTTP listener unavailable; no new job accepted.

Conclusion:
- Native crash fail-closed behavior confirmed.
- Persistent quarantine marker was not created because startup
  preflight rejected the runtime before lifecycle acquisition.
- HTTP readiness 503 was not observed because startup was rejected.
- Operational recovery and Worker stale-commit protection
  remain unverified.

Post-snapshot restoration verification:
- Native health live and readiness: PASS.
- C++ and Python multi-test AC: PASS.
- Unauthorized and invalid hash rejection: PASS.
- Final runtime clean and quota empty: PASS.
- Smoke service stopped successfully.
- Snapshot restoration is a test-environment recovery mechanism,
  not a validated operational recovery procedure.

## Submission deadline hardening - 2026-12-14

- Deadline starts before backend factory initialization.
- Dedicated SubmissionDeadlineError preserves deadline failures.
- Exact deadline boundary is rejected.
- No additional test case starts after deadline expiration.
- Cleanup remains mandatory.
- Cleanup failure takes precedence and blocks the runner.
- Deadline regression: 16/16 passed.
- Full regression: 889 passed, 1 existing deprecation warning.
- Native C++ and Python multi-test smoke: PASS.
- Unauthorized and invalid hash rejection: PASS.
- Final runtime clean and quota empty: PASS.

Limitation: deadline enforcement remains checkpoint-based,
not asynchronous interruption of an in-flight backend operation.

## Security self-review - 2026-12-14

- Source scan for unsafe shell execution and prohibited Isolate
  options: no matches.
- Isolate binary ownership and permissions: PASS.
- Quota helper ownership and permissions: PASS.
- Runner sudo permission restricted to the digest-pinned,
  argument-free quota probe.
- Private schema and API key permissions: PASS.
- Application and virtualenv ownership and write permissions: PASS.
- Cgroup v2: PASS.
- Native smoke HTTP listener stopped after testing.

Remaining limitations:
- Independent security review is still required.
- Operational crash recovery is not validated.
- Submission deadline enforcement is checkpoint-based.
- Worker fencing, canonical test-set hashing and E2E integration
  remain pending.
