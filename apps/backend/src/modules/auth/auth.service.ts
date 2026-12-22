import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { publicUser, type AuthConfig, type AuthUser, type UserRepository } from './auth.js';
import { newRefreshToken, refreshIdentity, refreshHash } from './auth.sessions.js';

const dummyHash = bcrypt.hashSync(randomBytes(32).toString('hex'), 12);

export function createAuthService(users: UserRepository, config: AuthConfig) {
  function access(user: AuthUser, sid?: string) {
    const token = jwt.sign(sid ? { sid } : {}, config.jwtSecret, {
      algorithm: 'HS256', subject: user.id, expiresIn: 3600,
      issuer: config.jwtIssuer, audience: config.jwtAudience, jwtid: randomUUID()
    });
    return { access_token: token, token_type: 'Bearer', expires_in: 3600, user: publicUser(user) };
  }
  return {
    async register(input: { username: string; password: string; display_name: string; student_code: string }) {
      try {
        if (!users.createStudent) return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const };
        const user = await users.createStudent({
          id: randomUUID(), username: input.username, display_name: input.display_name, student_code: input.student_code,
          role: 'STUDENT', is_active: true, password_hash: await bcrypt.hash(input.password, 12)
        });
        if (!user) return { ok: false as const, code: 'ACCOUNT_CONFLICT' as const };
        return { ok: true as const, data: publicUser(user) };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async logout(token: string, expiresAt: number, sid?: string) {
      try {
        if (!config.revocations) return false;
        await config.revocations.revoke(token, expiresAt);
        if (sid) {
          if (!config.sessions) return false;
          await config.sessions.revoke(sid);
        }
        return true;
      } catch { return false; }
    },
    async logoutSession(token: string) {
      const identity = refreshIdentity(token);
      if (!identity) return { ok: false as const, code: 'REFRESH_INVALID' as const };
      try {
        if (!config.sessions) return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const };
        const ok = await config.sessions.revoke(identity.sid, identity.hash);
        return ok ? { ok: true as const } : { ok: false as const, code: 'REFRESH_INVALID' as const };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async refresh(token: string) {
      const identity = refreshIdentity(token);
      if (!identity) return { ok: false as const, code: 'REFRESH_INVALID' as const };
      try {
        if (!config.sessions) return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const };
        const row = await config.sessions.lookup(identity.sid, identity.hash);
        if (!row) return { ok: false as const, code: 'REFRESH_INVALID' as const };
        const user = await users.findById(row.userId);
        if (!user?.is_active || !['STUDENT', 'LECTURER'].includes(user.role)) {
          await config.sessions.revoke(identity.sid);
          return { ok: false as const, code: 'REFRESH_INVALID' as const };
        }
        const next = newRefreshToken(identity.sid), data = access(user, identity.sid);
        if (!await config.sessions.rotate(identity.sid, identity.hash, refreshHash(next))) return { ok: false as const, code: 'REFRESH_INVALID' as const };
        return { ok: true as const, data, refreshToken: next, refreshExpiresAt: row.expiresAt };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async login(username: string, password: string) {
      let user;
      try { user = await users.findByUsername(username); }
      catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
      const matches = await bcrypt.compare(password, user?.password_hash ?? dummyHash);
      if (!user || !user.is_active || !['STUDENT', 'LECTURER'].includes(user.role) || !matches) {
        return { ok: false as const, code: 'INVALID_CREDENTIALS' as const };
      }
      try {
        if (!config.sessions) return { ok: true as const, data: access(user), refreshToken: null, refreshExpiresAt: 0 };
        const refreshToken = newRefreshToken(), identity = refreshIdentity(refreshToken)!;
        const refreshExpiresAt = Math.floor(Date.now() / 1000) + (config.refreshTtlSeconds ?? 604800);
        const data = access(user, identity.sid);
        await config.sessions.create(identity.sid, user.id, identity.hash, refreshExpiresAt);
        return { ok: true as const, data, refreshToken, refreshExpiresAt };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    }
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
