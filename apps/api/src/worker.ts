import { sql } from "drizzle-orm";
import { createApp } from "./app.js";
import { createGoogleOAuth } from "./auth/google.js";
import { parseConfig } from "./config.js";
import { createDatabase } from "./db/client.js";
import { createAuthRepository } from "./repositories/auth.js";
import { createAuthService } from "./services/auth.js";
import { createAssignmentRepository } from "./repositories/assignments.js";

export interface WorkerEnv {
  HYPERDRIVE: { connectionString: string };
  NODE_ENV?: string;
  APP_URL: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  BOOTSTRAP_TEACHER_EMAIL?: string;
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    const config = parseConfig({
      NODE_ENV: env.NODE_ENV ?? "production",
      APP_URL: env.APP_URL,
      DATABASE_URL: env.HYPERDRIVE.connectionString,
      GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
      BOOTSTRAP_TEACHER_EMAIL: env.BOOTSTRAP_TEACHER_EMAIL,
    });
    // Hyperdrive owns the remote pool; each request gets its own driver client.
    const database = createDatabase(config.DATABASE_URL, 5);
    try {
      const auth = createAuthService(createAuthRepository(database.db), config.BOOTSTRAP_TEACHER_EMAIL);
      const app = createApp({ config, auth, assignmentRepository: createAssignmentRepository(database.db), google: createGoogleOAuth(config), checkDatabase: async () => { await database.db.execute(sql`select 1`); } });
      return await app.fetch(request);
    } finally {
      ctx.waitUntil(database.close());
    }
  },
};
