import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  BOOTSTRAP_TEACHER_EMAIL: z.union([z.email(), z.literal("")]).default(""),
}).superRefine((env, ctx) => {
  const url = new URL(env.APP_URL);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || !["http:", "https:"].includes(url.protocol)) {
    ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "APP_URL must be an HTTP(S) origin" });
  }
  if (env.NODE_ENV === "production" && url.protocol !== "https:") {
    ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "Production requires HTTPS" });
  }
});

export type Config = z.infer<typeof schema>;
export function parseConfig(input: NodeJS.ProcessEnv): Config {
  return schema.parse(input);
}
