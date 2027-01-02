# Cloudflare staging v1.4

Scope confirmed on 22 December 2026 by the team lead for synthetic staging.
Review 05 schema and DTO approval was reported outside GitHub. Request an
independent implementation review before merging. This exercise does not
accept G0/G1. Native Judge runs only through the private staging binding and the approved VPS gate.

## Rehearsal

1. Sign in to the staging origin as a provisioned lecturer. Create a synthetic
   class and add the registered synthetic student codes, or issue a join code.
   Join before delivery. A delivery freezes the recipient list.
2. Create the sum draft, generate Mock tests and approve the selected set.
   Use one of the two supplied statements to generate tests. Only the sum
   problem can be delivered to the existing simulator. Students receive just
   the selected public tests.
3. Set a future deadline. Choose AUTO or MANUAL and deliver to the class.
   A separate delivery can reuse the revision for a different class.
4. In private browser contexts use different Students. Select one language,
   choose a sample, run public tests during an approved session and submit once. The API
   refuses unknown sources with 422 before storing a submission. It compares
   sample text after trimming and normalizing CRLF. Only the VPS executes code.
5. Confirm Grade Now on the correct class and delivery to freeze early.
   AUTO can also freeze when due. MANUAL still needs Grade Now after closure.
   Refresh the gradebook after a scheduled pass. Expand Job Monitoring and
   inspect the submission before approving or adjusting it.
6. With A/B/C in the same language the scripted risks are low/medium/high.
   Matching samples require a face-to-face Viva. One submission in its
   language gets NO_PEER and manual review. Percentages and scores are
   illustrative constants. Risk levels come from scenarios, not a model.
   The simulated score for a supported submission is 10 before adjustments.
7. Only eligible low risk results auto-publish after the deadline. Review
   medium risk manually. High requires teacher confirmation after a live Viva.
   Verify the student's result after F5 and after revocation. Internal notes,
   Viva questions and other submissions must stay private.

For a single approved delivery, set JUDGE_GRADE_DELIVERY to its UUID and
JUDGE_DEPLOYMENT_EPOCH to a deployment UUID before freezing. Verify JUDGE_PRIVATE
and JUDGE_API_KEY first. Grade Now reserves one NATIVE job per submission in
the freeze transaction. The scheduled handler claims at most one per minute
while that delivery is configured. Coordinate the gate before enabling this
handler. A failed or ambiguous request blocks the job for review without a
retry. Only a verified summary is stored. Native judging does not generate
an evaluation or publish a score. Other deliveries use the staging simulator.

The minute trigger closes due deliveries, picks up to three due automatic
batches, processes one pending snapshot atomically and publishes up to 50
eligible results per pass. This is a small staging simulator for the existing
three student slots. It does not implement external job leasing, real provider
retries, an IDE, arbitrary exercises or full production-scale processing.
The local Web58 configuration continues to use its original routes.

The production branch of Workers Builds targets the synthetic demo. Local MySQL
and BullMQ are independent. Never use personal data or human passwords.

## Build from the repo root

Use Node 24 and locked dependencies. The Linux production build runs:

    node --test apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs && VITE_AUTH_MODE=api VITE_API_BASE_URL=/ VITE_STAGE_AUTH=0 VITE_TV5_V2=1 npm run build --workspace=apps/web

Validate the bundle before deploying:

    npx wrangler@4.176.0 deploy --config apps/backend/staging/wrangler.jsonc --dry-run

Check for static assets and DB targeting codentity-staging. Workers Builds uses
this command without --dry-run on main. Never deploy dist alone to this Worker.
The preview config in apps/web serves only the SPA without API or D1. Do not
enter credentials on previews.

## Database and checks

Staging is already initialized. No automatic migrations or seeding. schema.sql
is for an approved empty staging DB. Use only independent random 32-byte keys
encoded as lowercase hex. Store only the SHA-256 digest of each random key.
Only pre-provisioned Lecturers can sign in as Lecturer. A Student slot demo_sN
requires Demo N and DEMO0N (N from 1 to 9). Never commit keys or seed files.

Check login, reload /student/assignments and /lecturer/gradebook, cross-role
denial, logout and re-login in another browser context. Check the same account
persists and old tokens return 401. One session per account. Business routes
use /api/v2 with the existing /api/v1/auth session. Legacy v1 assignment
routes do not serve staging data.
If needed, restore the last verified phase 1 Worker version and recheck bindings.
Recheck the scheduled trigger separately. Do not reset D1 during rollback.

## #105 · Test drafts

Lecturers may save synthetic plain text (up to 20,000 characters). This
offline Mock looks up a fixed catalog by exact statement, not by title.
It supports sum and maximum of two integers. Maximum is for drafting and
review only. Other statements remain drafts and generation returns 422.
No provider or user code runs. No schema or shared DTO change is needed.

The server recomputes each expected result and checks the fixed visibility
before insertion and again at approval. The first generation includes
ordinary, zero, signed and boundary examples. Deleted examples from new
generations are skipped using TEST_GEN evidence. Historical generations
without this evidence cannot reconstruct previously deleted examples.
A revision may have up to ten drafts at a time. An approved set is immutable.
The student run uses the count of approved public tests. Hidden tests stay
in D1 under the frozen revision for a future authorized Judge integration.

