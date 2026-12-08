# W23-TV6-01 — Local Redis / BullMQ Verification Report

**Date:** 2026-12-08 (ICT)  
**Working environment:** Windows 11 + Ubuntu 24.04 LTS (WSL2)  
**Status:** Local verification completed (exit code `0`); exact dependency pins pending joint owner approval.

---

## 1. Scope

This report documents the isolated local verification of the Redis and BullMQ queue infrastructure for worker/queue orchestration (`@codentity/backend` worker scope):

- Verified local Redis 7 server availability on Ubuntu 24.04 WSL2 and cross-environment connectivity from Windows Node.js `v24.23.0` via `127.0.0.1:6379`.
- Executed a synthetic enqueue/consume lifecycle test (`PING` -> `ENQUEUE` -> `CONSUME` -> `COMPLETED` -> `CLEANUP`) using `bullmq` and `ioredis` inside an ignored, isolated directory (`local-evidence/redis-bullmq-test/`).
- No separate backend package/lockfile was created in the repository. No root `package.json`, root `package-lock.json`, shared interfaces, or application source files were modified. No untrusted submission code was executed.

---

## 2. Environment & Verification Evidence

| Check / Command | Exit | Observed Result |
| --- | ---: | --- |
| Legacy Windows Redis check (`redis-server.exe`) | 1 | Legacy Windows port reported `v=3.0.504`; rejected by BullMQ (`Error: Redis version needs to be greater or equal than 5.0.0`). Stopped and removed legacy Windows service from port `6379`. |
| `wsl --install -d Ubuntu-24.04` | 0 | Provisioned Ubuntu 24.04 LTS on WSL2. |
| `sudo apt update && sudo apt install redis-server -y` (WSL2) | 0 | Installed official Ubuntu Redis 7.x server package. |
| `sudo service redis-server start` & `redis-cli ping` (WSL2) | 0 | Service started cleanly; `redis-cli ping` returned `PONG` on `127.0.0.1:6379`. |
| `node --version` (Windows host) | 0 | `v24.23.0` |
| Isolated test install (`npm install bullmq ioredis --save-exact`) | 0 | Installed exact-pinned `bullmq` and explicit `ioredis` client inside `local-evidence/redis-bullmq-test/` without altering root manifests or lockfile. |
| `node verify-queue.mjs` (Windows host -> WSL2 Redis) | 0 | Connected to Redis (`PONG`), enqueued 2 synthetic jobs (`SYN-01`, `SYN-02`), consumed and completed both jobs (`SIMULATED_PASS`), and obliterated temporary queue keys. |
| `git status` (repo root) | 0 | Confirmed `local-evidence/` remains untracked/excluded from Git staging; repository maintains a single root manifest/lockfile structure. |

---

## 3. Technical Findings & Pinning Prerequisites

1. **Explicit `ioredis` Dependency Required:**  
   Installing `bullmq` alone failed at runtime with `BullMQ could not load the optional 'ioredis' package`. In ESM / Node 24 environments, `ioredis` must be explicitly pinned and installed alongside `bullmq` in `@codentity/backend` (with `maxRetriesPerRequest: null` passed in the connection configuration).
2. **Minimum Redis Server Version (`>= 5.0.0`):**  
   BullMQ relies on Redis Streams and enforces a strict `>= 5.0.0` server check during `RedisConnection.init()`. Outdated native Windows Redis 3.0.x ports cannot be used; developers on Windows must run Redis 7.x via WSL2 (or Docker / Memurai).
3. **Cross-Environment Port Forwarding:**  
   Windows Node.js `v24.23.0` connects seamlessly to the WSL2 Redis 7 instance over `127.0.0.1:6379` with zero extra network configuration once legacy Windows Redis services are cleared from port `6379`.

---

## 4. Recorded Synthetic Execution Log

Executed from isolated directory `local-evidence/redis-bullmq-test/` (`exit code 0`):

