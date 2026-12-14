import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { publicUser, type AuthConfig, type UserRepository } from './auth.js';

const dummyHash = bcrypt.hashSync(randomBytes(32).toString('hex'), 12);

export function createAuthService(users: UserRepository, config: AuthConfig) {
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
    async logout(token: string, expiresAt: number) {
      try {
        if (!config.revocations) return false;
        await config.revocations.revoke(token, expiresAt);
        return true;
      } catch { return false; }
    },
    async login(username: string, password: string) {
      let user;
      try { user = await users.findByUsername(username); }
      catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
      const matches = await bcrypt.compare(password, user?.password_hash ?? dummyHash);
      if (!user || !user.is_active || !['STUDENT', 'LECTURER'].includes(user.role) || !matches) {
        return { ok: false as const, code: 'INVALID_CREDENTIALS' as const };
      }
      const token = jwt.sign({}, config.jwtSecret, {
        algorithm: 'HS256', subject: user.id, expiresIn: 3600,
        issuer: config.jwtIssuer, audience: config.jwtAudience, jwtid: randomUUID()
      });
      return {
        ok: true as const,
        data: { access_token: token, token_type: 'Bearer', expires_in: 3600, user: publicUser(user) }
      };
    }
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
