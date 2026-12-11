import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { publicUser, type AuthConfig, type UserRepository } from './auth.js';

const dummyHash = bcrypt.hashSync(randomBytes(32).toString('hex'), 12);

export function createAuthService(users: UserRepository, config: AuthConfig) {
  return {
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
        issuer: config.jwtIssuer, audience: config.jwtAudience
      });
      return {
        ok: true as const,
        data: { access_token: token, token_type: 'Bearer', expires_in: 3600, user: publicUser(user) }
      };
    }
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
