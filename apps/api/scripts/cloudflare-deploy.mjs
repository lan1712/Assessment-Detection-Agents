import { readFile, writeFile, unlink, mkdtemp, rmdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const apiDir = fileURLToPath(new URL("../", import.meta.url));
const configPath = new URL("../wrangler.deploy.json", import.meta.url);
const required = ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_HYPERDRIVE_ID", "APP_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
for (const name of required) {
  if (!process.env[name]?.trim()) throw new Error(`Missing deployment setting: ${name}`);
}
if (!/^[a-f0-9]{32}$/i.test(process.env.CLOUDFLARE_HYPERDRIVE_ID) || /^0+$/.test(process.env.CLOUDFLARE_HYPERDRIVE_ID)) {
  throw new Error("CLOUDFLARE_HYPERDRIVE_ID must be a real 32-character Hyperdrive ID");
}
const origin = new URL(process.env.APP_URL);
if (origin.protocol !== "https:" || origin.origin !== process.env.APP_URL) {
  throw new Error("APP_URL must be an HTTPS origin without a trailing slash");
}

const config = JSON.parse(await readFile(new URL("../wrangler.json", import.meta.url), "utf8"));
config.vars = { NODE_ENV: "production", APP_URL: origin.origin, BOOTSTRAP_TEACHER_EMAIL: process.env.BOOTSTRAP_TEACHER_EMAIL ?? "" };
config.hyperdrive = [{ binding: "HYPERDRIVE", id: process.env.CLOUDFLARE_HYPERDRIVE_ID }];
const secrets = {
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
};
// Keep credentials outside the repository, then remove them even if deployment fails.
const secretsDir = await mkdtemp(join(tmpdir(), "assessment-deploy-"));
try {
  const secretsPath = join(secretsDir, "secrets.json");
  await writeFile(secretsPath, JSON.stringify(secrets), { mode: 0o600 });
  await writeFile(configPath, JSON.stringify(config, null, 2));
  const require = createRequire(import.meta.url);
  const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin", "wrangler.js");
  const result = spawnSync(process.execPath, [wrangler, "deploy", "--config", fileURLToPath(configPath), "--secrets-file", secretsPath, ...process.argv.slice(2)], { cwd: apiDir, stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await unlink(configPath).catch(() => {});
  await unlink(join(secretsDir, "secrets.json")).catch(() => {});
  await rmdir(secretsDir);
}
