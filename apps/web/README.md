# Codentity web

## API v2 lecturer classrooms

On `/lecturer/classes`, search the loaded class list or the selected class roster. The two pagers show up to ten classes and twenty students respectively. On phones, select a class to open its roster and use **All classes** to return. **Invite** asks for confirmation before generating a code. Generating one immediately replaces the previous code and the new code expires after 24 hours.

### L3 backlog · Delete class

**Delete class** is disabled at the end of the menu beside **Invite**. Neither the v2 client nor the staging classroom handler supports deletion. Removing a student only changes membership.

Before enabling deletion, agree with the backend owners on ownership checks, restrictions for existing members and deliveries, retention of submissions and grades, and how stale or repeated requests are handled. A proposed first scope is to allow deletion of unused classes and preserve classes with assessment history. This policy is pending review.

Once supported, confirm the class name and identifier, guard against duplicate submissions, and refresh the directory and dashboard after confirmed success. Handle permission errors, conflicts and uncertain results without hiding the class locally. Test mobile focus recovery, duplicate names and deletion of the last class on a page.

## API v2 lecturer overview

On `/lecturer`, use the class picker for one class or the class pager for groups of five. Search checks all loaded class names locally. Selecting a name scopes the dashboard. The arrow opens the class roster. The open filter applies to the current group. The assignment library is independent of class scope and shows the highest version of each assessment.

The three submission counts cover the indicated group of up to five deliveries. The queue shows five action groups per page. Check the next delivery group even when this group is empty. Manual closed deliveries past their deadline and grading deliveries come first. Completed deliveries come last because revocation can reopen a review. Gradebook and Similarity & Viva links carry the class and delivery IDs. The dashboard never starts grading or publishes results.

Due today uses the profile time zone and shows three open deadlines per page. Progress uses the delivery's eligible recipients. Refresh to reconcile changes from other sessions and schedule transitions. Missing totals show a dash.

One normal initial load reads classes and revisions once, up to five schedules, five gradebooks and three previews. The v2 API returns full lists for these resources. Cross-class totals and bounded response sizes need backend support. Do not sum partial results as workspace totals.

Run `node --test tests/class-directory-v2.test.mjs` for the synthetic dashboard and directory checks.

## API v2 workspace and lecturer assignment library

Open the existing profile dialog from the header avatar. On desktop the sidebar toggle switches between icons and full labels. Between 761 and 1023 px it opens the full menu over the workspace. On smaller screens use the header menu. Escape dismisses a compact navigation hint or closes the open dialog.

On `/lecturer/assignments`, use `/` to focus search and Escape to clear the search. Search accepts a title, the displayed revision suffix or the full revision ID. The approval filter refers to tests. Results keep the API order and show up to ten revisions per page. Filtering and paging use the loaded list. Refresh requests the list again. Follow a title for setup or **View details** for review. Returning to the list within this view preserves the filters, page and link focus.

Run `node --test tests/draft-recovery-v2.test.mjs` from this directory for navigation, focus, request count and profile checks using synthetic data.

## 37.3.61-65 - API v2 local integration

From apps/web on Node 24 with the approved Review 05 schema available, run in PowerShell:

```powershell
$env:REVIEW05_DIR = (Resolve-Path ../../docs/v1.4/review05).Path
node --test tests/integration/readback.test.mjs ../backend/staging/readback.test.mjs
```

The integration test routes the frontend client's requests to the staging Worker in process. It uses temporary in-memory SQLite through the local D1 adapter, synthetic users and the sum sample. It checks the saved revision before and after approval, one submission, receipt recovery and role isolation. No responses are supplied by the test. Run the browser checks in [CLOUDFLARE-V2.md](./CLOUDFLARE-V2.md) separately for deployed D1.

## 37.3.58-60 - Cloudflare v2 deployment checks

Use the [Cloudflare v2 checklist](./CLOUDFLARE-V2.md) for the synthetic Worker build and D1 acceptance tests. The dedicated `build:cloudflare` script validates the resolved Vite variables. The regular build keeps its existing behavior for other workspaces.

## 37.3.56-57 - API v2 revision and receipt readback

Deploy both GET routes before switching staging to this build. A missing route cannot establish that a student has no submission.

1. In a new browser session, sign in as the same lecturer and open **Assignments > View details**. Compare the saved TEXT statement, ordered rubric, both templates and inclusive editable lines with the original. The setup wizard also reads the saved revision from GET /api/v2/revisions/{revision_id}.
2. Submit a synthetic sample once. Reload or open **My assignments > View receipt** and compare the ID, accepted time and language. Verify GET /api/v2/deliveries/{delivery_id}/submissions/me and exactly one submission POST across the flow.
3. In another session, a second student assigned the same task should receive NO_SUBMISSION before submitting. NOT_FOUND, NOT_OPEN and connection failures must keep submission disabled.


