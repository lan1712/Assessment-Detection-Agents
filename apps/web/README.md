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

Use `VITE_AUTH_MODE=mock` for the explicit synthetic sign-in preview. API-dependent pages require API mode. An API failure never switches the application to mock mode. Sessions are in memory. A 401 for the active token clears the session and returns the user to login.

## Workflows

- Lecturer can create or resume a draft, save public and hidden tests, save a rubric totaling 10 points with the exact key `correctness` and open the assignment with a future deadline. Save the one-time join code privately when it appears.
- Student can join, browse all assignment pages, view public examples, and select or drop one .cpp or .py file up to 256 KiB matching the assignment language. The read-only preview decodes UTF-8 locally, displays line numbers and treats all source as plain text. Replacing the file clears the review confirmation. Only the final Submit file action sends the original file as multipart form data.
- Lecturer Batch Upload accepts up to 30 distinct .cpp or .py filenames. Select files, review unique synthetic student codes, then confirm the mock batch to view pairings. It reads no file contents, does not check a roster and makes no upload request.
- My Result shows the submission status and published feedback with rubric labels. A manually adjusted score can have no criterion breakdown. The backend must omit unpublished results, hidden tests, Viva answers and internal diagnostics from Student responses.
- Lecturers can open a gradebook from assignment details or select an assignment in Gradebook. Search and filters cover all pages. Job monitoring uses the same selection and opens the submission job summary. Retry and individual test outputs are unavailable. Mock mode retains the standalone job scenarios.
- Review the similarity evidence and confirm Viva before publishing. KEEP preserves the AI score. ADJUST requires a score and a reason. The final confirmation publishes immediately. After an uncertain response, check the latest decision before retrying.
- Students can request their own submitted source from My Result or the submission receipt. The client hides result fields until PUBLISHED.
- Run Vite on a trusted loopback origin such as http://127.0.0.1:5173. Logout sends the browser request header required by the cookie flow. Automatic token refresh is not enabled.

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
