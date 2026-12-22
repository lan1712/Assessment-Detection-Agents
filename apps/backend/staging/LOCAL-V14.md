# Backend API #106 — local review implementation

The user approved local synthetic implementation on 21 December 2026, including
classes, membership, deliveries, and the requested `WAITING_DEADLINE` read behavior.
The branch is `V14-tv2-05`, based on `5eb27a6`.
This document records requirements, design, implementation progress and testing.

`local-v14-worker.mjs` is the review entrypoint. The existing Wrangler configuration
continues to select `worker.mjs`, which serves authentication, the staging v2 API from #122,
and scheduled publication. No remote configuration, schema, migration, frontend or Worker schedule
is changed. Shared schema/DTO adoption still needs TV2, TV6 and consumer review.

## Behavior

- A Lecturer creates/renames their classes, lists active members, adds/removes
  registered Student MSSV values, and issues a rotating join code. A Student joins
  with that code. MSSV values remain strings, including leading zeroes.
- A delivery references a revision approved by the same Lecturer. Each class has
  its own delivery and schedule. At creation, active class members and directly
  named students are snapshotted and deduplicated by user ID. Origin is CLASS,
  DIRECT or BOTH. Removing membership changes future deliveries, preserving
  earlier recipient snapshots. Joining later does not grant old deliveries.
- Only the owner lists their classes/members/deliveries/gradebook. Students list
  their recipient deliveries and read their own result. Unknown/out-of-scope
  resources return 404, wrong roles 403, missing/expired sessions 401.
- Eligible unpublished low-risk results return `WAITING_DEADLINE` before the DB
  deadline and `GRADING` at/after it while publication is pending. GET never writes
  a publication. Only a current publication exposes a final score. A latest REVOKE
  returns `PENDING_REVIEW`, clearing the previous score. All responses use no-store.
- Student nonpublished results contain only status. Internal evidence, proposed
  scores, reasons, source, peer results, job coordinates and Viva never enter the
  Student result. Gradebook uses a separate explicit field allowlist.

## Implementation

The ten class/delivery operations from #106 are implemented under `/api/v2`.
The two result reads are the limited #112/#113 integration scope approved here;
hold/review writes and scheduled publication remain with their owning tasks.

`worker.mjs` exposes a factory that injects an authenticated v2 handler only for
the local entrypoint. The default exported production Worker uses no injection.
The local wrapper maps authentication errors into the v2 error DTO; v1 envelopes,
session rotation, origin checks and cookie behavior remain unchanged.

`v14-api.mjs` handles dispatch/classes, `v14-membership.mjs` handles membership
and codes, `v14-deliveries.mjs` handles recipient snapshots, and `v14-results.mjs`
reads results in one permission-scoped SQL statement, including the publication
views. `v14-http.mjs` bounds/parses JSON and handles idempotent transactional writes.

