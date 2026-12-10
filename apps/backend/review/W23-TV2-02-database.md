# W23-TV2-02 — Database verification

Date: 2026-12-09 (ICT). Issue: https://github.com/lan1712/Assessment-Detection-Agents/issues/12.
Status: local verification completed with findings; independent owner review pending. Issue remains open; G0 remains OPEN.

## Authorized scope and workspace

The user approved the concrete local verification plan in this chat with “làm đi”. Scope covers the supplied private candidate as unchanged test input, a separate worktree, disposable MySQL 8.4 and Node 24 containers, matched Prisma CLI/client 6.19.3, synthetic checks and resource cleanup. This is permission to test, not approval of a schema baseline, permanent application dependencies, public fixture publication or deployment.

Branch: `codex/w23-tv2-02-docker`, based on `4463573`. One backend package and its shared manifest/schema remain unchanged. Private inputs, generated DDL, tooling lockfile and detailed logs are retained only in ignored `local-evidence/w23-tv2-02/`. This report contains verification metadata, not the private schema, source documents or fixture payloads.

## Findings requiring TV2/TV6 review

1. **High — Prisma-generated DDL is not equivalent to the supplied bootstrap.** Both create 20 tables, 20 primary keys, 27 unique constraints and 38 foreign keys. Bootstrap creates 39 CHECK constraints; Prisma-generated DDL creates none. A direct synthetic counterexample was accepted by generated DDL and rejected by the bootstrap CHECK. Do not adopt generated DDL as the complete migration without reviewed custom SQL.
2. **High — collation changes behavior.** All 20 bootstrap tables use `utf8mb4_bin`; all 20 Prisma-generated tables use `utf8mb4_unicode_ci`. A case-variant synthetic username was accepted under the former and rejected under the latter. The bootstrap collation also treated a trailing-space variant as a duplicate. Username canonicalization and the intended comparison behavior need owner agreement; no collation was changed.
3. **Medium — Prisma drift detected after successful bootstrap.** `migrate diff --exit-code` returned 2 and reported the default expression of `assignments.template_code`: the database-rendered expression includes a `_latin1` introducer while the candidate declares an empty-string generated default. This is a recorded comparison finding, not a failed bootstrap. No repair was applied.
4. **Revision/acceptance blocker.** Module guidance requests an authorized RC2 input; the supplied artifacts are marked REVIEW. The user approved testing this supplied candidate, but owner confirmation of the accepted revision and joint database/job design review remain pending.

## Environment and isolation

MySQL reported `8.4.13`; tooling reported Node `v24.23.0`, Prisma CLI/client `6.19.3`, and Debian OpenSSL 3 engine target. Docker Engine was `28.3.2` using `desktop-linux`.

Pinned image digests used for execution:

- `mysql@sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378`
- `node@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f`

Tooling installation used outbound package access in its disposable container. Before schema checks, its bridge connection was removed and both containers used only a dedicated internal Docker network. Neither container exposed host ports or mounted the Docker socket, existing databases or source directories. A fresh named volume stored only this trial's database. Empty-password root access was limited to the isolated throwaway environment; no real credentials or data were used.

## Commands and fresh evidence

All commands below ran in this session. The working directory for Prisma commands was `/trial` inside disposable tooling. Synthetic database URLs targeted only the named test container. Long command details and stdout/stderr are in private logs; no application tests or API functionality are claimed.

