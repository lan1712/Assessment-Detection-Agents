# Cloudflare staging — phase 1

The production branch of Workers Builds targets the synthetic demo. Local MySQL
and BullMQ are independent. Never use personal data or human passwords.

## Build from the repo root

Use Node 24 and locked dependencies. The Linux production build runs:

    node --test apps/backend/staging/auth.test.mjs apps/web/tests/auth-api.test.mjs && VITE_AUTH_MODE=api VITE_API_BASE_URL=/ VITE_STAGE_AUTH=1 npm run build --workspace=apps/web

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
persists and old tokens return 401. One session per account. Assignment lists
are intentionally empty. Assignment writes, grading and AI are out of scope.
If needed, restore the last verified phase 1 Worker version and recheck bindings.
Do not reset D1 during rollback.
