# Codentity web

One React SPA serves Student and Lecturer workspaces. Auth, assignments and student submissions use the local backend. In API mode the gradebook, source viewer, assessment, similarity, Viva, per-submission jobs and review use the backend. Publishing writes a final decision even when assessment evidence is labeled Mock data. In mock mode only, publication changes the in-memory preview. Batch upload is a browser-only mapping preview.

## Run locally

Use Node 24 and the repository's locked dependencies. Run commands from the repository root. A clean checkout needs `npm ci` first.

```sh
npm run dev --workspace=apps/web
```

For API mode, set the following values in the untracked `apps/web/.env.local` and restart Vite.

```dotenv
VITE_AUTH_MODE=api
VITE_API_BASE_URL=/
```

Vite proxies Auth and Assignment requests, including nested submission routes, to `http://127.0.0.1:3000`. Follow the [backend PoC setup](../backend/README.md) for local MySQL, Redis and synthetic accounts. Submission intake also requires a valid deployment epoch and capacity configured on the backend. Never put backend secrets in Vite variables.

Use `VITE_AUTH_MODE=mock` for the explicit synthetic sign-in preview. API-dependent pages require API mode. An API failure never switches the application to mock mode. The access token stays in memory. A rejected renewal or a second 401 after a renewed read returns the user to login.

On reload, both roles stay on the current URL. Before routing, the app checks a tab-scoped sessionStorage marker (API mode: account ID, role and mode only) and renews through the same-origin HttpOnly cookie. A missing marker never triggers automatic sign-in. Logout clears the marker before contacting the server. Closing the tab normally discards the marker, not the server cookie; browser tab duplication or session recovery may copy or restore tab storage. Use Log out to revoke the server session. Mock mode restores only a synthetic profile.

## Workflows

- Lecturer Overview shows assignment totals across the workspace and the next three open deadlines. Submission counts and the five priority actions are scoped to one non-draft assignment (grading first). High risk includes published work and can overlap other counts. Switch assignments to review another queue.

- Student receipts and result previews explain the current processing status. These are snapshots, not a required sequence. The deadline is context only; an accepted upload is not a grade. Lecturer review distinguishes returned Judge, Static and Similarity data from the latest job generations. A missing batch job is not proof of a failed or clean scan.

- Lecturer assignment details link directly to Gradebook, Similarity & Viva and Job monitoring. Non-drafts show the deadline and per-assignment counts from the gradebook. Progress counts reflect available results, not inferred worker states. After the deadline, refresh checks the assignment status as well. A reached deadline alone does not mean processing has finished.

- Gradebook and Similarity & Viva list non-draft assignments before loading submissions. Search by title with or without Vietnamese accents, open an assignment, then use “All assignments” to return to the filtered list. Only the selected assignment loads submission data in API mode.
- Lecturer → Similarity & Viva: choose an assignment to see risk counts across all submissions. Search and filter the table without changing those totals. No result is not a clean scan. Open Similarity for matched code or Viva for questions, source lines and expandable lecturer-only answers. The list does not request each submission's private details.

- Lecturer can create or resume a draft, save public and hidden tests, save a rubric totaling 10 points with the exact key `correctness` and open the assignment with a future deadline. Save the one-time join code privately when it appears.
- Student can join, browse all assignment pages, view public examples, and select or drop one .cpp or .py file up to 256 KiB matching the assignment language. The read-only preview decodes UTF-8 locally, displays line numbers and treats all source as plain text. Replacing the file clears the review confirmation. Only the final Submit file action sends the original file as multipart form data.
- Lecturer Batch Upload accepts up to 30 distinct .cpp or .py filenames. Select files, review unique synthetic student codes, then confirm the mock batch to view pairings. It reads no file contents, does not check a roster and makes no upload request.
- My Result shows the submission status and published feedback with rubric labels. A manually adjusted score can have no criterion breakdown. The backend must omit unpublished results, hidden tests, Viva answers and internal diagnostics from Student responses.
- Lecturers can open a gradebook from assignment details or select an assignment in Gradebook. Search and filters cover all pages. In Job monitoring, select a non-draft assignment and filter submissions by student and status. Counts are for submissions, not jobs. View jobs opens the processing timeline with independent Judge and Static checks. Technical details filters reported job states across generations; only the newest generation per stage drives the timeline. Batch jobs may be absent. Last checked is the browser's last successful read, not a worker timestamp. Retry and individual test outputs are unavailable. Mock mode retains the standalone job scenarios.
- In Gradebook, open Review and use the “Review and publish” shortcut. The panel stays visible while jobs run or data is unavailable. All risk levels require manual approval in the current API workflow. Only a pending review with a valid AI score and required evidence allows a decision. Review the similarity evidence and confirm Viva before publishing. KEEP preserves the AI score. ADJUST requires a score and a reason. The final confirmation publishes immediately. After an uncertain response, check the latest decision before retrying. Published scores are read-only.
- Students can request their own submitted source from My Result or the submission receipt. The client hides result fields until PUBLISHED.
- Run Vite on a trusted loopback origin such as http://127.0.0.1:5173. Use the same-origin proxy for cookie-based renewal. Both refresh and logout send the required browser request header.