## 37.3.44 · Assignment setup (TV5 API v2)

Use the API v2 workspace, not Mock or Stage. **Assignment details → Rubric → Test cases → Review**:

1. Enter the title, statement, languages and starter permissions. Choose **Next: Rubric** or the Rubric step directly, including when using CKEditor.
2. Enter up to 12 criteria totaling 10. **Save draft & continue to Test cases** creates the server revision. If the response is lost, check All assignments first. A manual retry without edits reuses the request key, including after reload when tab storage works.
3. For a full rehearsal, use **Use sum sample** and keep the statement unchanged. Enter input and expected output under **Enter a test case manually** and click **Add test case**. Hidden is the default. A revision holds up to ten cases across all sources. Select Public for examples students may see. The Worker verifies the sum and maximum samples and the UI selects verified additions. Alternatively choose **Generate Mock tests**, then **Select all verified tests** or select 1–10 verified cases including a public one. Refreshing the test set clears the selection. The maximum sample supports tests only. Custom statements and their manual tests can be saved as unverified drafts. Gemini proposals remain unverified and cannot unlock Review.
4. Review the selected tests, then approve and assign to a class. Going back after saving shows a read-only copy, not an editable revision. Saved details and rubric are read from the server.

**Edit / Verify** is available for versioned Gemini cases on the latest draft. Hidden and Visible map to HIDDEN and PUBLIC. Save changes before verifying the displayed answer. Editing clears the selection and previous verification. Lecturer identity and time come from the server. Concurrent changes require reviewing refreshed values. Older responses without version metadata keep the existing selection flow for verified cases.

The tab retains the step and selection IDs by lecturer and revision, not hidden test content. F5 reloads tests from the API, never repeats writes, and stale selections cannot be approved. Logout clears local copies. Run `node --test tests/authoring-v2.test.mjs tests/demo-polish.test.mjs tests/problem-statement.test.mjs` for focused checks.

## 37.3.41 · CKEditor preview in Create assignment (API v2, #104)

Under **Problem statement**, select **Edit with CKEditor**. Back and reload preserve the formatted draft and the current step when tab storage is available. The original plain text stays separate until you explicitly convert or restore it.

The Worker accepts TEXT only. On Rubric, expand **Student preview (plain text)** to check the text that will be saved. Saving sends the latest editor content as TEXT and clears the formatted draft after success. **Restore original text** and **Convert to plain text** remain optional and require confirmation.

Checks: run `node --test tests/problem-statement.test.mjs tests/demo-polish.test.mjs`. On a synthetic local Worker, enter literal comparisons, insert the problem template, refresh, and check the preview. Verify no revision POST on Enter, cancellation or conversion, and one TEXT POST after explicit save. Server-side HTML sanitization and reopening the same formatted revision as Student remain pending TV2 support.

## 37.3.33–37 · Demo readiness (API v2)

- **Create assignment:** one local draft per lecturer in the current tab. Title, statement, rubric, language selection, templates and editable ranges survive F5 and navigation. This does not create a server revision. **Save draft** submits explicitly; confirmation, discard, logout or session expiry clears the local copy. When tab storage fails, copy the work before leaving. After a lost response, check the assignment library before submitting again.
- **My results:** compare the final eight characters of the delivery ID with My assignments and the result detail, especially when titles and due dates repeat. The full ID remains in the URL. No class name is inferred.
- **Gradebook / Similarity & Viva:** filter by title or delivery ID, then explicitly select an assignment. Typing does not switch the active review. The student-code filter is separate.
- **Registration:** use only the preassigned synthetic student details. Registration is not open to arbitrary accounts on the staging Worker.
- Run `node --test tests/demo-polish.test.mjs` for the focused checks. On a local synthetic backend, verify F5 with a disabled template, cancel leaving, simulate a failed save, then save successfully. Check a no-match filter without changing the active delivery, and compare two results with the same title.

## 37.3.21 - Student code drafts (API v2)

Edits, samples and file imports save in sessionStorage for the current tab, student, delivery, revision and language. After access and submission checks, reopening an unsubmitted assignment restores the selected language and drafts automatically. A draft is not a submission. Test output and custom input are not stored. Reset code clears just the active language. Confirmed submission clears the delivery drafts; logout or session expiry clears all IDE drafts in the tab.