| Command/check                                                                                                         | Exit | Observed result                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git worktree add -b codex/w23-tv2-02-docker <approved-worktree> HEAD`                                                | 0    | Isolated checkout created and attached to chat.                                                                                                                                                   |
| `docker pull mysql:8.4` and `docker pull node:24-bookworm-slim`                                                       | 0    | Resolved image digests recorded above.                                                                                                                                                            |
| `docker version`, `docker ps`                                                                                         | 0    | Engine reachable outside sandbox; initial restricted connection attempts exited 1, Access is denied.                                                                                              |
| `sh /tmp/tooling.sh`                                                                                                  | 0    | Installed tooling inside disposable container; exact direct package pins and generated package lock saved privately. npm emitted install-script warnings; later explicit Prisma checks succeeded. |
| `node local-evidence/w23-tv2-02/static-review.cjs`                                                                    | 0    | 20 model/table mappings and 38 FK names match; 39 unique CHECK names. Input SHA-256 recorded privately.                                                                                           |
| Preflight SQL `SELECT COUNT(*) FROM information_schema.tables ...`                                                    | 0    | First test schema contained 0 tables before bootstrap.                                                                                                                                            |
| `mysql -uroot w23_trial < /tmp/bootstrap.sql`                                                                         | 0    | Unchanged supplied bootstrap applied without force/ignore-errors; final inventory 20 tables, 38 FKs, 39 CHECKs.                                                                                   |
| `npx --no-install prisma validate --schema schema.prisma`                                                             | 0    | Candidate valid under Prisma 6.19.3.                                                                                                                                                              |
| `npx --no-install prisma generate --schema schema.prisma`                                                             | 0    | Client generated successfully.                                                                                                                                                                    |
| `node smoke.cjs` with first test schema URL                                                                           | 0    | 17 passed, 0 failed through actual generated Prisma Client.                                                                                                                                       |
| `npx --no-install prisma migrate diff --from-empty --to-schema-datamodel schema.prisma --script`                      | 0    | Generated fresh-schema DDL privately.                                                                                                                                                             |
| Second schema preflight table count                                                                                   | 0    | 0 tables before generated DDL execution.                                                                                                                                                          |
| `npx --no-install prisma db execute --file generated.sql --url <second-test-schema>`                                  | 0    | Generated SQL applied; 20 tables and 38 FKs, 0 CHECKs. This is not migration-history acceptance.                                                                                                  |
| `node generated-smoke.cjs` with second test schema URL                                                                | 0    | Both behavioral differences in findings 1 and 2 confirmed.                                                                                                                                        |
| `npx --no-install prisma migrate diff --from-url <first-test-schema> --to-schema-datamodel schema.prisma --exit-code` | 2    | Default-expression drift finding recorded above.                                                                                                                                                  |
| Docker inspection                                                                                                     | 0    | Internal network true, empty host port bindings, both containers isolated during checks.                                                                                                          |
| `docker rm -f <two-trial-containers>`, `docker volume rm <trial-volume>`, `docker network rm <trial-network>`         | 0    | Only this trial's resources removed; label-filtered final inventories empty. Downloaded images retained.                                                                                          |
| Offline AI DevKit lint/memory probes                                                                                  | 1    | ENOTCACHED; optional tooling unavailable. No reinitialization. Initial online memory attempt stalled and was cancelled, exit 1.                                                                   |

The initial local static helper failed because its keyword scan mistook `ON DELETE RESTRICT` for a DELETE statement. The helper was corrected and rerun successfully; private schema inputs were unchanged. No production behavior was implemented, so a production-code red/green regression cycle is not applicable.

## Smoke coverage and limits

The 17 checks cover Prisma read/write, valid membership acceptance, duplicate submission rejection (1062), membership FK rejection (1452), selected CHECK rejections (3819), invalid JSON rejection (3140), valid JSON, exact decimal scale, UTF-8 LF/CRLF round trips, username case/trailing-space behavior, multiple RESEARCH rows with nullable OFFICIAL discriminator, invalid discriminator rejection, duplicate run key rejection, and invalid/valid job stage-subject combinations.

These checks do not cover all 39 CHECK constraints, concurrent submissions, transaction rollback/races, ownership roles across rows, all OFFICIAL evidence combinations, same-batch selected attempt semantics, frozen rubric sums, worker lease/fencing, queue recovery or provider budgets. No API server/worker exists in the tested scaffold. No paid/live provider or submitted code execution occurred. Existing-data upgrades, Prisma migration-history deployment and rollback were not tested; both schemas were fresh and disposable.

## Independent review handoff

Review requested through this local handoff for `Thanh-Tai-0990` (TV6/shared schema and job design) and `Dieu-Dinh` (affected consumer behavior). No external review request or message has been sent; no independent review result is claimed. The user can route this report and the access-controlled local logs through the approved channel. Review must settle constraint preservation, collation/canonicalization, default-expression drift and accepted candidate revision before adoption or closing issue #12.

## Final artifact verification

`node local-evidence/w23-tv2-02/verify-evidence.cjs` exited 0: all seven expected successful runtime stages have recorded exit 0, drift has expected finding exit 2, smoke has 17 PASS/0 FAIL, copied private inputs match original SHA-256, cleanup inventories are empty, and report whitespace is clean. `git diff --check` exited 0. The change consists only of this review report. Detailed evidence remains local and ignored. Independent review and schema adoption remain pending; this report does not close issue #12 or authorize merge/deployment.
