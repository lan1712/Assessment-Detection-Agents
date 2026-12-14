# Frontend — REVIEW

One React SPA with Student and Lecturer layouts. The current UI is a local presentation prototype built from reusable components and explicit demo data; it does not connect to a backend or persist changes.

## Structure

- `src/layouts/`: shared role-aware application shell and navigation.
- `src/shared/components/`: reusable page header, panel, status badge, metric card, table, and feedback states.
- `src/features/auth/`: Auth provider, API adapter, login/register page, and auth session types.
- `src/features/student/`: assignment pages and submission page, split by feature.
- `src/features/lecturer/`: dashboard, assignment, gradebook, submission review, batch upload, and job components.
- `src/shared/api/`: shared HTTP client and API errors. `src/shared/guards/` protects route access in the UI.
- `src/mocks/fixtures/` and `src/mocks/handlers/`: synthetic preview data and explicit mock auth behavior. These are not API contract fixtures.

Run from the repository root with Node 24 after the shared root lockfile has been coordinated and updated:

```bash
npm run dev --workspace apps/web
```

Do not use the local demo values as API fixtures or contract examples. Use approved synthetic HTTP fixtures when backend integration is authorized. Never show unpublished scores or internal job metadata in Student views. The file selection preview only displays filename and size; it does not read or upload source contents.

## Auth integration status

Set `VITE_AUTH_MODE=mock` for local synthetic login and registration; no credentials are sent or persisted. To use the Auth PoC adapter, set `VITE_AUTH_MODE=api` and `VITE_API_BASE_URL=/` in `apps/web/.env.local`. Vite proxies `/api/v1/auth/` to the local backend at `http://127.0.0.1:3000`. Login, Student registration and logout use the backend Auth PoC response envelope `{ success, data }` and error envelope `{ success: false, error }`. Logout attempts server token revocation, then clears the local in-memory session. Use synthetic accounts only.

For local API mode, set `VITE_AUTH_MODE=api` and `VITE_API_BASE_URL=/` in `apps/web/.env.local` and restart Vite. The development proxy forwards auth requests to the local backend at `http://127.0.0.1:3000`. Use synthetic accounts only. The adapter reads `data.access_token` from login, `data` from the profile and `error.message` on failure. Run `node --test apps/web/tests/auth-api.test.mjs` from the repository root to check the mapping offline.

The assigned W23 issue and private Lite Pack remain the source for approved behavior. Keep P0 before P1, record actual verification output, and request independent review. G0 remains OPEN.

## Lecturer assignment creation

The create-assignment page uses the backend API and does not fall back to mock assignment data. Configure `VITE_AUTH_MODE=api` and `VITE_API_BASE_URL=/`, sign in with a Lecturer account, and run the backend API at `http://127.0.0.1:3000`.

The wizard follows the backend workflow: create a DRAFT with an `Idempotency-Key`, update draft metadata when changed, replace test cases, replace the 10-point rubric, then call `POST /open`. Opening requires at least one test case, a rubric totaling 10 points, and a future deadline. The one-time join code is shown only in the successful open response; the backend does not return it again later.

## W23 Login and Viva checks (#27)

Run from the repository root after installing the existing locked dependencies with Node 24.

```sh
node --test apps/web/tests/*.test.mjs
npm run typecheck --workspace=apps/web
npm run build --workspace=apps/web
```

The integration test runs the current web adapter against the backend Auth router on a temporary loopback port. Users and token revocation checks are synthetic and in memory. It needs no database, Redis or local credentials.

The rendering test checks the current lecturer review and student assignment detail with synthetic prompts. It does not verify risk-dependent question selection, evidence lines or live grading. Track that integration in #56.
