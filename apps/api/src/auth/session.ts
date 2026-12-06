import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { Role } from "@assessment/shared";
import type { AuthService } from "../services/auth.js";
import type { AppEnv } from "../types.js";

export const SESSION_COOKIE = "assessment_session";
export function loadUser(auth: AuthService): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("user", await auth.userForSession(getCookie(c, SESSION_COOKIE)));
    await next();
  };
}
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.var.user) return c.json({ error: "unauthenticated" }, 401);
  await next();
};
export function requireRole(role: Role): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!c.var.user) return c.json({ error: "unauthenticated" }, 401);
    if (c.var.user.role !== role) return c.json({ error: "forbidden" }, 403);
    await next();
  };
}