If storage is blocked or full, or code exceeds 256 KiB, copy the code before navigating away. Check status preserves in-memory changes for the same revision. Browsers control whether a reload or tab close displays a warning.

When submissions close or a submission cannot be confirmed, the selected draft stays available for copying after access checks. Switch languages to copy another draft. **Check status** reads the server state without resubmitting.

Opening an assignment (including F5) retries a failed delivery-list or problem read once after 350 ms for connection errors and transient gateway/service failures (502/503/504). It respects Retry-After by leaving the next attempt to the user. Access denials, invalid responses, client timeouts and submission status reads do not use this retry. A missing receipt permits editing only for an explicit 404 NO_SUBMISSION within an open submission window. Leaving cancels a pending retry. No submission is replayed.

Regression checks with synthetic data:

1. Edit an allowed template line, then type on a locked line. Ctrl+Y must not restore the blocked edit. Ctrl+Z must still undo the valid edit.
2. Simulate a closed window or an interrupted submit. Compare the read-only code with the draft and verify that Run and Submit are unavailable.
3. Open a published result. Wait more than 10 seconds: there should be no second result request. In a mixed list, only pending rows should refresh after 30 seconds. Refresh manually after a revocation and check that the old grade and feedback disappear.

## 37.3.20 - Lecturer starter code (API v2)

Under Create assignment > Languages and starter code, write a C++ or Python template. Select consecutive lines or place the cursor on one line, then choose **Allow editing** or **Lock lines**. Repeat to add separate ranges, or type ranges such as 2-4, 7. Green marks show the lines open to students. Adding or removing lines clears permissions to prevent shifting them to different code. An empty template allows free editing; a non-empty one needs at least one editable line.

**Preview as Student** opens the same editor and restrictions students see, without running or submitting anything. **Back to template** discards preview edits. Save draft uses the original templates and permissions for enabled languages only.

## 37.3.19 - Student IDE (API v2)

Open Student > My assignments and select an open, unsubmitted delivery. The problem and solution sit side by side on wide screens and stack on phones. Monaco and its worker load locally on demand. Use Ctrl+Space for keyword suggestions, Ctrl+M to toggle Tab navigation and Esc to leave full screen. Load file accepts UTF-8 .cpp or .py up to 256 KiB. Reset code restores only the active language after confirmation; drafts are scoped to the current tab (see 37.3.21).

When a template is present, shaded lines and total line count must stay unchanged. Without a template, editing is unrestricted. Output and public test results are separate and clear on source changes. Runs still use the synthetic staging simulator, not a compiler. Only Submit solution sends a final submission.

One React SPA serves Student and Lecturer workspaces. Auth, assignments and student submissions use the local backend. In API mode the gradebook, source viewer, assessment, similarity, Viva, per-submission jobs and review use the backend. Publishing writes a final decision even when assessment evidence is labeled Mock data. In mock mode only, publication changes the in-memory preview. Batch upload is a browser-only mapping preview.

## 37.3.18 · Correct or revoke a published score (TV5 v2)

Open Gradebook → Review for a published submission. **Edit published score** starts from the current score, not the proposed score. Enter a private reason, confirm the oral review again for high-risk work and confirm the new score. New student feedback replaces the old comment; leaving it blank removes the previous comment. The gradebook does not return that comment for prefilling.

**Revoke score** requires a separate private reason and confirmation. The request contains only REVOKE, revision and private reason. After success the submission returns to pending review and can be published again. Conflicts or unconfirmed writes lock the form until refresh. The current API session remembers locally revoked submission IDs to suppress Hold. After lecturer reload, staging does not distinguish a revoked result from ordinary pending review; it can reject Hold with 409.

Student results check pending rows every 10 seconds in detail and 30 seconds in the list, plus request time. Scheduled, published and failed rows are skipped. Hiding the tab stops checks; returning reloads results. Use Refresh results to check for corrections, revocations or newly opened assignments. A revoked or failed lookup removes old grades and comments.

## 37.3.17 · Student assignment navigation and classroom limits

- **Overview** shows totals and up to three unsubmitted open assignments by earliest deadline. **My assignments** lists all deliveries, with title/ID search, status filters and pagination. **Submit solution** lists only open, unexpired work confirmed as not submitted. Open the editor from the assignment title or **Open editor**.
- The staging list has no titles or personal submission flags. The UI reads titles once per accessible revision per refresh and checks individual results with bounded concurrency. It does not retain source templates, test data, scores or feedback in the catalog. Scheduled assignments and unavailable titles use a short ID. Unverified submissions are not treated as missing. The page rechecks at scheduled openings and deadlines; use Refresh for changes made elsewhere.
- TV5 v2 shows **Join class** instead of **Join assignment**. The old join URL redirects to Join class. Batch upload is not implemented in v2: its old URL opens Assignments and it is omitted from the menu. Mock and legacy navigation are unchanged.
- Both class forms validate names up to 160 characters. Roster updates allow up to 40 distinct student codes of up to 40 characters each. No silent truncation or automatic request splitting.

