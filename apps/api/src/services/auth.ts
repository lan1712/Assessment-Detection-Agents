import { createHash, randomBytes } from "node:crypto";
import type { AuthRepository, GoogleProfile } from "../repositories/auth.js";

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function createAuthService(repo: AuthRepository, teacherEmail: string) {
  return {
    async signIn(profile: GoogleProfile) {
      const normalized = { ...profile, email: profile.email.toLowerCase() };
      const role = teacherEmail && normalized.email === teacherEmail.toLowerCase() ? "teacher" : "student";
      const user = await repo.upsertGoogleUser(normalized, role);
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
      await repo.insertSession(hashToken(token), user.id, expiresAt);
      return { token, expiresAt };
    },
    async userForSession(token: string | undefined) {
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      return repo.findSession(hashToken(token), new Date());
    },
    async logout(token: string | undefined) {
      if (token) await repo.deleteSession(hashToken(token));
    },
  };
}
export type AuthService = ReturnType<typeof createAuthService>;
