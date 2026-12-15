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

## Worker SANDBOX integration and final verification - 2026-12-15

This section supersedes earlier pending Worker integration and
canonical interoperability status entries. Earlier sections remain
historical verification records.

### Verification baseline

- Issue: #48.
- Native Judge PR: #74.
- Native Judge implementation baseline:
  `37b008f66d243631875221aa4d45df8f4d98da5f`.
- Worker PR: #85.
- Worker SANDBOX harness commit:
  `f1fe398f6f20c76f44413dd0426ed967e428baf9`.
- Worker PR #85 merged into main:
  `ffffa30f2bad54777cf9e1c258affbb5e72e5bbb`.
- Native Judge PR #74 was OPEN with reviewDecision APPROVED
  at the documentation precheck.
- PR approval does not imply formal Security Gate approval.
- Environment: dedicated Ubuntu 24.04.5 VirtualBox VM,
  Isolate 2.7, WSL2 and synthetic Worker infrastructure.
- Native Judge verification: TV1 (Huy).
- Worker adapter and pipeline verification: TV6 (Tai).

### Regression and configuration integrity

- Latest full Judge regression: 889/889 PASS.
- Independent regression rerun by reviewer Lan: 889/889 PASS.
- Both P1 findings were addressed and confirmed by the reviewer.
- Native HTTP integration: 20/20 PASS.
- BT01 synthetic regression: 10/10 PASS.
- Native deployment line endings: 13/13 LF.
- Exported configuration checksum verification: 8/8 PASS.
- No Judge implementation changes were required for Worker E2E.

### Worker connectivity and direct adapter integration

- Worker used WORKER_MODE=SANDBOX.
- Native Judge remained bound to a loopback HTTP listener.
- Cross-machine access used a temporary authenticated SSH tunnel.
- Temporary SSH identity was restricted to local forwarding
  to the Native Judge listener.
- Shell execution and forwarding to an unauthorized destination
  were rejected.
- Authenticated liveness and readiness returned HTTP 200.
- Missing or invalid API keys were rejected.
- Worker accepted the non-mock Native Judge version.
- C++17 and Python direct adapter verdict matrix: 14/14 PASS,
  as reported by TV6 across the initial AC check and the
  subsequent 13-case matrix.

| Verdict | C++17 | Python |
|---|---|---|
| AC | PASS | PASS |
| WA | PASS | PASS |
| CE | PASS | PASS |
| RE | PASS | PASS |
| TLE | PASS | PASS |
| MLE | PASS | PASS |
| OLE | PASS | PASS |

- Compilation failure returned CE with NOT_RUN test results
  and null execution metrics.
- Static adapter integration was verified.
- Response identity and test-set hash echo matched the requests.
- Worker adapter and dispatch error handling tests were
  reported passing by TV6.

An initial verdict harness incorrectly expected a status property
on the adapter return value. The adapter already enforced HTTP 200.
The corrected harness passed 13/13 with exit code 0.
No Native Judge implementation change was needed.

### Canonical test-set hash interoperability

The Worker canonical JSON implementation was compared with Python
using synthetic test-case arrays.

- Node.js/Python comparison: 12 vectors.
- Legacy Python ASCII-escaped serialization: 9/12 matched.
- Python UTF-8 serialization with ensure_ascii=False:
  12/12 matched.
- Fixtures included Vietnamese text, emoji, combining characters,
  escaping, LF/CRLF and ordered test-case arrays.
- Hash semantics: 4/4 PASS.
- Object key order did not change the digest.
- Array order, expected output and LF/CRLF changes affected
  the digest as expected.

The comparison is limited to the tested schema-shaped fixtures,
ASCII object keys and valid Unicode string values. It does not
establish a general-purpose canonical JSON standard.

A Native Judge Python submission containing Vietnamese test data
returned AC for all three cases using the compatible UTF-8 digest.

Native Judge validates the source SHA-256 but currently echoes
the supplied test_set_hash without independently recomputing it.

A deliberately incorrect source SHA-256 was rejected with HTTP 422.
A deliberately incorrect test_set_hash was accepted and echoed.

The latter is an observed implementation limitation, not a claim
of contract compliance. Whether independent recomputation is
required remains pending confirmation against the authorized
private contract. No unilateral contract change was made.

### Identity and fencing verification

Native HTTP identity verification: 9/9 PASS.

Verified response fields:

- schema_version
- job_id
- generation
- fencing_token
- submission_id
- source_sha256
- test_set_hash
- resource_profile
- deployment_epoch

Generation 2 and a nontrivial fencing token were exercised in
a synthetic Native Judge request.

Worker response identity validation and stale generation/fencing
tests were reviewed or reported passing by TV6.

Identity echo does not establish independent fencing enforcement
inside Native Judge. End-to-end stale-commit protection after
an actual crash remains unverified.

### Full Worker Pipeline SANDBOX E2E

Evidence reported by TV6; not independently rerun by TV1.

The SANDBOX harness is retained in Worker PR #85:

- apps/backend/tests/contract/worker.sandbox.mysql.test.ts
- apps/backend/scripts/worker-sandbox-smoke.py

The existing MOCK harness was retained separately.

Observed results:

