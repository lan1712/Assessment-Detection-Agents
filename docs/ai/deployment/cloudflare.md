# Cloudflare Workers deployment

The API runs on Cloudflare Workers with `nodejs_compat` and PostgreSQL through Hyperdrive. The Node.js server remains available for local development. Use Node.js >= 22.13 for Wrangler and CI.

## Initial setup

1. Create a PostgreSQL database reachable from Cloudflare. Using the direct database URL in local `apps/api/.env`, run `npm run db:migrate` before the first deployment. Local Docker PostgreSQL is not reachable from hosted Workers. Migrations are separate: CD does not modify the database schema.
2. Authenticate Wrangler with `npx wrangler login` from `apps/api` and create a Hyperdrive configuration with **query caching disabled**. Session reads must immediately reflect logout/revocation:

   ```powershell
   # Run from apps/api. DATABASE_URL must be set in this terminal.
   npx wrangler hyperdrive create assessment-db-dev --connection-string "$env:DATABASE_URL" --caching-disabled
   ```

3. In GitHub, create an Environment named **cloudflare-dev**, restricted to `dev`. Configure the Variables and Secrets below. For automatic CD, do not require manual approval on this environment.
4. Choose the deployed origin, e.g. `https://assessment-api-dev.<your-subdomain>.workers.dev`. The Worker name is `assessment-api-dev`. Configure a matching Worker route/domain first if using a custom domain.
5. Add `<APP_URL>/api/auth/google/callback` to the Google OAuth Web client's authorized redirect URIs.
6. Merge into `dev`. The workflow verifies, builds, deploys, and checks `/api/health` and `/api/ready`.

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |
| Variable | `CLOUDFLARE_HYPERDRIVE_ID` | Real 32-character Hyperdrive ID; caching disabled |
| Variable | `APP_URL` | HTTPS backend origin without trailing slash |
| Variable | `BOOTSTRAP_TEACHER_EMAIL` | Optional bootstrap teacher email |
| Secret | `CLOUDFLARE_API_TOKEN` | Account-scoped token with Workers Scripts Edit and Hyperdrive Read access |
| Secret | `GOOGLE_CLIENT_ID` | Google OAuth Web client ID |
| Secret | `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |

Account ID and API token are used only by the deploy process. OAuth credentials are uploaded as Worker secrets together with the code. Database credentials belong to Hyperdrive. The deployment script writes secrets to a temporary file outside the repository and removes it on exit.

The checked-in `apps/api/wrangler.json` is for **local development and dry-run builds**. Its all-zero Hyperdrive ID is a placeholder. `npm run deploy:worker` validates settings, generates temporary deployment config with the real ID and HTTPS origin, then removes the config. Do not deploy the checked-in config directly.

## CI and CD

`.github/workflows/backend.yml` runs on PRs to `dev`/`main`, pushes to `dev`, and manual dispatch:

1. `npm ci` on Node 22.
2. `npm run lint` with zero warnings allowed.
3. `npm run typecheck` and `npm test`.
4. `npm run build` for Node and `npm run build:worker` for the Worker bundle.
5. Upload both outputs as `backend-<commit SHA>` artifacts for seven days.
6. Only a verified `dev` push (or manual dispatch on `dev`) can deploy using the `cloudflare-dev` environment. PRs have no deploy access.
7. Deploy from the same checked-out commit, then check live liveness/readiness with retries. Deployments are serialized.

The deploy job bundles verified source again with the environment-specific config. Artifacts are retained for inspection. Verification failures block deployment; missing settings fail with the setting name without printing secret values.

## Local Worker development

```powershell
npm ci
npm run db:up
npm run db:migrate
Copy-Item apps/api/.dev.vars.example apps/api/.dev.vars
npm run dev:worker
```

Open `http://localhost:8787`. Local Hyperdrive uses Docker PostgreSQL on port 5434. `.env` configures the Node server/migration CLI; Worker OAuth credentials go in `.dev.vars`. Override the local database via `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` if needed.

Google login locally requires an authorized `http://localhost:8787/api/auth/google/callback` URI. Without OAuth configuration, login returns 503; anonymous `/api/auth/me` returns 401.

`npm run build:worker` bundles without deploying or Cloudflare credentials. To deploy manually, export the settings above and run `npm run deploy:worker` at the repository root.

## Verification and rollback

After deployment, check health/readiness and a real Google login → `/api/auth/me` → logout → 401 flow. Readiness proves connectivity; it does not prove migrations or real login succeeded.

Restore a known-good Worker version through Cloudflare, or revert the faulty commit on `dev` to trigger CD. Database migrations need a separate reviewed recovery plan. Keep Hyperdrive session query caching disabled.

References: [Postgres.js with Hyperdrive](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/postgres-js/), [Wrangler deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/), [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).