POST keys are scoped to actor, method and actual path. Validated input is normalized
before hashing. Requests, mutations and events use one D1 batch. A duplicate request
aborts the batch; the API reconciles the stored request without retrying writes.
Membership/recipient sets are selected inside the transaction. SQL uses parameters;
the code array is bound as JSON to stay within the documented
[D1 parameter limit](https://developers.cloudflare.com/d1/platform/limits/).

The authorized Review05 SQL/OpenAPI files stay in ignored local storage and are
not included in this change. Tests use an empty in-memory SQLite database with
foreign keys and a small D1 binding adapter. They do not provision, migrate or
connect to any remote database. The #103 revision and grading outcomes are explicit
synthetic fixtures; no submitted source is executed.

## Local commands

From this worktree, set `REVIEW05_DIR` to the authorized directory containing
`schema.sql` and `OpenAPI-v1.4.json` from Review05. No credentials are required.

```powershell
$env:REVIEW05_DIR = (Resolve-Path local-evidence/issue-106/review05).Path
node --test apps/backend/staging/v14.test.mjs apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs
npm run test --workspace=apps/backend
npm run typecheck --workspace=apps/backend
npm run build --workspace=apps/backend
```

`v14.test.mjs` requires the external local pack and is intentionally separate from
the existing staging/auth test command. Do not execute scripts from the supplied
pack to run these API tests; only its SQL/schema data are read locally.

## Progress and evidence

- [x] Local scope approved; requirements/design mapped above.
- [x] Failing tests observed before class, membership, delivery and result behavior.
- [x] Classes/membership/join-code and atomic recipient snapshots implemented.
- [x] Scoped result/gradebook reads and deadline/publication privacy implemented.
- [x] Rollback, replay, concurrent requests, lost commit response and 200 recipients tested.
- [x] Empty streamed POST regression reproduced (400 instead of 200), then fixed.
- [x] Final HTTP smoke and verification recorded below.
- [ ] Independent review and shared schema/DTO acceptance (not obtained).

Final evidence, 21 December 2026:

| Check | Result |
| --- | --- |
| `node --test apps/backend/staging/v14.test.mjs apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs` | Exit 0; 34 passed, 0 failed (25 new test cases including nested cases, 9 existing auth/API cases). |
| `npm run test --workspace=apps/backend` | Exit 0; 197 passed, 1 skipped (optional Python digest cross-check), 0 failed. |
| `npm run typecheck --workspace=apps/backend` | Exit 0; existing TypeScript backend. |
| `npm run build --workspace=apps/backend` | Exit 0; existing TypeScript backend. |
| `node --check` for every staging `.mjs` file | Exit 0; includes new JavaScript files outside TypeScript compilation. |
| `git diff --check` | Exit 0. |
| Throwaway loopback HTTP smoke against `local-v14-worker.mjs` | Exit 0; five groups passed: authentication, classes/membership/join, two-class delivery/concurrent replay/ownership, deadline/publication/revoke privacy, logout/relogin persistence. Server and script cleaned up. |
| `npx --offline ai-devkit lint` and `lint --feature issue-106` | Exit 1, ENOTCACHED; no installation or re-init attempted. |

The smoke uses the actual HTTP entrypoint and real-time local SQLite with the D1
binding adapter. Publication is an explicit synthetic DB fixture, not a Worker
execution. Unit tests control the DB clock for exact deadline boundaries. The
initial smoke failed on empty streamed join-code POST (400); a regression test
reproduced it before the fix, and the complete smoke then passed twice. A review
test also caught explicit `student_codes:null` silently selecting the class;
it now returns 400 with no write. Large-list tests first failed with a simulated
D1 100-binding limit; JSON-array binding resolved the failure.

Miniflare is unavailable locally. These checks do not establish workerd/D1
compatibility, D1 concurrency, remote durability, or end-to-end #103 submission
integration. No independent review has occurred. A self-review and an analysis-only
simplification pass traced all new handlers and confirmed that staging configuration,
schema and the default auth behavior remain unchanged. No additional refactor was
applied. Logs stay under ignored `local-evidence/issue-106/`; no coverage claim or
G0/G1 sign-off is made. Task tracing was not started; the approved local scope and
this checklist record progress.

## Confirm with Tai and frontend before integration

Tai/TV6: approve shared schema/views and idempotency/event conventions; supply the
#103 approved revision integration; confirm opening/closing schedules, ready/hash
invalidation on regrading, newest-generation rules and publication writes. The API
derives effective SCHEDULED/OPEN/CLOSED display from DB time without changing stored
delivery status. Worker must maintain the stored status used by submission guards.

Frontend/TV5: confirm raw v2 DTOs, empty lists, recipient snapshots, timestamp precision,
error decoding and score removal after REVOKE. Show WAITING_DEADLINE separately from
manual review. Refetch after the deadline; never reveal scores from the browser clock.

Local policy defaults needing team confirmation: join codes live 24 hours and are
returned once; retrying an already-issued code key returns 409
JOIN_CODE_ALREADY_ISSUED (issue a new intent to rotate). Limit member/direct-code
lists to 200, names to 200 characters, codes to 64 characters, JSON to 16 KiB, and
timestamps to whole Unix seconds with explicit timezone. Empty recipient sets are
rejected. `affected` counts distinct registered students whose requested membership
state is set, including an already-satisfied state. Individual deadline overrides
and changes to old recipient snapshots are outside this local scope.

Independent review request prepared for Dinh plus TV6/affected owners: inspect
authorization on every read/replay, transaction rollback and concurrent keys,
recipient snapshot semantics, v2 compatibility, deadline/revocation privacy and
the default entrypoint regression. No message has been sent on the user's behalf.

## Postman update requested by the user

Added and read back 15 requests in the existing Codentity collection: two local
login requests, eight class/member requests (ADD and REMOVE have separate examples),
three delivery requests and two result reads. All new requests use the proposed
loopback port 8787, manual placeholders, Vietnamese instructions and no new scripts
or variables. No backend requests were executed as part of this Postman update.
Port 8787 requires a running local v1.4 entrypoint; no persistent server was started.

The collection update tool stripped old URL ports, file selection and secure-variable
metadata. All 19 existing request definitions, including URL ports and the selected
file, were restored and compared with the original snapshot. New requests were also
read back and verified. Three existing collection variables still need their Secure
flags restored, including two existing Vault references that the available tools do
not preserve. Metadata only (no token values) was retained in the ignored file
`local-evidence/issue-106/postman-variable-metadata-before.json`. Manual Postman UI
relinking remains unresolved; do not report all old collection settings preserved.