## 37.3.16 · TV5 v2 pre-demo audit

Use the local staging Worker with the settings in 37.3.8, not the limited classroom router. Use separate browser profiles for the lecturer and each student. This tests the web integration, not real code execution, AI grading or external similarity detection.

- **Student:** use **Join class** for a class code. **Join assignment** has no v2 screen. Use Submit solution to select an assignment, then View result or My result.
- **Lecturer:** use **Classrooms** and **Assignments**. Keep class names within 160 characters and submit at most 40 student codes of 40 characters each to staging. The v2 forms enforce these limits as of 37.3.17. **Batch upload** has no v2 screen.
- **Demo path:** assign the sum sample to a class with two students. Submit the same supported Python sample twice, once per student. Confirm Grade Now and run the local scheduled handler. Check View jobs, review each submission, confirm Viva and use KEEP on one and ADJUST on the other. Verify only the published score and public comments appear in the student result.

## 37.3.15 · Lecturer job monitoring (TV5 v2)

Open **Job monitoring** or **View jobs** from Gradebook. Class and delivery travel in the URL. For the same class and delivery, switching between Gradebook and Job monitoring preserves job filters, cursor, search and pause setting in memory. Stage, state and language filter the API query. ID search and related tasks only cover the current page (up to eight jobs). Opening details uses that page without another request.

The batch summary shows accepted and blocked submissions and the published count. Publication is not a grading percentage. Automatic retries are queued jobs with a scheduled next attempt in the selected time zone. Refresh and Retry only read status. Use the job ID when contacting support.

On the first page, eligible active work refreshes after 5, 10, 20 and then 30 seconds when unchanged, for up to ten background rounds. Scheduled retries can defer reads. Batch checks normally reuse data for 30 seconds, with fresh checks on manual refresh and when visible work finishes. Opening details, hiding the tab, going offline or pausing suspends automatic checks. After an error, retry the read manually once any rate limit expires.

Next and Previous use server cursors (eight jobs per page). Changing delivery or filters resets the cursor. **Refresh jobs** reloads the first page with the same filters. Completed jobs are not proof of publication; use **Open gradebook** to check the decision.

## 37.3.14 · Student My Results (TV5 v2)

Open **My result** in the Student sidebar, or **View result** beside a delivery or after submitting. The list reads five deliveries per page. The staging list does not supply titles, so open assignments provide their titles; scheduled work and unavailable titles use a short delivery identifier. A result lookup returning NOT_FOUND is different from an unavailable result.

Open a title for details. Only PUBLISHED results show a final score and separate AI and lecturer feedback. Unpublished work shows a status only, including the instruction to meet the lecturer for oral review. No score is inferred from a deadline, and internal reasons are not used as comments. Use **Refresh results**, return to the tab or reload to recheck the server. This is not a live push subscription.

## 37.3.13 · Lecturer similarity, Viva and publication (TV5 v2)

In Gradebook or Similarity & Viva, select a class and delivery, then **Review** beside a student. The URL identifies the submission, not the source or draft feedback. Refresh retrieves current evidence from the staging Worker; unsaved input and Viva confirmation are not persisted.

- Select a comparison by student code and percentage. Highlighted ranges are read-only, with source and peer oriented to the selected student. A missing peer differs from a failed scan. Only a confirmed NO_PEER result can use the single-submission exception.
- For high risk, check 2–3 questions, expected answers and referenced lines. Confirm the oral Viva only after conducting it. Holding a score prevents publication; releasing a low-risk hold can restore eligibility for automatic publication.
- Keep the proposed score or adjust to 0–10 (up to two decimals) with a private reason. Use **Feedback for student** for the separate public comment. Confirm publication for the indicated student. After an uncertain or stale write, refresh and inspect the current status instead of resending. For corrections and revocation see 37.3.18.
- Synthetic local example: two students submit the same supported Python sample in one delivery. Start Grade Now and run the staging scheduled handler. Review each student separately. Mock similarity and Viva evidence do not constitute a misconduct finding.

## 37.3.12 · Lecturer Gradebook and Grade Now (TV5 v2)

Use the synthetic staging Worker from 37.3.10. Go to Lecturer → Gradebook and select a class and delivery, or choose **Open gradebook** beside an existing delivery in Assignments. Search by student code. Proposed scores are not published scores.