## Step 15 review safeguards

- Review and upload require successful UTF-8 decoding of the selected file. Selecting a replacement resets confirmation.
- A missing scan is not a clean scan. The gradebook uses risk and known scan failure codes. Detail can show job progress when supplied; batch jobs are not normally included per submission. Only a low-risk result with zero similarity and an empty match list is labeled “No matches”.
- Publishing requires source and valid scan evidence. High risk additionally requires matched lines and 2–3 Viva questions with answers and evidence fully inside a match. Lines start at 1; a trailing newline adds no extra line. External report links remain inactive pending approval of the origin and access policy.
- These are UI checks, not a replacement for backend validation. No API or grading policy change.

## Step 16: automatic status updates

- In API mode, the submission receipt and My Result refresh active submissions every 5 seconds and waiting submissions every 30 seconds. Published results stop polling. Processing errors require manual refresh. A missing or mismatched response does not remove an accepted receipt.
- Gradebook and Job monitoring refresh the selected assignment only. Open assignments can still receive new submissions, so the table checks every 30 seconds when otherwise idle. Review refreshes detail without reloading the source, resetting filters, or replacing the draft for the same evaluation.
- These are GET requests only. Polling pauses on hidden tabs or offline, cancels stale requests and resumes on return. A refresh times out after 15 seconds. The client respects Retry-After and pauses after three failed cycles (immediately on 401/403/404); use Refresh to retry. No automatic submission, publication, worker dispatch or job recovery.

- A review refresh failure or offline state disables publication without clearing edits. Review timing uses the newest job generation per stage, not obsolete failures.

## Step 17: session renewal and result loading

- In API mode the client uses the same-origin refresh cookie on demand near expiry or after a token expiry response. Concurrent requests share one renewal. Only GET and HEAD may be retried once; rejected writes require explicit resubmission. The app does not write tokens to localStorage or sessionStorage. A temporary refresh outage preserves local edits; an invalid session or changed identity requires sign-in.
- Dashboard counts include all assignment pages, including drafts. If page totals change during loading, refresh instead of relying on partial counts.
- My Result loads up to eight assignments per page. The assignment count covers the workspace; processing and published counts refer to the visible page. Only the selected published submission with a criterion breakdown needs a rubric request. Changing pages cancels previous reads.

## Step 18: navigation and assignment setup

- Students land on Overview. It lists up to five future deadlines for open assignments, not a list of missing submissions. Assignment details link directly to the signed-in student's result.
- Existing URLs remain available. Assignment-scoped join, submit, result, create, gradebook, job, review and mock upload routes are supported. Wrong-role routes lead to 403, unknown workspace paths to 404. Neither replaces server authorization.
- Leaving the wizard with unsaved steps prompts for confirmation. Saving one step does not clear pending edits on another. The UI limits test cases to 30, including resumed drafts. Copy the one-time join code or select it manually before leaving.
- Mobile navigation uses a modal menu with keyboard dismissal. The light/dark preference is stored locally; the app does not persist join codes or drafts in browser storage.

## Verification

```sh
npm run typecheck --workspace=apps/web
npm run build --workspace=apps/web
node --test --test-concurrency=1 apps/web/tests/*.test.mjs
```

Serial execution avoids Vite server conflicts. The tests cover route guards, Student projection, multipart submission, status mapping, assignment workflows and mock review. The local Auth router test uses synthetic in-memory users. It does not exercise the database.