```text
1. Dang ket noi toi Redis local...
[REDIS] Trang thai ket noi: PONG

2. Bat dau ENQUEUE (Day du lieu vao hang doi)...
[ENQUEUE] Thanh cong -> Job ID: 1 | Scenario: SYN-01
[ENQUEUE] Thanh cong -> Job ID: 2 | Scenario: SYN-02

3. Bat dau CONSUME (Worker nhan va xu ly du lieu)...
[CONSUME] Dang xu ly Job ID: 1 -> Data: {"scenarioId":"SYN-01","task":"auth-token-check","payload":{"userId":"mock-user-01","role":"student"}}
[COMPLETED] Job ID: 1 xong -> Ket qua: {"result":"SIMULATED_PASS","processedAt":"2026-12-08T08:00:48.452Z"}
[CONSUME] Dang xu ly Job ID: 2 -> Data: {"scenarioId":"SYN-02","task":"mock-submission-eval","payload":{"submissionId":"mock-sub-99","language":"cpp17"}}
[COMPLETED] Job ID: 2 xong -> Ket qua: {"result":"SIMULATED_PASS","processedAt":"2026-12-08T08:00:48.712Z"}

4. Don dep hang doi tam (Cleanup)...

[HOAN TAT] Kiem thu Redis/BullMQ thanh cong (Exit code 0)!
```

---

## 5. Acceptance Criteria Checklist

- [x] **Queue PoC:** Implemented and verified standalone BullMQ + `ioredis` queue/worker proof of concept (`verify-queue.mjs`) on Node.js `v24.23.0`.
- [x] **Synthetic Enqueue/Consume Log:** Captured full `PING` -> `ENQUEUE` -> `CONSUME` -> `COMPLETED` -> `CLEANUP` execution output with exit code `0`.
- [x] **Versions & Blockers Documented:** Recorded exact runtime versions (Node `v24.23.0`, Redis `7.x` on Ubuntu 24.04 WSL2) and blockers (Windows Redis `3.0.504` rejected due to `< 5.0.0` constraint; mandatory explicit `ioredis` dependency).
- [x] **No Separate Backend Created:** Kept test artifacts strictly inside ignored `local-evidence/` without introducing any secondary backend package or duplicate lockfile.
## Summary
- Consolidated the local Redis & BullMQ queue verification report into a single review file at `apps/backend/review/W23-TV6-01-queue-setup.md` and removed duplicate report files.
- Documented exact verified versions: `bullmq@6.7.13`, `ioredis@6.1.1`, `Redis server 8.0.5` (Ubuntu 24.04.5 LTS on WSL2), `Node.js 24.23.0`, and `npm 11.6.1`.
- Added step-by-step isolated PoC reproduction steps, synthetic `enqueue`/`consume` execution evidence (`exit code 0`), and the approved internal evidence-sharing policy.
- Clarified separate Redis connection policies (`maxRetriesPerRequest` bounded/default for API Producers vs. `null` for Background Workers).
- Aligned workspace ownership and dependency approval workflow with `@nghia1408` (retaining a single `@codentity/backend` workspace and single root `package-lock.json`).

## Related Issue
Closes #10

## Verification
- **Redis Health Check:** `redis-cli ping` returned `PONG` against Redis `8.0.5` (`build=d47fc40702b1fad8`) listening on `127.0.0.1:6379` (WSL2).
- **Queue Lifecycle PoC:** Executed `node verify-queue.mjs` inside ignored `local-evidence/redis-bullmq-test/` (`SYN-01`, `SYN-02` enqueued, consumed, completed with `SIMULATED_PASS`, and obliterated with `exit code 0`).
- **Repository & Git Hygiene:** Verified via `git status` and `git diff --check` that no root manifests, root lockfiles, application code, Lite Pack files, or `local-evidence/` artifacts are committed.

## Scope & Gate Disclaimer
- **Out of Scope:** No production workers, processing pipelines, or workspace dependency installations are included in this PR.
- **Gate Status:** G0 and G1 remain **OPEN**; this PR does **not** mark G0 or G1 as PASS.
## 6. Next Steps
1. **Dependency Pin Approval:** Add exact versions for `bullmq` and `ioredis` (matching `local-evidence/redis-bullmq-test/package.json`) to `dependencies.md` for joint review with TV2.
2. **Workspace Installation:** After approval, install `bullmq` and `ioredis` into `@codentity/backend` via the root npm workspace (`save-exact=true`, `engine-strict=true`) and verify the single root `package-lock.json` diff.
3. **Production Worker Integration:** Implement actual queue definitions, retry/backoff policies, and Judge handoff consumers in a subsequent scoped PR once G0/G1 gates are cleared.