For independent review, verify that deleting a hidden case and generating
again leaves public tests unchanged. Try competing revisions, an invalid
answer, and a request against a locked revision. Check student JSON before
recording AC04. See tests/integration/staging-v14.test.mjs.

## #105 · Optional Gemini proposal path (offline review only)

The lecturer button confirms a synthetic statement and binds its trimmed text
to the saved revision with X-Gemini-Synthetic (SHA-256). Only the exercise
statement and generic test requirements enter the prompt. Never include
personal information, solutions, secrets, or hidden cases in the statement.
The Mock action remains separate. A provider failure never selects Mock.

The Worker has no live configuration in Git. Activation requires explicit
authorization for staging and a Worker secret named GEMINI_TEST_GEN containing
project (numeric project number as a string), keyId (API Keys resource UUID)
and token (short-lived OAuth token for the limited verifier). Do not store
these values in Vite variables, source, tickets or logs. The token is needed
to check billing and read the key for that project on each request. Expiry
blocks generation. There is no automatic renewal or IAM provisioning.

D1 reserves TEST_GEN before inference. Each submission of the same request
key can cause at most one upstream generation. Treat uncertain outcomes
as failed and inspect the draft before requesting another generation.
Proposals from Gemini are unverified. No assistant or lecturer click
can promote these to official tests through this path. This needs a
separate approved answer verification flow for arbitrary exercises.
Only select verified cases for approval, including at least one public case.

### Lecturer-entered tests on staging

The test draft handler also accepts one manual case per request. It stores
the case in the existing tests table with MANUAL origin and uses the same
revision ownership, locking and idempotency checks. Manual entry never calls
Gemini. Sum and maximum cases require two integers between -1000 and 1000
and an independently checked answer. Custom cases remain unverified.
Use synthetic content only. Only selected public cases appear in the
student assignment. The sum-only delivery restriction still applies.
Deploy the Worker before enabling manual entry in the SPA. No migration is needed.
Independent review is needed for the staging exception, provider boundary,
visibility filtering and token lifecycle.

## Verification and release

Use the [upgrade and recovery checklist](../../../docs/v1.4/review05/STAGING-102.md).
Migration 0001-v14.sql contains the two additive schema sections from Review
05, in order, without the file header comments. Run it only once on a verified
three-table staging snapshot. Never rerun schema.sql on an initialized DB.
Keep backups and all credentials outside Git. Redirect export output to a
private location as it can contain a temporary signed download link.

After building in API mode, use Node 24, Miniflare 5.20261216.0,
Playwright 1.67.0-alpha-2026-12-17 and Edge. Make the two test packages
resolvable from Node via NODE_PATH in an isolated tooling directory.

    node --test apps/backend/staging/auth.test.mjs apps/backend/staging/gemini105.test.mjs apps/web/tests/auth-api.test.mjs tests/integration/staging-v14.test.mjs tests/integration/staging-browser.test.mjs

The browser test serves the built SPA with a local Miniflare database.
It uses random synthetic keys and blocks external requests. The initial
result/me request before submission is expected to return 404.

On 22 December the staging Worker changed from ee3369e6-d8ab-4e39-9241-ddca5b020291
to 3aff3ec5-b0c6-4b04-b2de-65681e9edaf9. D1 had 24 application tables, 39
triggers, 4 views, 11 explicit indexes, clean FK and quick checks, unchanged
auth counts. Anonymous checks returned HTML 200 on login and deep links,
JSON 401 on protected APIs and byte matches for all five JS/CSS assets.
Authenticated online acceptance remains a separate check. A build from
main without these changes can replace the staging Worker.

## #111 · AC10 direct Viva (synthetic local)

The high-risk fixture creates two lecturer-only Mock questions anchored to the
calculation line in the stored pair evidence. A direct meeting has no answer
deadline. A high-risk publication requires the lecturer confirmation and a Viva
record with evidence. Existing records with empty ranges remain pending.

Verified locally with the API-mode SPA build and 15 passing tests (exit 0).
The D1 integration test advances the publication eligibility query by 365 days,
expires both lecturer and student sessions, signs in again, checks access and
publishes an adjusted score. The browser test covers the high-risk KEEP flow
and the separate NO_PEER manual flow. The staging synthetic samples are the
only supported inputs for these Mock results.

    npm run build --workspace=apps/web
    node --test tests/integration/staging-v14.test.mjs tests/integration/staging-browser.test.mjs apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs apps/backend/staging/gemini105.test.mjs

Independent reviewer pending. Suggested reviewer: TV5 (Điểu Đình).

### Regrade a revoked synthetic result

