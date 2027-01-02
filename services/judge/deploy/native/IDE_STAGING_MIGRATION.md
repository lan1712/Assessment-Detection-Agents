# T3-02 (#161) — two-box IDE staging migration and rollback

Status: **review candidate only**. No authorization to merge, close QA114,
change VPS configuration, or deploy is implied by this runbook.

## Verified source and evidence

- Base commit: `254becfae4d171266c979e208435c502e6fe0915`.
- VM-tested commit: `a9916899f66ffc9086b2d4125bca36b67c0a6799`.
- VM-tested source tree: `e40b62ab137bd8373f36586647215efc0a12b107`.
- Candidate ZIP SHA-256:
  `650a616296663daf115be9c3d0242121767e7bb6914cf70ba4e8810b2cef5629`.
- VM: Judge-MVP, VirtualBox, 2 vCPU, 2 GiB RAM.
- Recovery session: `judge-ide-recovery-A6E45z`, 31 December 2026 ICT.
- Regression: 909 passed, 10 skipped, 33 subtests passed;
  HTTP run/fence opt-in: 12 passed (one TestClient deprecation warning).
- Original benchmark: [PR #162](https://github.com/lan1712/Assessment-Detection-Agents/pull/162#issuecomment-8195938938).
- Previous six-run real Judge integration:
  [#161](https://github.com/lan1712/Assessment-Detection-Agents/issues/161#issuecomment-8227131065)
  and [#163](https://github.com/lan1712/Assessment-Detection-Agents/pull/163#issuecomment-8227149687).
- Recovery evidence package: `T3-02-Recovery-VM-Evidence.tar.gz`,
  SHA-256 `df70f2c2ee02b9dc3e3e41cb24e9e7931849e9d95370ba0eb65fa1cb8bd39e3e`.
  Share the package through the authorized project review channel;
  no API key, raw ledger, private source fixtures or relay credentials
  are included. The VM retained the original ledger and session evidence.
  Package contains a MANIFEST.sha256 for all included files.

### Recovery experiment results

| Synthetic student | Language / mode | Initial binding | Final outcome |
|---|---|---|---|
| A | C++ / RUN_CODE | box 1 | FAILED, RUN_OUTCOME_UNKNOWN, RELEASED |
| B | C++ / RUN_CODE | box 0 | FAILED, RUN_OUTCOME_UNKNOWN, RELEASED |
| C | Python / RUN_CODE | box 0 after B release | DONE, RECOVERY_C, RELEASED |

- 60D: both cgroups populated with durable A/B bindings; SIGKILL
  intentionally stopped only the IDE VM service. Both POSTs disconnected.
  C had not been dispatched. Cgroups became empty but sandbox directories
  and active markers remained.
- 60E: restart on the same ledger; both slots HELD, readiness HTTP 503.
  GET and fence returned UNKNOWN for both exact IDs. C GET was 404.
- 60F: offline ledger/lifecycle ownership and environment validated.
  Each dirty box had 12,288 bytes and 4 inodes. Box 0 was cleaned with
  the fixed Isolate cleanup command; empty phase metadata and marker
  evidence were preserved; B's RELEASED was durably published only
  after physical cleanup and quota verification. Box 1 remained held.
- 60G: restart yielded box 0 READY, box 1 HELD. Exact duplicate POSTs
  for A/B returned the existing outcomes without modifying their ledger
  records. C was dispatched once after B's RELEASED and completed on
  box 0; A remained held. Box 0 quota returned to zero.
- 60H: same controlled offline procedure for box 1; both quotas zero.
- 60I: final restart both READY; three ledger records retained; A/B
  remain FAILED, C's output retained. Duplicate POSTs returned existing
  outcomes without changing records. Both boxes clean, final kernel
  accounting/enforcement ON. Service stopped and temporary API key revoked.

Evidence files: crash-test.log, crash-journal.log, restart-unknown.log,
worker-sim-state.json, recover-box0.py/log, recover-box1.py/log,
box-{0,1}-recovery-evidence/, partial-recovery-test.log,
partial-recovery-journal.log, worker-sim-final.json, final-restart.log,
final-journal.log and final-quota-box-{0,1}.log.

**Boundary:** the recovery experiment used Native Judge and actual Isolate
boxes, but a synthetic script simulated Worker queue admission and display
state. It did not run the actual Cloudflare Worker, prove its timeout timing,
or exercise RUN_TEST during the restart experiment. The earlier six-run
integration covers normal RUN_CODE/RUN_TEST, not crash recovery. Cleanup
of residual sandbox resources was performed offline by controlled operator
scripts preserved in the evidence, not automatically by the launcher.
Only already physically clean slots can be released by the recovery CLI.
The final restart showed the C result within its retention interval;
after expiry the durable reservation still prevents replay.

## Stdout TTL — observed retention gap (Batch 61C)

The default result TTL is 900 seconds. The immutable reservation (digest,
run ID, mode, box binding and release status) is intentionally retained
to prevent replay. However, physical JSON result replacement is lazy:
lookup of that ID, a subsequent admission sweep, or the bound runner's
startup inventory invokes the expiry check. No independent idle timer
runs in this candidate.

The actual VM ledger for Student C was inspected after expiry, with
the IDE HTTP service stopped. Before reopening the ledger, the expired
stdout was still present in the JSON record. A fresh RunStore using
the same native pool composition performed the startup inventory
without starting HTTP or executing a sandbox. Afterwards stdout was
absent, expires_at was null, the original digest and box_id were
unchanged, and the record remained RELEASED.

Observed Batch 61C:
- TTL_EXPIRED=TRUE
- EXPIRED_STDOUT_ON_DISK_BEFORE_STARTUP=TRUE
- EXPIRED_STDOUT_ON_DISK_AFTER_STARTUP=FALSE
- DURABLE_RESERVATION_PRESERVED=PASS
- JUDGE_HTTP_STARTED=FALSE
- SANDBOX_EXECUTED=FALSE

A separate synthetic local test with a controlled clock reproduced the
same idle retention and restart pruning behavior, including unchanged
reservation and no re-execution. The VM verification was an offline
RunStore startup, not a live HTTP service restart after TTL.

**Open issue:** expired stdout is not guaranteed to disappear at TTL
while Judge is idle or stopped. File replacement is not secure physical
media erasure; the statement above concerns the current ledger JSON.
Agree a bounded periodic sweep for the running Judge and an explicit
retention policy while stopped, with fail-closed tests covering idle,
restart, concurrent completion, persistence failure, and no replay.
Do not treat the current candidate as satisfying a strict physical
stdout TTL. Review this retention gap before staging activation.
The original VM-tested tree e40b62ab did not contain a periodic sweep.

### TTL follow-up (review candidate)

Explicit IDE HTTP applications now run one retention task during their
ASGI lifespan, every 15 seconds. The task serializes with ledger
operations using the RunStore mutex; it prunes only expired terminal
RUN_CODE stdout using the existing atomic TTL replacement. It does not
delete reservations, change digest/mode/box binding, release held boxes,
or periodically prune RUN_TEST results. Existing lazy result TTL stays
unchanged. The expiry response remains FAILED/RUN_OUTCOME_UNKNOWN with
the original box_status, rather than a new execution.

On an I/O or validation failure, log only a fixed error marker, block
new admissions until a successful sweep, and retain the records for
operator investigation. Running claims are not mutated. Shutdown waits
for an ongoing sweep. The legacy non-ledger HTTP app has no timer.
The VM launcher explicitly enables ASGI lifespan.

Expected deletion latency is the 900-second TTL plus time until the
next 15-second sweep and scan/lock/fsync duration on healthy storage.
This is bounded periodic scheduling, not a guarantee of exact expiry
to the second. There is no live task while Judge is stopped; startup
inventory prunes expired bodies. The policy does not claim physical
secure erasure, nor deletion from separately authorized evidence.
Native idle-duration and restart evidence must be attached after the
follow-up is verified on VM; do not claim it based on this document.

## VPS cutover prerequisites (separate review)

The current `ide_vm_entrypoint.py` explicitly requires Judge-MVP, VirtualBox
and UID 996. It **must not be run on the KVM VPS or modified in place to bypass
these checks**. `VpsEnvironmentVerifier` currently disallows box 1. Before
any staging activation, TV1 must supply and review an explicit VPS IDE
profile and launcher, using the verified VPS identity and provisioning
rather than VM constants. Validate that profile independently on the target.
The following is a sequencing plan, not an executable installer. Resolve
the stdout retention decision with Backend and security reviewers before
enabling staging traffic.

1. Freeze and confirm QA114 closure with Backend/FE owners, explicitly
   recording the remaining RUN_TEST quota and original deadline
   (15 remaining and 2026-12-31 23:59 ICT in the latest confirmed evidence).
   Do not assume early closure from a time estimate. Stop new QA114 admissions
   through the owning system, drain all running jobs and verify box 0
   filesystem/cgroup/lifecycle/metadata/quota cleanup before stopping its
   service. Capture the prior QA114 InvocationID and service states.
2. Record the old deployment and rollback materials under root-controlled
   storage: `/opt/judge-native-vps/current` target, verified source hash,
   systemd unit/drop-ins, existing proxy/tunnel wiring, runtime and quota
   profiles and credential references (never values). Preserve old runtime,
   configuration, ledger, and credentials according to owner policy. Do not
   edit old source, overwrite its credentials or recreate its ledger.
3. Review source tree and install the approved staging candidate into
   its own root-owned directory. Provision distinct box 1 lifecycle lock,
   state, metadata, FIFO, cgroup identity and quota helper using the actual
   VPS runner UID/GID, subuid/subgid allocation and quota filesystem.
   Verify kernel enforcement and both UID/GID mappings; no permissive
   verifier, shared slot state or host fallback. Provision a private durable
   IDE ledger (0700, owned by the service account) on persistent local
   storage. Keep this same directory through all starts and rollback decisions.
4. Review systemd resource budgets on the 2-vCPU / 3.9-GiB VPS, including
   concurrent compilers and an operator reserve. Preserve sandbox network
   isolation and the private network namespace configuration. Use one
   IDE process with two slots; no automatic restart/retry policy that bypasses
   ledger or lifecycle recovery. Confirm health and readiness of each box
   with its actual verifier and independently check quota = zero before
   allowing new traffic. HELD or NOT_READY is not a deployment PASS.
5. Provision a **separate** private service origin/proxy and Cloudflare VPC
   service for the IDE Worker binding `IDE_JUDGE_PRIVATE`; do not reuse
   QA114's private proxy or public hostname. Verify reachability from the
   intended staging Worker and reject invalid credentials/unauthorized
   requests. Issue a distinct staging key for `IDE_JUDGE_API_KEY` without
   printing or committing it. Share actual VPC service ID only after
   provisioning/verification; key only via the authorized secure channel.
   Keep admissions closed until both owners confirm private connectivity
   and both boxes READY.
6. Run the approved three-student staging session with two rounds
   RUN_CODE and RUN_TEST using synthetic C++/Python: two C++ requests
   overlap, third waits until matching RELEASED, same-ID dedup, exact
   output/verdict, journal correlation, independent cleanup/quota.
   Repeat restart/lost-response behavior with actual Worker in a separately
   reviewed synthetic session before claiming full recovery integration.
   Preserve evidence; no production or general untrusted-code admission
   without the applicable sandbox gates.

Example read-only inventory commands on the authorized VPS (no secrets):

    hostname
    systemd-detect-virt
    nproc
    free -h
    readlink -f /opt/judge-native-vps/current
    systemctl show judge-native.service -p ActiveState -p MainPID -p InvocationID -p PrivateNetwork
    systemctl show judge-cloudflared.service -p ActiveState -p MainPID
    systemctl show judge-private-proxy.socket -p ActiveState
    systemctl show isolate.service -p ActiveState -p ControlGroup
    ss -lntp

## Controlled UNKNOWN recovery

- Worker keeps each occupied slot for BUSY, QUARANTINED, UNKNOWN or failed
  GET/fence. A student-facing RUN_OUTCOME_UNKNOWN at timeout does not release
  capacity; do not overwrite that displayed outcome on a late result.
- Stop new admissions and stop the exact affected IDE service. Exclusive
  ledger ownership and the matching box lifecycle lock are required.
- Match run_id, mode, durable box_id and non-conflicting ledger inventory.
  If the inventory is ambiguous or a marker is unexpected, stop and
  investigate; do not guess, force RELEASED, reset the ledger or retry
  the original source.
- Verify the actual environment and that no sandbox process remains.
  If an interrupted box is physically dirty, use the approved fixed
  Isolate cleanup procedure only for that bound box. Preserve relevant
  marker/metadata evidence; do not blindly delete paths. If the state
  differs from the tested empty metadata case, require separate review
  before removing it. Confirm directory/cgroup/metadata absent and both
  quota counters zero, accounting/enforcement ON.
- Invoke the credential-independent offline recovery adapter on the same
  private ledger. RELEASED is durable and must retain the interrupted
  error and original digest. Restart the same IDE deployment/ledger.
  Unresolved other bindings remain held. Worker polls the original IDs;
  it may dispatch the next queued request only after receiving the matching
  RELEASED. Do not manufacture a release or run an old ID via another runtime.

## Rollback (requires coordinated approval)

Rollback triggers include failed box readiness, quota or isolation
verification, incorrect request correlation, ledger corruption, repeated
technical failure, or failed private Worker connectivity.

1. Freeze new IDE admissions in Worker and record outstanding IDs/modes,
   student-visible outcomes and capacity. Stop new dispatches; let current
   runs finish or perform supervised recovery with the same ledger.
2. Stop the new IDE service when safe. Confirm both boxes physically clean
   and quotas zero; unresolved reservations must remain held and must not
   be re-issued to the old runtime. If cleanup cannot be confirmed, isolate
   the runtime and stop the rollback until the fault is investigated.
3. Preserve the IDE ledger/evidence and credentials according to the
   agreed retention/revocation plan. Disable only its separate origin,
   binding and service credential. Do not reset its ledger or point an
   active IDE Worker queue at the legacy Judge.
4. With QA owners' separate approval, restore the recorded old deployment
   target, unit/drop-ins and private proxy/tunnel configuration. Verify
   exact old source identity, permissions, box 0 verifier, kernel quota,
   private authenticated readiness and intended route access before enabling
   the old service. Do not restore a QA114 session or extend its quota or
   deadline without explicit approval from its owner.
5. Reconcile Worker state and share rollback evidence before reopening any
   admissions. The preserved IDE ledger remains the authoritative no-replay
   record for that deployment. No automatic fallback to legacy execution.

No VPC service ID, credential, staging launch command or staging readiness
claim is provided here because none has been provisioned or verified yet.

## VPS IDE profile follow-up (offline review candidate)

A separate `ide_vps_entrypoint.py` and `VpsIdeEnvironmentVerifier` now
compose the two IDE slots explicitly; the legacy single-box VPS profile
and VM launcher are not relaxed. This is source preparation only, not
approval to provision or activate. The new profile pins the observed
KVM VPS hostname, UID 999, GID 986, supplementary groups, legacy verified
Isolate/config hashes and quota UUID. Both slots require the fixed
subuid/subgid allocation. Startup and environment checks reject active,
failed, transitioning or uncertain state of the previous Judge,
QA114 supervisor or private proxy socket. The transient supervisor may
be absent after authorized closure. These checks supplement, not replace,
operator-controlled admission freeze, drain, lifecycle ownership and
prevention of legacy reactivation throughout cutover.

The separate service must use a persistent exclusive IDE ledger, one
process, loopback port 18084 in its private namespace, a separate key
and root-controlled approved digest manifest. The same exact synthetic
payload gate as the VM launcher stays mandatory, including run_id.
For browser-based tests, Backend must agree how the exact six payloads
and their run IDs are approved before dispatch. Do not disable the gate
to accept arbitrary student code. The approved manifest contains digests,
not credentials or source code. No general staging admission is implied.

Preflight 63A/63A-R1 (11:53 ICT): confirmed VPS identity, hashes, UID/GID,
subids, quota UUID, box 0 zero bytes/inodes, no sandbox/cgroup/metadata/
markers and unchanged QA114 InvocationID. Isolate and the existing quota
helper were root-only mode 0700; judge-runner quota-probe sudo was denied;
box 1 runtime/helper were absent. These observed locks remain unchanged.
Do not enable privileged access until FE/Backend confirm QA114 closure
and the operator has preserved rollback evidence and reviewed provisioning.

VPS runtime readiness, permissions, helper authorization, native execution,
private proxy/VPC and Worker connectivity remain unverified. The source
tests are synthetic. A separate reviewed provisioning plan is required;
no service or credential is created by this patch.

## VPS IDE readiness checklist

The following checks are for the separately approved VPS cutover.
They must not be used to activate IDE while QA114 is still authorized.

Before provisioning:

- Obtain explicit FE/Backend confirmation of QA114 closure.
- Freeze admission, drain outstanding work and record the QA114 budget.
- Confirm box 0 sandbox, cgroup, metadata and lifecycle state are clean.
- Confirm quota is zero bytes and zero inodes, with accounting and
  enforcement both ON.
- Preserve the legacy deployment, service/drop-ins, proxy configuration,
  permission policy and credential references under root-controlled storage.
- Stop the legacy Judge and QA114 supervisor through the approved procedure.
- Stop the legacy private proxy and prevent unintended reactivation.

After separately approved provisioning of both boxes:

1. With admissions closed and no active sandbox, use the explicit
   VpsIdeEnvironmentVerifier for each box under the judge-runner identity.
2. Call verify_pool_idle() separately for box 0 and box 1.
3. Verify both fixed quota helpers independently; require the expected
   sandbox UID, hard limits, accounting/enforcement ON, and zero usage.
4. Start the approved IDE launcher with one worker and the persistent
   IDE ledger. Inspect its own service journal for:

       IDE_BOX_0_STARTUP=READY
       IDE_BOX_1_STARTUP=READY

5. A HELD or NOT_READY box is not an initial deployment PASS.
   An interrupted run must be reconciled with the original ledger.
6. Confirm authenticated readiness from the separate private origin,
   verify that grading/static endpoints are unavailable, and confirm
   the service is not exposed on a public listener.
7. Confirm the Worker connects through IDE_JUDGE_PRIVATE with its
   separately provisioned IDE_JUDGE_API_KEY.
8. Admit only the specifically approved synthetic fixtures.

Example offline readiness check after approved provisioning, using the
actual reviewed candidate directory and Python executable:

    sudo -u judge-runner env \
        PYTHONDONTWRITEBYTECODE=1 \
        PYTHONPATH="$APP_ROOT/src" \
        "$PYTHON" -c '
    from sandbox.environment_verifier import VpsIdeEnvironmentVerifier
    results = {}
    for box_id in (0, 1):
        results[box_id] = (
            VpsIdeEnvironmentVerifier(box_id=box_id)
            .verify_pool_idle() is True
        )
        print(f"BOX_{box_id}_READINESS=" +
              ("PASS" if results[box_id] else "FAIL"))
    raise SystemExit(0 if all(results.values()) else 1)
    '

APP_ROOT and PYTHON must refer to the separately verified installed
candidate and approved virtual environment. Do not copy placeholder
paths into production or alter the verifier to force readiness.

## VPS IDE rollback checklist

Rollback requires separate coordinated authorization.

- Freeze IDE admissions in Worker.
- Preserve outstanding run IDs, modes, box bindings and student outcomes.
- Drain active work or perform controlled recovery on the same ledger.
- Stop the new IDE service only when safe.
- Verify both boxes physically clean, with quota counters at zero.
- Preserve the IDE ledger, including unresolved reservations.
- Disconnect only the new IDE private origin and credential.
- Restore verified legacy source, unit/drop-ins, permission policy and
  proxy wiring from the preserved rollback materials.
- Do not reset any ledger, reopen an expired QA114 session, restore
  consumed budget or extend the QA114 deadline without owner approval.
- Validate the legacy single-box environment and authenticated readiness
  before accepting authorized legacy traffic.

If cleanup, ownership, quota or ledger consistency is uncertain, keep
admissions closed and investigate. Never force RELEASED or replay a run.

## VPS profile local regression evidence — Batch 63B / 63B-R1

- VPS source candidate tree:
  b78f52bc0aaf98c626b831f17f317036d5f0ff50
- VPS IDE profile: 10/10 tests passed.
- Legacy VPS profile: 4/4 tests passed.
- BoxPool: 43/43 tests passed.
- IDE regression: 68/68 tests passed.
- Full Judge regression: 923 passed, 10 skipped, 48 subtests passed.
- Opt-in HTTP contract: 14/14 passed.
- One existing TestClient deprecation warning.

These are local synthetic/source tests. Native VPS provisioning,
readiness, execution, VPC connectivity and Cloudflare web E2E have
not been verified. The exact synthetic fixture/run_id gate still
requires Backend coordination for the upcoming browser session.

The current approval covers source changes and PR review only.
QA114 remains active; no merge, deploy, Isolate unlock, sudoers or
permission changes are authorized by this approval.
