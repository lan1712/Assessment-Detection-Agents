import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { swaggerUI } from "@hono/swagger-ui";
import { openApiDocument } from "./openapi.js";
import type { Config } from "./config.js";
import type { GoogleOAuth } from "./auth/google.js";
import { loadUser } from "./auth/session.js";
import { createAuthRoutes } from "./routes/auth.js";
import type { AuthService } from "./services/auth.js";
import type { AppEnv } from "./types.js";
import type { AssignmentRepository } from "./repositories/assignments.js";
import { createAssignmentService } from "./services/assignments.js";
import { createAssignmentRoutes } from "./routes/assignments.js";

export function createApp(deps: {
  config: Config;
  auth: AuthService;
  google: GoogleOAuth | null;
  checkDatabase: () => Promise<void>;
  assignmentRepository: AssignmentRepository;
}) {
  const app = new Hono<AppEnv>();
  app.use(
    "*",
    secureHeaders({
      referrerPolicy: "same-origin",
    }),
  );
  app.get("/api/openapi.json", (c) => c.json(openApiDocument));
  app.get(
    "/api/docs",
    swaggerUI({
      url: "/api/openapi.json",
      version: "5.32.6",
      withCredentials: true,
      validatorUrl: "",
    }),
  );
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.get("/api/ready", async (c) => {
    try {
      await deps.checkDatabase();
      return c.json({ ok: true });
    } catch {
      return c.json({ error: "database_unavailable" }, 503);
    }
  });
  app.use("/api/*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const origin = c.req.header("Origin");
      if (
        (origin && origin !== new URL(deps.config.APP_URL).origin) ||
        c.req.header("Sec-Fetch-Site") === "cross-site"
      ) {
        return c.json({ error: "invalid_origin" }, 403);
      }
    }
    await next();
  });
  app.use("/api/auth/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.use("/api/auth/*", loadUser(deps.auth));
  app.route("/api/auth", createAuthRoutes(deps.auth, deps.google, deps.config));
  app.use("/api/assignments/*", loadUser(deps.auth));
  app.route("/api/assignments", createAssignmentRoutes(createAssignmentService(deps.assignmentRepository)));
  app.get("/", (c) =>
    c.html(`<!doctype html><html lang="vi"><meta charset="utf-8"><title>Assessment Auth</title>
    <h1>Assessment Authentication</h1><p><a href="/api/auth/google">Đăng nhập với Google</a></p>
    <p><a href="/api/auth/me">Thông tin tài khoản hiện tại</a></p>
    <form method="post" action="/api/auth/logout"><button>Đăng xuất</button></form></html>`),
  );
  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((error, c) => {
    console.error("request_failed", error);
    return c.json({ error: "internal_server_error" }, 500);
  });
  return app;
}