- Before the current deadline, a scheduled or open delivery can change its local deadline and AUTO/MANUAL mode. Save or refresh to discard edits before grading.
- **Grade Now** previews the class, assignment and recipient counts. Confirming closes submissions immediately, including for students who have not submitted. Cancel leaves the delivery unchanged. A closed but ungraded delivery with submissions can still be graded. Refresh after a stale preview or an uncertain write; the UI never repeats a write automatically.
- The backend scheduled handler must run to process the batch. The UI reads the gradebook and batch every three seconds during active grading for up to 20 additional checks. Use **Refresh gradebook** for new arrivals, automatic batches, later publication or a stopped poll. Waiting for deadline, pending review and Viva required are not publication. Open Review on an individual row for publication.

## 37.3.11 · Student solution and receipt (TV5 v2)

Use the local staging Worker and delivery from 37.3.10. Student → My assignments or Submit solution → open the assignment title. Choose C++ or Python, load a compatible sum sample or import a UTF-8 .cpp/.py file (up to 256 KiB). The editor maintains separate tab drafts. A template requires the original line count and unchanged locked lines.

Run code accepts two integers from −1000 to 1000. Run public tests reports a percentage, not a grade. Both use the staging simulator, which matches known samples and never executes uploaded code. Submit solution sends the current editor contents once after confirmation. Reloading reads the receipt from the server. Use Check status if the response was lost.

## 37.3.10 · Assignments, verified tests and class delivery

