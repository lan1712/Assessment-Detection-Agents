import { generateCodeVerifier, generateState } from "arctic";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Config } from "../config.js";
import type { GoogleOAuth } from "../auth/google.js";
import { requireUser, SESSION_COOKIE } from "../auth/session.js";
import type { AuthService } from "../services/auth.js";
import type { AppEnv } from "../types.js";

const STATE = "assessment_oauth_state";
const VERIFIER = "assessment_oauth_verifier";

export function createAuthRoutes(auth: AuthService, google: GoogleOAuth | null, config: Config) {
  const app = new Hono<AppEnv>();
  const cookie = { httpOnly: true, secure: config.APP_URL.startsWith("https:"), sameSite: "Lax" as const, path: "/" };

  app.get("/me", requireUser, (c) => {
    const user = c.var.user!;
    return c.json({ id: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl, role: user.role });
  });
  app.get("/google", (c) => {
    if (!google) return c.json({ error: "oauth_not_configured" }, 503);
    const state = generateState();
    const verifier = generateCodeVerifier();
    setCookie(c, STATE, state, { ...cookie, maxAge: 600 });
    setCookie(c, VERIFIER, verifier, { ...cookie, maxAge: 600 });
    return c.redirect(google.authorizationUrl(state, verifier));
  });
  app.get("/google/callback", async (c) => {
    const state = c.req.query("state");
    const stored = getCookie(c, STATE);
    const verifier = getCookie(c, VERIFIER);
    const code = c.req.query("code");
    deleteCookie(c, STATE, cookie);
    deleteCookie(c, VERIFIER, cookie);
    if (!google) return c.json({ error: "oauth_not_configured" }, 503);
    if (!state || !stored || state !== stored || !verifier) return c.json({ error: "invalid_oauth_state" }, 400);
    if (c.req.query("error")) return c.json({ error: "oauth_denied" }, 400);
    if (!code) return c.json({ error: "missing_oauth_code" }, 400);
    let profile;
    try { profile = await google.exchange(code, verifier); }
    catch { return c.json({ error: "oauth_failed" }, 401); }
    // Replace any existing session so signing in rotates the token.
    const session = await auth.signIn(profile);
    await auth.logout(getCookie(c, SESSION_COOKIE));
    setCookie(c, SESSION_COOKIE, session.token, { ...cookie, expires: session.expiresAt });
    return c.redirect("/");
  });
  app.post("/logout", async (c) => {
    await auth.logout(getCookie(c, SESSION_COOKIE));
    deleteCookie(c, SESSION_COOKIE, cookie);
    return c.json({ ok: true });
  });
  return app;
}
