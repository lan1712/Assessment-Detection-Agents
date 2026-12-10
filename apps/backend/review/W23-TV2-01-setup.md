# W23-TV2-01 — Core Backend setup review

Date: 2026-12-08 (ICT). Issue: https://github.com/lan1712/Assessment-Detection-Agents/issues/6.
Status: Node 24 provisioned and scaffold installation verified; acceptance remains pending owner review.

## Scope

The user requested issue #6 on `feature-w23-tv2-01` and subsequently explicitly authorized installing Node 24 to resolve the engine mismatch. This authorizes toolchain installation and setup/review preparation. It does not approve business implementation, adding application dependencies, schema changes or fixture publication. Root/module instructions and the two required TV2 Lite Pack documents were read locally. Private source material is not included here.

Scaffold PR #4 is merged at `8428e558b4a59f79f22f366507437b8486518026`, also the branch base. GitHub issue #6 had no approval comments when checked. G0 remains OPEN.

## Workspace and toolchain evidence

| Command/check | Exit | Observed result |
| --- | --- | --- |
| `git worktree add -b feature-w23-tv2-01 .worktrees/feature-w23-tv2-01` | 0 | Created isolated worktree at scaffold base; initial combined branch-creation/context check exited 1 due to sandbox denial; authorized retry succeeded. |
| `git branch --show-current` (worktree) | 0 | `feature-w23-tv2-01` |
| Initial `node --version` | 0 | `v20.19.5`; incompatible with root `>=24 <25` and `.nvmrc` `24`. |
| Official Node `24.23.0` Windows x64 MSI installation | 0 | Upgraded the existing system installation after user authorization; SHA256 matched official release checksums and Authenticode signature was valid (OpenJS Foundation). |
| Final `node --version` | 0 | `v24.23.0`; resolves to the existing system Node installation and satisfies root engines. |
| `npm --version` | 0 | `11.6.2` |
| `tsc.cmd --version` | 0 | `5.9.3`, global installation only; not a workspace dependency. Plain `tsc` was blocked by PowerShell script policy. |
| Initial `npm.cmd ci --ignore-scripts --offline --no-audit --no-fund` | 1 | `EBADENGINE`: Node 20 did not satisfy root engine. |
| Final `npm.cmd ci --ignore-scripts --offline --no-audit --no-fund` | 0 | On Node 24, installed the two existing workspace links successfully. No application dependencies added or lifecycle scripts executed. |
| `npx.cmd --offline --no-install ai-devkit memory search --query 'W23 TV2 backend setup' --limit 5` | 1 | `ENOTCACHED`; optional memory unavailable. No DevKit reinitialization. |
| `npx.cmd --offline --no-install ai-devkit task list --name w23-tv2-01 --json` | 1 | `ENOTCACHED`; optional task tracing unavailable. |

GitHub/registry metadata was read using PowerShell REST requests (exit 0). `gh` is unavailable. An initial restricted-network request failed; the authorized read succeeded. An initial online DevKit lookup stalled and was cancelled (exit 1); offline probes above establish availability.

Backend has no application dependencies, scripts or TypeScript configuration. The existing root lockfile is version 3 and contains only the two workspace links. Root `node_modules` contains extraneous packages from an existing local environment; these are not evidence of this branch's dependencies. Use the isolated worktree for the eventual deterministic install.

## Shared workspace review proposal

- Retain one `@codentity/backend` workspace: TV2 owns API/modules/middleware/Prisma; TV6 owns workers/queues/integrations.
- Retain the existing API and worker scaffold paths under that package; entrypoint/build scripts need joint review before addition.
- Keep one Prisma schema location, one root lockfile and shared domain/config/DTO ownership. No table, queue, service, migration or runtime is added by this task.
- TV6 must approve the exact dependency proposal and shared paths; TV5 must review the Auth/Assignment fixture expectations. Approval is pending, not inferred from this document.

## Fixture preparation and checks

Synthetic Auth/Assignment scenario candidates are prepared only under ignored `local-evidence/w23-tv2-01/`. They are explicit mocks for review, not working endpoints, seed accounts or validated public contracts. No usable token, password hash, secret or real account data is included. The private source fixture file is preserved byte-for-byte locally for owner comparison; it does not supply Auth/Assignment cases, so those candidates are separately identified as newly authored.

Local checks cover JSON parsing, explicit mock/review labels, unique scenario IDs and the presence of Auth/Assignment scenarios. They do not establish API response correctness, RBAC enforcement or schema conformance. Publication and delivery to TV5 remain blocked pending the appropriate owner authorization. Do not stage `local-evidence/` or the Lite Pack.

## Remaining acceptance checks

1. Node `24.23.0` installed with explicit user authorization; npm `11.6.2` retained and root scaffold `npm ci` succeeded. Joint review of application dependency pins is still required.
2. TV6 reviews shared paths, exact pins and any resulting root lockfile diff before dependency installation is treated as approved.
3. TV5 reviews the private mock candidates against the authorized DTO revision; obtain artifact-specific permission before including payloads in a public PR.
4. Run approved workspace typecheck/build/tests after tooling/configuration exists. Currently none exists: no application test, build, database or migration PASS is claimed.
5. Request independent review from `Thanh-Tai-0990` and `Dieu-Dinh` through the user-authorized PR. Do not close issue #6 or mark G0/G1 passed.

Documentation-only change: application smoke tests and bug regression tests are not applicable. Final JSON/workspace and whitespace checks are recorded in the companion local verification evidence. The user authorized publishing these two review documents through a feature-branch PR; private fixtures remain excluded. No merge or deployment is authorized.

## Final verification evidence

`node local-evidence/w23-tv2-01/verify.cjs` exited 0: 10 setup checks passed, 0 failed. Checks cover branch, workspace/lockfile topology, mock labels and scenario coverage, private reference byte preservation, Git exclusion of private artifacts, unchanged tracked files, document whitespace and `git diff --check`. The script and detailed JSON evidence remain local and ignored.

The first PowerShell verification attempt exited 1 because Windows PowerShell `ConvertFrom-Json` cannot parse the npm lockfile's valid empty-string package key. Verification was rerun with Node's JSON parser; the lockfile was not modified to work around the shell limitation. The final setup check runs under Node 24.23.0. Scaffold installation succeeds, but no application behavior or application dependency compatibility is claimed.

Public diff consists of this report and the dependency proposal only. Synthetic scenario candidates are prepared, but actual DTO request/response fixture approval and handoff remain pending. No independent review has occurred yet; issue acceptance is not complete.