Use the TV5 v2 settings below with the **staging Worker running locally** (apps/backend/staging/worker.mjs), not the narrower local-v14-worker.mjs (#106). Keep VITE_STAGE_AUTH=0 for the TV5 UI. Use only synthetic accounts in separate browser profiles. No Gemini call or code execution is part of this workflow.

1. Add students to a class before delivery. Lecturer → Create assignment → Use sum sample. The backend accepts plain text only; rich HTML stays in Mock. Choose C++, Python or both. Leave templates blank for free editing or set editable line ranges like 2-4, 7. Use compatible sample code when testing: staging rejects arbitrary submissions.
2. Set unique rubric keys and a total of 10.00 points. Save draft. The server returns revision IDs; there is no revision-detail endpoint to restore the authoring form. Search by title in Assignments and open a revision to retrieve its test set after reload.
3. Generate Mock tests, delete unwanted draft cases, select 1–10 verified tests with at least one PUBLIC case and approve. Approval locks that revision. Test generation is limited to the backend's sample catalog. Only the sum problem can be delivered by this simulator.
4. Select a class, opening time and future deadline (local time), then choose MANUAL or AUTO. Confirm delivery; current members receive it. Refresh deliveries before repeating an uncertain write. Student → My assignments lists titles when available, deadlines and submission status, not hidden test cases.

## 37.3.9 · TV5 v2 classrooms

Enable TV5 v2 as described below. The Mock classrooms remain separate: a Mock code cannot join an API class. Use separate browser profiles for Lecturer and Student because the server refresh cookie is shared across tabs.

1. Lecturer → Classrooms: create or select a class, rename it, and manage the roster. Add registered student codes separated by commas, semicolons, spaces or new lines. Leading zeros are preserved. Remove requires confirmation. Membership changes apply to future deliveries, not existing recipient snapshots.
2. Select **Generate code** and confirm rotation. Copy the code before leaving the class. It expires after 24 hours or when a new code replaces it. The app does not save invitation codes in URLs or browser storage.
3. Student → Join class: paste the API code and confirm the returned class name. The Student role has no list-joined-classes endpoint in Review 05. Use **View my assignments** for deliveries.
4. Lecturer → **Refresh roster** to see the newly joined Student. The class and roster come from the server after F5. Refresh the list before repeating an unconfirmed change; writes are not replayed automatically.

Worker #106 accepts up to 200 student codes of 64 characters each and a class name of 200 characters. The staging Worker accepts 40 codes of 40 characters each and class names of 160 characters. For interoperability use the smaller limits. No automatic splitting or partial retries.

## 37.3.8 · TV5 v2 session and overview

Use a local synthetic Worker with Auth v1 and API v2 on the same origin. From this checkout's apps/web directory in PowerShell, set the target to the port your local Worker actually uses:

```powershell
$env:VITE_AUTH_MODE='api'
$env:VITE_STAGE_AUTH='0'
$env:VITE_TV5_V2='1'
$env:VITE_API_BASE_URL='/'
$env:TV5_DEV_BACKEND='http://127.0.0.1:8787'
npm.cmd run dev -- --host 127.0.0.1 --port 53738 --strictPort
```

TV5_DEV_BACKEND is a shell variable for the Vite proxy, default http://127.0.0.1:3000. It applies to auth, assignments and v2. Use a trusted local target only. Restart Vite when changing flags. A deployed build needs its own same-origin reverse proxy, not the Vite dev server.

Priority: explicit mock → API staging (VITE_STAGE_AUTH=1) → TV5 v2 (VITE_TV5_V2=1) → existing v1. The v2 overview reads only the signed-in lecturer's classes or student's deliveries. Delivery ID and delivery status are not assignment title or personal grading status. Unsupported routes show an unavailable message; there is no fallback to v1 assignments or Mock. Clear TV5_DEV_BACKEND and VITE_TV5_V2 when returning to the default v1 backend.

Smoke: sign in with a synthetic account, reload the overview, visit the other role's route (403), then sign out and reload. Only the account ID, role and mode are kept in the API tab marker. Cookie renewal must match that identity. Expired sessions return to login; a forbidden list does not end a valid session.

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

- Mock lecturer authoring (36.15): Create assignment → Assignment details → Rubric → Test cases → Review. Save incomplete drafts in this tab. Use unique criterion keys and positive scores totaling 10.00. Add cases or generate editable sum examples; verify expected outputs manually and select at least one case. Changing a case resets its verification; changing the statement resets all verifications. Review includes only selected cases. Approval opens the mock assignment to everyone or continues to class delivery.
- Only public input/output pairs reach the student view. The browser mock stores approved grading in shared local storage, not a secure backend; use synthetic examples only. There is no AI generation, code execution or automatic grading here. From this directory run `node --test tests/mock-authoring.test.mjs` for the authoring and projection checks.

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

- In legacy v1 API mode, the submission receipt and My Result refresh active submissions every 5 seconds and waiting submissions every 30 seconds. Published results stop polling. Processing errors require manual refresh. A missing or mismatched response does not remove an accepted receipt.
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

## Step 34: language selection (explicit mock only)

Run from this worktree's apps/web directory in PowerShell: `$env:VITE_AUTH_MODE='mock'; npm.cmd run dev -- --host 127.0.0.1 --port 5194 --strictPort`. Use synthetic usernames and files only. The mock overview opens the assignment list.

1. Sign in as a mock Lecturer. Create an assignment, select C++, Python or both and edit each starter separately. Save draft and reload to resume (one draft per lecturer username). Choose Open mock assignment for everyone for the standalone demo, or Save and assign to classes for the scoped flow below.
2. Sign in as Student in a second tab at the same origin. Find the assignment by title or language, select one language and review a matching UTF-8 file up to 256 KiB. Switching language with a file asks before discarding it.
3. Confirm submission, reload and check the receipt. Sign in with a different Student username to try the other language on the same assignment. Mock profiles share an ID, so the demo distinguishes students by normalized username.

This simulation stores assignment text, templates and receipt metadata in localStorage, not uploaded source. It does not run code, call submission APIs, create grades, or validate server-side concurrency. It does not certify AC02. API mode retains the single-language v1.3 workflow.

## Steps 35–36: Mock problem statements (#104)

- In mock mode, open **Create assignment**. CKEditor 5 loads only when authoring. Use **Insert problem template** to append a starter outline with an example table, or write your own headings, lists and code blocks. The template is not a test generator. **Preview as Student** uses the Student statement renderer; **Back to editor** keeps the undo stack.
- The mock form saves one draft per lecturer username in this tab after 600 ms of inactivity, on page hide or navigation, or via **Save draft**. It keeps temporarily disabled starter code in drafts only. Open assignments include only enabled starters. Use synthetic data only; tab storage is not an access-control boundary.
- Legacy plain text stays literal. Rich statements use an explicit HTML format and a narrow DOMPurify allowlist before storage and display. No images, links, embeds, arbitrary styling or scripts. Do not put hidden tests in public examples. API v1.3 still uses the original plain text form; backend sanitization and a versioned format contract are required before live integration.
- Local self-hosted CKEditor uses the GPL option without premium plugins or a cloud key. Check project distribution terms before sharing a build: https://ckeditor.com/docs/ckeditor5/latest/getting-started/licensing/license-key-and-activation.html
- Regression tests: from the web workspace run `node --test tests/problem-statement.test.mjs tests/mock-languages.test.mjs`.

## Step 36.2: Review 04 data boundary

The Mock workspace reads earlier tab drafts and receipts. Saving converts the statement to TEXT or HTML and the language choices to languages with template and editable_lines. Disabled templates and their ranges stay in drafts only. Empty ranges are placeholders, not an authorization rule. No locked-line editor or server enforcement is implemented here.

The frontend-only types under src/shared/api/v2 distinguish delivery, batch, individual result and job recovery. The public error labels do not trigger retries. This is not an HTTP client: the mock assignment and receipt still have local identifiers, and must not be sent directly to v2. Existing v1 routes and payloads are unchanged.

## Step 36.3: isolated Review 04 client

The opt-in factory in src/shared/api/v2/client.ts provides 32 typed operations. No screen imports it yet. Use it only with an API session key, never with mock identifiers. Reads accept an AbortSignal. Create a UUID once per confirmed POST intent, retain it for reconciliation of that same intent and payload, and never reuse it across deliveries. The shared transport renews the session but does not replay writes. A flat UNAUTHENTICATED ends the session; TOKEN_EXPIRED allows renewal. Confirm these codes with backend before wiring screens.

Student and job projections filter response fields. Other lecturer DTOs are statically typed, not fully runtime validated. The server must enforce authorization and omit sensitive fields before transmission. Render rich statements with the sanitized viewer. Tests use intercepted fetch only: node --test tests/api-v2.test.mjs. This is not live backend acceptance.

## Step 36.4: mock job monitoring

In Mock mode, sign in as Lecturer and choose Job monitoring. The sample delivery is a fixed snapshot of eight jobs, separate from mock uploads. Choose a stage, status and language together. Stage counts reflect the status and language filters. Similarity is grouped by language. Auto-retry is a display category for queued work with a scheduled retry, not a new server state. Refresh reloads the snapshot without retrying a job. No scores are inferred from jobs.

Check /lecturer/jobs?scenario=empty and /lecturer/jobs?scenario=error for the no-data and unavailable states. API mode continues to use the existing gradebook monitor.

## Step 36.5: Classrooms (Mock only)

Use synthetic accounts in the same browser profile and origin. Sign in as Lecturer, open Classrooms, create or rename a class, then generate a code. Add students directly using their mock usernames (case-insensitive; leading zeros preserved). A duplicate rejects the whole batch. To test self-enrollment, sign in as a Student not already on the roster in a separate tab, then enter the code in My classes. Refresh retains enrollment. Replacing a code invalidates the previous one. In this demo, removing a member also revokes the active code for the entire class; issue another to invite more students.

## Steps 36.5.1 and 36.6: shared Mock data and class deliveries

Use two tabs at http://127.0.0.1:5194 in the same browser profile. Do not mix localhost and 127.0.0.1 or normal and private windows. Auth and editor drafts stay per tab. Classes, assignment library, schedules and receipt metadata persist across tabs and browser restarts in localStorage until site data is cleared. No uploaded file contents or credentials are shared. Open an old tab's mock workspace once to migrate earlier tab records. Shared IDs win over stale tab copies. This is a synthetic demo, not server authorization.

1. Lecturer: create two classrooms. Student: enter the class codes under My classes (not Join assignment). The lecturer roster updates without a refresh.
2. Lecturer: use Save and assign to classes for a new private assignment, or choose an existing one under Class deliveries. Select classes and set opening time, deadline and mode for each. Dates are entered in browser time and stored in UTC. A valid class can succeed even when another fails; fix the remaining rows only. An assignment already delivered to a class cannot be added twice in this demo.
3. Edit schedule changes the deadline and mode for one delivery before it closes. Stale revisions are rejected. Both modes close submissions at the deadline. AUTO and MANUAL describe grading intent only: there is no Worker or grade publication.
4. Once assigned, a problem is no longer a standalone public demo. My assignments uses current class membership, hides future deliveries and keeps closed deliveries read-only. Each delivery has an independent submission receipt. Mock delivery settings do not change API v1.3.

## Step 36.7: My assignments (Student Mock)

Open My assignments in the Student tab. Each class has its own section. The same problem delivered to two classes counts twice, with separate receipts. General assignments have no class deadline. Pending work with the nearest deadline comes first. A missed deadline does not invalidate an existing receipt. Times use the browser time zone. These are submission states, not grades.

Search by title or class name (Vietnamese accents optional). Class, language and status filters combine and survive refresh and the All assignments return link. Status counts reflect the other filters; overall and class progress always use the full visible-to-student workload. Clear filters restores the complete list.

## Step 36.8: starter code and submission (Mock only)

1. Lecturer: set a starter separately for each allowed language. Enter editable line numbers such as `2-4, 7` (inclusive, starting at 1). Check the preview and save a draft. Reload to verify the ranges. A nonempty starter needs valid ranges before opening; use **Allow all lines** to unlock the whole starter. Without a starter, students write freely.
2. Student: choose C++ or Python, then **Write code**. Editable regions can grow to multiple lines. Switching languages keeps separate edits on this page; navigating away or reloading loses unsubmitted edits. **Reset code** restores only the selected language.
3. Try **Upload file** with a changed locked line. Submission must stay disabled. Switch back to the editor, review the solution, confirm and submit. Reload to check the receipt.

Both inputs enforce the 256 KiB limit and check locked text before submission. These are local text checks, not a security boundary or a grading result. The demo does not run code or call a submission API.

## Step 36.9: Auto Publish (Review 05, frontend v2 client only)

Student results expose only the status until the server returns PUBLISHED. WAITING_DEADLINE means graded but waiting for the deadline, not manual review. GRADING can follow while the worker records the decision. Never infer publication from browser time or Grade Now.

Gradebook accepts WAITING_DEADLINE only for low risk without a hold, blocker, unavailable reason or final score. REVOKED is a review action response only. Subsequent reads return PENDING_REVIEW without the old final score. Reads use no-store. Run `node --test tests/api-v2.test.mjs` with intercepted synthetic responses. No v1 screen, worker or backend is switched by this step.

## Step 36.10: My results (Student Mock)

Open **My result** in the sidebar or **View result** on a submission receipt. The list shows the signed-in username's receipts for visible assignments, newest first. Separate class deliveries have independent results. Mock uploads remain Submitted until a lecturer adds a mock assessment.

Use **View examples** for an isolated set of synthetic publication states. Only Published shows a score and expandable feedback. Search by assignment or class and filter by status; reloading preserves the URL filters. **My results** exits examples. No example is written to the student's history. API mode keeps the existing v1 results page.

## Step 36.11: Gradebook (Lecturer Mock)

Open Gradebook from the sidebar or a delivery schedule row. The latter selects that class and assignment, including when no one has submitted. The list uses your own standalone assignments and your class deliveries for current members. Unassigned shared samples have no lecturer owner. Receipts start as Submitted, without inferred risk or grades.

**View examples** opens eight read-only synthetic rows. Filter by student, assignment, class, language and similarity. Queue counts reflect these filters before the selected queue is applied. Manual review includes pending reviews and Viva, not holds or submissions awaiting the deadline. No peer is not low risk. Only Published shows a final score. **Review demo** opens the separate legacy review workflow; its actions do not change these examples or receipts.

## Step 36.12: Publication workflow (Mock only)

**37.3.5 · Pair comparison (Lecturer Mock).** In Similarity & Viva, choose Array basics → Synthetic Student 02 → Similarity. Compare 87% against Synthetic reference B, including lines 5–8 and 12–14 against 6–9 and 13–15. In Gradebook → Review, assessed C++ and Python receipts use fixed example references (12%, 43%, 87% for Low, Medium, High). NO_PEER has no percentage or pair. Neither view scans code or attributes a match to a real classmate.

**37.3.4 · In-person Viva.** Save a High mock assessment, then reopen **Gradebook → Review**. The lecturer sees two questions with expected answers and numbered Python or C++ sample lines. Mock receipts do not store source: this example is not evidence from the submission. KEEP and ADJUST require confirmation again when switching decisions. Before publication the Student result shows “Gặp giảng viên để vấn đáp” without a score. This is UI separation only: browser storage is shared, not a security boundary.

Use separate Lecturer and Student tabs in the same browser profile and origin. Use synthetic data only. Open a submitted row in **Gradebook → Review**, not View examples or Review demo. Pick a synthetic scenario and proposed score, then save. Reopen Review for each decision. Student **My results** updates across tabs and after refresh.

- Hold blocks publication until released. Keep publishes the proposed score. Adjust and Revoke require a private reason, validated but deliberately not persisted. Feedback is visible only with a published score. High risk requires confirmation of an in-person Viva on every publication. No peer has no risk rating and requires manual review.
- The Mock Worker runs on the lecturer's own Gradebook when loaded, when shared data changes and every minute while open. It uses local simulated time, at most 50 eligible receipts per pass, and catches up when reopened. Only low-risk, unheld assessments with a deadline and no past decision qualify. AUTO and MANUAL delivery modes use the same publication policy. Without a deadline, publish manually.
- To test early, choose **Simulate Worker at deadline** on a waiting receipt. This explicitly advances only that receipt's simulated check, not the actual schedule. The Student page never publishes a grade. After revocation, only a new manual decision can publish again.
- This is a shared-browser demonstration, not server authorization or secure storage. No actual marking, live API, AI, scheduled cloud task or student code execution is involved.
