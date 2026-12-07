import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/config.js";
import { createGoogleOAuth } from "../src/auth/google.js";
import { loadUser, requireRole, SESSION_COOKIE } from "../src/auth/session.js";
import type { GoogleOAuth } from "../src/auth/google.js";
import type { AuthRepository } from "../src/repositories/auth.js";
import { createAuthService, hashToken } from "../src/services/auth.js";
import type { AppEnv } from "../src/types.js";

const user = { id: "eb154098-429a-4464-a846-d77afdb4520f", email: "student@example.com", name: "Student", avatarUrl: null, role: "student" as const };
const profile = { googleId: "google-1", email: user.email, name: user.name, avatarUrl: null };
function fixture(production = false) {
  const config = parseConfig({ DATABASE_URL: "postgres://test:test@localhost/test", APP_URL: production ? "https://assessment.example" : "http://localhost:3000", NODE_ENV: production ? "production" : "test" });
  const sessions = new Map<string, { expiresAt: Date }>();
  const repo: AuthRepository = {
    upsertGoogleUser: vi.fn(async (p, role) => ({ ...user, ...p, role })),
    insertSession: vi.fn(async (id, _userId, expiresAt) => { sessions.set(id, { expiresAt }); }),
    findSession: vi.fn(async (id, now) => { const s = sessions.get(id); return s && s.expiresAt > now ? user : null; }),
    deleteSession: vi.fn(async (id) => { sessions.delete(id); }),
  };
  const auth = createAuthService(repo, "teacher@example.com");
  const google: GoogleOAuth = { authorizationUrl: vi.fn(() => "https://accounts.google.com/o/oauth2/v2/auth"), exchange: vi.fn(async () => profile) };
  const checkDatabase = vi.fn(async () => {});
  const assignmentRepository = { create: vi.fn(), find: vi.fn(), list: vi.fn(), update: vi.fn(), delete: vi.fn() };
  const app = createApp({ config, auth, google, checkDatabase, assignmentRepository });
  return { app, auth, repo, config, google, sessions, checkDatabase, assignmentRepository };
}

function flowCookies(response: Response) {
  return response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

describe("Google authentication", () => {
  it("creates state + verifier cookies and passes both to OAuth", async () => {
    const f = fixture();
    const res = await f.app.request("/api/auth/google");
    expect(res.status).toBe(302);
    const cookies = flowCookies(res);
    expect(cookies).toContain("assessment_oauth_state=");
    expect(cookies).toContain("assessment_oauth_verifier=");
    expect(res.headers.get("set-cookie")).toContain("HttpOnly");
    expect(f.google.authorizationUrl).toHaveBeenCalledWith(expect.any(String), expect.any(String));
  });

  it("rejects a forged callback before exchanging its code", async () => {
    const f = fixture();
    const res = await f.app.request("/api/auth/google/callback?code=forged&state=wrong", { headers: { Cookie: "assessment_oauth_state=correct; assessment_oauth_verifier=verifier" } });
    expect(res.status).toBe(400);
    expect(f.google.exchange).not.toHaveBeenCalled();
    expect(f.repo.insertSession).not.toHaveBeenCalled();
  });

  it("logs in, stores only a hashed token, loads /me, and revokes the session on logout", async () => {
    const f = fixture(true);
    const start = await f.app.request("/api/auth/google");
    const cookie = flowCookies(start);
    const state = /assessment_oauth_state=([^;]+)/.exec(cookie)![1];
    const callback = await f.app.request(`/api/auth/google/callback?code=valid&state=${state}`, { headers: { Cookie: cookie } });
    expect(callback.status).toBe(302);
    const session = callback.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    expect(session).toContain("HttpOnly");
    expect(session).toContain("Secure");
    expect(session).toContain("SameSite=Lax");
    const pair = session.split(";")[0]!;
    const token = pair.slice(SESSION_COOKIE.length + 1);
    expect(f.sessions.has(token)).toBe(false);
    expect(f.sessions.has(hashToken(token))).toBe(true);
    const me = await f.app.request("/api/auth/me", { headers: { Cookie: pair } });
    expect(await me.json()).toEqual(user);
    const out = await f.app.request("/api/auth/logout", { method: "POST", headers: { Cookie: pair, Origin: "https://assessment.example" } });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await f.app.request("/api/auth/me", { headers: { Cookie: pair } })).status).toBe(401);
  });

  it("rejects missing and expired sessions", async () => {
    const f = fixture();
    expect((await f.app.request("/api/auth/me")).status).toBe(401);
    const { token } = await f.auth.signIn(profile);
    f.sessions.set(hashToken(token), { expiresAt: new Date(0) });
    expect((await f.app.request("/api/auth/me", { headers: { Cookie: `${SESSION_COOKIE}=${token}` } })).status).toBe(401);
  });

  it("rejects cross-origin logout without revoking the session", async () => {
    const f = fixture();
    const { token } = await f.auth.signIn(profile);
    const res = await f.app.request("/api/auth/logout", { method: "POST", headers: { Cookie: `${SESSION_COOKIE}=${token}`, Origin: "https://attacker.example" } });
    expect(res.status).toBe(403);
    expect(f.sessions.has(hashToken(token))).toBe(true);
  });

  it("does not create a session when Google rejects the exchange", async () => {
    const f = fixture();
    vi.mocked(f.google.exchange).mockRejectedValueOnce(new Error("invalid code"));
    const res = await f.app.request("/api/auth/google/callback?code=bad&state=correct", { headers: { Cookie: "assessment_oauth_state=correct; assessment_oauth_verifier=verifier" } });
    expect(res.status).toBe(401);
    expect(f.repo.insertSession).not.toHaveBeenCalled();
  });

  it("uses the configured bootstrap email to assign teacher role", async () => {
    const f = fixture();
    await f.auth.signIn({ ...profile, email: "Teacher@Example.com" });
    expect(f.repo.upsertGoogleUser).toHaveBeenCalledWith(expect.objectContaining({ email: "teacher@example.com" }), "teacher");
  });

  it("protects teacher routes against anonymous and student users", async () => {
    const f = fixture();
    const protectedApp = new Hono<AppEnv>();
    protectedApp.use("*", loadUser(f.auth));
    protectedApp.get("/teacher", requireRole("teacher"), (c) => c.json({ ok: true }));
    expect((await protectedApp.request("/teacher")).status).toBe(401);
    const { token } = await f.auth.signIn(profile);
    expect((await protectedApp.request("/teacher", { headers: { Cookie: `${SESSION_COOKIE}=${token}` } })).status).toBe(403);
    vi.mocked(f.repo.findSession).mockResolvedValueOnce({ ...user, role: "teacher" });
    expect((await protectedApp.request("/teacher", { headers: { Cookie: `${SESSION_COOKIE}=${token}` } })).status).toBe(200);
  });

  it("provides explicit configuration and readiness failures", async () => {
    const f = fixture();
    const app = createApp({ ...f, google: null });
    expect((await app.request("/api/auth/google")).status).toBe(503);
    vi.mocked(f.checkDatabase).mockRejectedValueOnce(new Error("offline"));
    expect((await app.request("/api/ready")).status).toBe(503);
    expect((await app.request("/api/health")).status).toBe(200);
  });

  it("generates a real Google authorization URL with PKCE S256", () => {
    const f = fixture();
    const google = createGoogleOAuth({ ...f.config, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" })!;
    const url = new URL(google.authorizationUrl("state", "verifier"));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/auth/google/callback");
    expect(url.searchParams.get("state")).toBe("state");
  });
});
