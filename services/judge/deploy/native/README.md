# Native Judge MVP - Deployment Reference

Status: MVP candidate, pending independent security review.

## Architecture

Worker -> Internal HTTP API -> TestRunner -> Native Isolate

- C++17 and Python 3 single-file submissions.
- Compile/prepare once, execute each test in a fresh sandbox.
- Exclusive sandbox lifecycle ownership.
- No host execution fallback.
- No database, Redis or LLM credentials required by Judge.
- Technical failures return errors without accepted grading evidence.

## Validated environment

- Ubuntu Server 24.04.5 LTS
- Linux kernel 6.8.0-155
- Python 3.12.3
- GCC/G++ 13.3.0
- Isolate 2.7
- cgroup v2
- Dedicated VirtualBox VM: 1 vCPU, 2 GiB RAM
- Dedicated unprivileged Judge service account
- Dedicated ext4 loopback storage with enforced user quotas

## Configuration inventory

- helpers/quota-state-probe.c:
  Read-only kernel quota evidence helper.
- helpers/judge-quota-start.sh:
  Fail-closed quota startup verification.
- systemd/judge-quota.service:
  Quota initialization before Isolate startup.
- systemd/isolate-quota.conf:
  Isolate service dependency configuration.
- config/isolate.conf:
  Validated Isolate configuration snapshot.
- config/judge-isolate.tmpfiles.conf:
  Runtime directory configuration.
- config/judge-quota-probe.sudoers.example:
  Restricted quota probe authorization example.
- requirements-native.lock:
  Dependency snapshot from the validated VM.
- SHA256SUMS:
  Integrity manifest for exported configuration files.

## Deployment requirements

These files are reference snapshots, not an automatic installer.

Before deployment:

1. Provision an approved dedicated Linux environment.
2. Install and independently verify Isolate and toolchains.
3. Configure cgroup v2 and dedicated sandbox identities.
4. Provision dedicated sandbox storage and enforce user quotas.
5. Review all filesystem paths, ownership and permissions.
6. Review and rebuild the quota probe from trusted source.
7. Review the restricted sudo authorization using visudo.
8. Configure quota startup ordering and runtime directories.
9. Install reviewed dependencies in a dedicated virtual environment.
10. Install Judge application files under trusted ownership.
11. Provision the authorized RC1 schema and internal API key privately.
12. Verify runtime readiness, cleanup and quota evidence.
13. Run authorized synthetic integration and security tests.
14. Obtain independent review before accepting real submissions.

The exported UUID, loop device, UID/GID and binary digests
are specific to the validated VM.

EnvironmentVerifier and the privileged helper contain
environment-specific checks. Adapt and review them together.

Do not copy sudoers rules or enable privileged helpers blindly.

## Internal API

- POST /internal/v1/judge
- POST /internal/v1/static
- GET /health/live
- GET /health/ready

Contract: OpenAPI 1.1 RC1.

Authentication: X-Internal-API-Key.
Correlation: X-Request-ID.

Academic verdicts: AC, WA, CE, RE, TLE, MLE, OLE.

Technical failures must not produce accepted grading evidence.

Busy execution is retryable.
Unavailable or quarantined execution is non-retryable.

Worker must validate response identity, generation,
fencing token, deployment epoch, test order and weights.

## Operational safety

- Do not expose Judge directly to the public internet.
- Never execute submissions outside the sandbox.
- Do not bypass readiness or quota verification.
- Do not manually remove quarantine markers to resume execution.
- Investigate and verify cleanup before recovery.
- Keep private schemas, keys and submission data out of Git.
- Use synthetic fixtures until the security gate is approved.

The temporary VM smoke entrypoint is not a production launcher.

See EVIDENCE.md for observed test results and remaining limitations.

## Reusable smoke validation

The native_smoke_entrypoint.py launcher and smoke_test.py
are provided for the validated dedicated VM environment.

Run the launcher as the dedicated judge-runner account.
Keep the HTTP listener on loopback during synthetic testing.
Use the protected local RC1 schema and test API key.

Run smoke_test.py while the service is ready.
Stop the service and verify runtime cleanup afterward.

These files are deployment references, not a portable
production installer. Machine-specific paths, quotas,
permissions and version pins require review.

## Worker integration status

Synthetic Worker SANDBOX integration was verified on 2026-12-15.

- Worker PR #85 includes a dedicated SANDBOX E2E harness.
- C++17 and Python direct adapter verdict matrix: 14/14 PASS.
- Full Worker Pipeline: 8/8 jobs SUCCEEDED, reported by TV6.
- Both Native Judge results were AC and both Static results were OK.
- AI assessment and similarity remained synthetic/mock.
- Canonical UTF-8 hash interoperability: 12/12 synthetic vectors.
- Native response identity verification: 9/9 PASS.

Native Judge does not independently recompute test_set_hash.
The normative contract requirement remains pending confirmation.

Submission deadline enforcement remains checkpoint-based.
Operational crash recovery remains unverified.
A planned restart does not establish crash recovery.

Temporary Worker SSH access was revoked and the shared test API
key was rotated after E2E. Runtime cleanup was verified and the
dedicated test VM was shut down.

See EVIDENCE.md for detailed observations, attribution and
remaining limitations.

Independent security review and formal Security Gate approval
remain required before accepting real submissions.
