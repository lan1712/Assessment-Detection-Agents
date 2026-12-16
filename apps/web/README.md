# Codentity web

One React SPA serves Student and Lecturer workspaces. Auth, assignments and student submissions use the local backend. Gradebook, submission review, similarity, Viva, review publication and job monitoring use explicit synthetic data. Publishing in the preview changes only in-memory mock state. It never updates Student results. Batch upload is a browser-only mapping preview.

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

- Lecturer can create or resume a draft, save public and hidden tests, save a rubric totaling 10 points and open the assignment with a future deadline. Save the one-time join code privately when it appears.
- Student can join, browse all assignment pages, view public examples, and select or drop one .cpp or .py file up to 256 KiB matching the assignment language. The read-only preview decodes UTF-8 locally, displays line numbers and treats all source as plain text. Replacing the file clears the review confirmation. Only the final Submit file action sends the original file as multipart form data.
- Lecturer Batch Upload accepts up to 30 distinct .cpp or .py filenames. Select files, review unique synthetic student codes, then confirm the mock batch to view pairings. It reads no file contents, does not check a roster and makes no upload request.
- My Result shows the submission status and published feedback with rubric labels. A manually adjusted score can have no criterion breakdown. The backend must omit unpublished results, hidden tests, Viva answers and internal diagnostics from Student responses.
- Lecturer mock review supports filtering, similarity evidence, Viva questions and a local review workflow. Similarity is a review signal. At `/lecturer/jobs`, use `?scenario=empty` or `?scenario=error` to inspect mock states. View and Recover are disabled.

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