## Step 6 browser evidence

On 2026-12-15, headless Chrome used the built SPA and a dedicated loopback API connected to PoC MySQL and Redis. Both synthetic roles signed in and logged out successfully. Lecturer created a Python draft (201), saved tests and rubric (200 each) and opened the assignment (200). Student joined (200). The initial submission lookup returned 404 as expected. Uploading a comment-only `echo.py` returned 201 and reading the receipt returned 200. The check ended at intake. It did not run a worker, evaluate code or verify live grading.

Local screenshots are kept under `apps/web/evidence/step6/` outside the commit. Login, wizard, Student list, detail, upload and receipt used the PoC API. Files ending in `-mock.png` show synthetic Gradebook, Review, Jobs and a published My Result example. The last example used a separate synthetic HTTP server. No production publishing was exercised.

Keep screenshots and role materials private. G0 remains open.
## Steps 7–13 browser checks

On 2026-12-16, Chrome exercised the built SPA against the merged Express routers, Redis PoC and an isolated MySQL 8.4 database with the existing test schema.

- With synthetic assessment evidence from the backend test fixture, the student could read their own source and could not see a pending score. The lecturer reviewed the high-risk evidence and confirmed Viva. KEEP published 8.50 with a breakdown. A separate ADJUST run published 7.25 with an adjustment notice. Each run recorded one review event.
- A separate browser flow created a Python assignment, saved tests and the required rubric, opened it, joined and submitted a comment-only file. The student read the stored source. The lecturer saw the new submission and judge job with no evaluation yet.
- No worker, judge execution or external provider was used. These checks cover intake and publication separately. They do not validate automated grading of the new file.

## Session checks for PR #91

Use the same-origin proxy in API mode. Sign in with a synthetic Student or Lecturer and reload a protected page. The tab stores only the API user ID, role and mode. Refresh returns the profile, which must match both ID and role before the page opens. A fresh tab without a marker requires sign-in.

Duplicate the signed-in tab and reload both. Web Locks serialize login, renewal and logout across tabs. Without Web Locks only the current tab is coordinated. Check that an expired read retries once and a submitted write is never repeated automatically. An invalid token ends the session.

During a temporary service outage, retry restoration on the same URL. If logout fails, the screen stays open with an alert. Retry Log out after service recovery and reload to confirm sign-out.

### Student overview and submission checks

- Dashboard checks up to 12 joined assignments at a time (three concurrent status reads). The overview prioritizes upcoming deadlines. Check more assignments to expand coverage; missing status is not evidence of a missing submission.
- My results shows eight assignments per page. Only published results display feedback, test totals and rubric bars. An adjusted result without criterion scores does not generate a breakdown.
- Review a single UTF-8 source file and confirm before upload. The browser checks the submission window again at confirmation; the server decides acceptance. An uncertain upload must be reconciled, never automatically replayed.

### Steps 27–29: assignment details, list navigation and reliability

- Student assignment details check the signed-in student's receipt before offering Submit. Closed assignments without a receipt cannot be submitted. Failed status reads expose Retry, not a new upload. The latest known receipt remains visible while polling.
- Lecturer assignments (20 per page), My assignments (12) and My results (8) search across assignment metadata, ignoring case and Vietnamese accents. Filters, sort and page live in the URL. Returning from assignment details restores the list query.
- Normally only the visible student page needs submission reads. Applying a submission status filter checks all matching assignments in batches of 12 with at most three simultaneous lookups. A rate limit stops further batches. Refresh rechecks the list; statuses cached while browsing are not a live workspace total.
- API requests have a 30-second timeout in addition to shorter caller deadlines. Expired sessions can replay reads, never writes. Check the latest receipt or publication decision after an ambiguous write.

### Step 30: workspace display

- Dates use local time (DD/MM/YYYY HH:mm). Job monitoring keeps seconds for the last successful check. Grade displays retain hundredths; formatting never changes submission or publication payloads.
- Tables switch to labeled rows when the table container is 660 px wide or narrower. The same controls and semantic column headings remain available. Loading placeholders respect reduced motion.

### Step 31: switching accounts

After switching accounts, sign-in restores a protected deep link only if it belongs to the new role. Direct wrong-role access still returns the 403 screen.