After applying `0003-regrade-revoked.sql` to the target D1, a Lecturer can choose
**Regrade**, or **Chấm lại** in the staging UI, on a revoked result with eligible
mock evidence. The API is `POST /api/v2/deliveries/:id/submissions/:id/regrade`
with the gradebook revision and an idempotency key. The Worker reuses the
frozen submission and batch similarity evidence, records a new job generation,
and replaces the evaluation in one D1 transaction. The decision history stays
intact and a Lecturer must publish the result manually. This action is scoped
to the synthetic simulator. Until the migration is applied, the action is hidden
and its API rejects requests.
## Hàng đợi chạy IDE

Candidate dùng migration `0004-ide-run-queue.sql` trên D1 local khi kiểm thử.
Luồng này chỉ bật cho lớp được chỉ định bằng `IDE_RUN_CLASS_ID`, có
`IDE_JUDGE_PRIVATE` và `IDE_JUDGE_API_KEY` riêng. Delivery của QA114 tiếp tục
dùng luồng hiện có. Các tài khoản phải nằm trong danh sách nhận bài và bài còn mở.

Hai nút dùng chung hàng đợi FIFO, tối đa 20 lượt chờ và 2 lượt đang chạy.
Staging đặt `IDE_RUN_CONCURRENCY=2`. Worker dùng một box nếu giá trị thiếu hoặc khác 2.
Mỗi sinh viên có tối đa 1 lượt chờ hoặc chạy và 6 lượt mới trong 60 giây.
Worker tra trạng thái từ Judge theo `run_id` khi kết quả chưa về.
Worker không gửi lại POST thực thi khi kết quả chưa rõ.

Candidate trả `box_status` riêng với `status` của kết quả. Bốn giá trị là
`RELEASED`, `BUSY`, `QUARANTINED` và `UNKNOWN`. Worker chỉ trả chỗ khi
Judge trả HTTP 200 với `box_status: "RELEASED"`, đúng `run_id` và `mode`.
Judge chỉ xác nhận khi cleanup và quota đã đạt và lượt đó không thể bắt
đầu hoặc tiếp tục chạy. Nếu chưa nhận POST, Judge phải bảo đảm POST đến
muộn cho ID đó cũng bị từ chối trước khi xác nhận release.

Judge có thể bỏ trường kết quả khi chỉ có xác nhận box, ví dụ
`{ "run_id": "...", "mode": "RUN_CODE", "box_status": "RELEASED" }`.
Kết quả terminal thiếu xác nhận release, GET lỗi và phản hồi sai ID đều giữ chỗ.
Từ giây 20 sau khi cấp chỗ, nếu GET vẫn chưa xác định được lượt, Worker gọi
`POST /internal/v1/runs/{run_id}/fence` với JSON `{ "mode": "RUN_CODE" }`
hoặc `RUN_TEST`, dùng credential riêng của candidate. Judge trả trạng thái
hiện có nếu đã nhận lượt, hoặc khóa ID chưa từng nhận trước khi xác nhận
`RELEASED`. Fence phải lặp lại an toàn với cùng ID/mode, và từ chối POST
thực thi đến muộn sau khi đã khóa ID.

Worker giữ chỗ nếu fence chưa xác nhận được release. Sau khi mất phản hồi
fence, Worker tra GET trước và có thể gọi lại fence cùng ID. Worker không
fence lượt biết đang chạy hoặc đang cách ly. Mốc báo
`RUN_OUTCOME_UNKNOWN` vẫn là 60 giây nếu chưa xác minh được kết quả.
Nếu nhận xác nhận release sớm, Worker trả chỗ ngay và chỉ báo lỗi thiếu
kết quả từ giây 60. Hết hạn đọc kết quả không xóa chỗ đang giữ.
Xác nhận đến muộn trả chỗ và giữ nguyên kết quả đã ghi cho Student.

Ca local trong `native-run.test.mjs` chạy với SQLite và Judge giả lập.

## Kadane Viva QA

The private regional Worker can generate Viva for the approved Kadane excerpt.
Configure its staging-scoped Google verifier binding and set
`GEMINI_VIVA_API_KEY` as a Cloudflare Secret. Set the main staging Worker's
`GEMINI_VIVA_KADANE_QA` runtime variable to `1` only for an approved QA run.
Cron claims a single job for the frozen QA submission. The owning Lecturer
reads the stored evidence after reload, regardless of whether the run flag is
still set. The sample does not affect grades.


## Staging Gemini Viva for approved high-risk synthetic work

Add a sample in `GEMINI_VIVA_APPROVED_SAMPLES` on the staging app Worker
with delivery ID, language, exact UTF-8 source SHA-256 and a one-based line
range (`from_line`, `to_line`). Add the matching scope to
`GEMINI_VIVA_APPROVED_EXCERPTS` on the private regional Worker with language,
the same line numbers and the SHA-256 of just that LF-joined excerpt.
Provision the synthetic exercise and selected tests before adding the sample.

The staging simulator identifies the high-risk case with identical approved
submissions in the frozen batch. Judge, Static, Assessment and Similarity in
this flow are explicitly MOCK. Only the private regional Worker invokes Gemini.
A VIVA job gets one attempt. The evaluation stays unready until validated
questions and evidence lines are persisted. A blocked job requires investigation;
the Worker never publishes score or issues another inference automatically.
