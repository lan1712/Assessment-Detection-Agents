import "dotenv/config";
import { serve } from "@hono/node-server";
import { sql } from "drizzle-orm";
import { createApp } from "./app.js";
import { createGoogleOAuth } from "./auth/google.js";
import { parseConfig } from "./config.js";
import { createDatabase } from "./db/client.js";
import { createAuthRepository } from "./repositories/auth.js";
import { createAuthService } from "./services/auth.js";
import { createAssignmentRepository } from "./repositories/assignments.js";

const config = parseConfig(process.env);
const database = createDatabase(config.DATABASE_URL);
const auth = createAuthService(createAuthRepository(database.db), config.BOOTSTRAP_TEACHER_EMAIL);
const app = createApp({ config, auth, assignmentRepository: createAssignmentRepository(database.db), google: createGoogleOAuth(config), checkDatabase: async () => { await database.db.execute(sql`select 1`); } });
const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => console.log(`API listening on http://localhost:${info.port}`));

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  const timeout = setTimeout(() => process.exit(1), 10_000);
  timeout.unref();
  server.close(() => {
    void database.close().then(() => { clearTimeout(timeout); }).catch(() => { process.exitCode = 1; });
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