- Native Judge authenticated readiness: HTTP 200.
- Two synthetic submissions accepted: HTTP 201.
- One C++17 submission and one Python submission.
- Eight pipeline jobs: 8/8 SUCCEEDED.
- JUDGE, STATIC, SIMILARITY and ASSESS completed for both languages.
- SandboxResults: 2/2 AC.
- Static CodeMetrics: 2/2 OK.
- Evaluations: 2/2 PENDING_REVIEW.
- No job last_error_code was recorded in the reported successful run.
- Evidence hashes were present.
- AI assessment and similarity remained synthetic/mock.
- Disposable database and Redis cleanup were reported by TV6.
- Harness exit code: 0.

| Native Judge result | C++17 | Python |
|---|---:|---:|
| Verdict | AC | AC |
| Passed cases | 1/1 | 1/1 |
| Runtime | 31 ms | 38 ms |
| Memory | 376 KiB | 3960 KiB |
| Correctness score | 5.00 | 5.00 |

These are individual synthetic observations, not performance
guarantees or evidence of production readiness.

The successful pipeline verifies the normal SANDBOX integration
path. It does not establish full retry, crash recovery or
stale-commit fault coverage.

### Post-E2E runtime verification

TV1 verified the dedicated Native Judge VM after Worker E2E.

- Post-E2E runtime checks: 10/10 PASS.
- Additional runtime state verification: 12/12 PASS.
- Authenticated liveness and readiness: HTTP 200.
- No active Isolate process.
- No residual sandbox box or sandbox cgroup.
- No active or quarantine lifecycle marker.
- Runtime metadata directory empty.
- No residual sandbox user quota usage.
- Environment and idle verifiers passed.
- No matching cleanup failure or critical error was observed
  in the inspected post-E2E journal window.

These observations do not establish a long-duration memory
leak or exhaustive log leakage assessment.

### Compiler error mapping review

The current implementation maps a qualifying compiler runtime
error with exit code 1 to CE when metadata, signal, OOM and
termination conditions are consistent with that mapping.

Other technical failures must not produce accepted grading
evidence. Unconfirmed cleanup remains fail-closed.

CE results contain NOT_RUN test cases with null execution metrics.

Compiler exit code 1 may also represent a toolchain internal
failure. The mapping cannot distinguish every such failure
from an ordinary compilation error.

No implementation change was made during this review.

### Submission deadline review

The submission deadline is based on a monotonic clock and
includes preparation, execution and cleanup budget.

The implementation checks the deadline at lifecycle checkpoints,
including before backend initialization and around test execution.
Cleanup remains mandatory.

Existing targeted deadline evidence:

- Earlier targeted tests: 33/33 PASS.
- Subsequent deadline regression: 16/16 PASS.

Per-operation process supervision has separate timeout handling.

The absolute submission deadline is not propagated as a hard
asynchronous cancellation deadline to every backend operation.
An in-flight operation may continue until its own supervision
or the next submission deadline checkpoint.

No implementation change was made during this review.

### Crash behavior and operational recovery

The previous actual in-flight Isolate crash test established
fail-closed behavior after SIGKILL.

Operational recovery remains unverified.

Persistent stale lifecycle state must not be bypassed merely
to resume execution. A reviewed recovery procedure must define
ownership, cleanup, quota verification and safe restoration.

Snapshot restoration used during earlier testing is not a
validated operational recovery procedure.

A planned stop/start during API key rotation succeeded with
clean runtime checks. This is planned restart evidence only,
not operational crash recovery evidence.

### Temporary access revocation and credential rotation

After TV6 confirmed completion of Worker E2E:

- Temporary Windows firewall rules were removed.
- Temporary VM NAT forwarding was removed.
- Temporary SSH authorized key, account, group and home
  directory were removed.
- Original SSH configuration was restored and validated.
- A fresh administrator SSH connection succeeded.
- The shared test API key was rotated.
- The Native Judge service was restarted using the new key.
- API key ownership and restricted permissions were preserved.
- Authentication regression: 6/6 PASS.

| Authentication check | Observed HTTP status |
|---|---:|
| Missing key, readiness | 401 |
| Old key, liveness | 401 |
| Old key, readiness | 401 |
| Invalid key, readiness | 401 |
| New key, liveness | 200 |
| New key, readiness | 200 |

- Environment and idle verification passed after rotation.
- Native Judge continued to listen only on loopback.
- Final VM security verification: 11/11 PASS.
- Native Judge was stopped cleanly.
- No remaining Native HTTP listener.
- No active or quarantine marker.
- No residual sandbox box, cgroup, process or metadata.
- No residual sandbox user quota usage.
- Final host verification: 5/5 PASS.
- VM shut down gracefully.
- Temporary firewall rules and Judge TCP listeners were absent.
- Original loopback-only administrator NAT configuration retained.

No API key values, private SSH keys, private schemas or original
submission data are included in this evidence.

Temporary access revocation and key rotation do not constitute
formal Security Gate approval.

### Current status and remaining limitations

Native Judge MVP candidate validated with synthetic Worker
SANDBOX integration.

The following remain open:

- Reviewed operational crash recovery procedure and validation.
- Hard asynchronous submission deadline enforcement.
- Compiler exit-code ambiguity for internal toolchain failures.
- Confirmation of normative test_set_hash recomputation rules.
- Actual crash-related Worker stale-commit protection coverage.
- Independent security review and formal Security Gate approval.
- Remaining dependency, privileged helper, deployment security,
  quota policy and operational review requirements.

Do not claim production readiness or approval for real submissions.
