import jwt from 'jsonwebtoken';
import type { AuthConfig, AuthUser, Role, UserRepository } from './auth.js';
import type { RequestHandler } from 'express';
import { fail } from '../../middleware/http.js';

export function loginLimiter(limit: number): RequestHandler {
  const buckets = new Map<string, { count: number; until: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, entry] of buckets) if (entry.until <= now) buckets.delete(key);
    const key = req.ip ?? 'local';
    let bucket = buckets.get(key);
    if (!bucket && buckets.size < 1000) {
      bucket = { count: 0, until: now + 60000 }; buckets.set(key, bucket);
    }
    if (!bucket || bucket.count >= limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(((bucket?.until ?? now + 60000) - now) / 1000))));
      fail(res, 429, 'RATE_LIMIT_EXCEEDED', 'Quá nhiều yêu cầu, vui lòng thử lại sau.'); return;
    }
    bucket.count++;
    next();
  };
}

export const requireLoginJson: RequestHandler = (req, res, next) => {
  if (!req.is('application/json')) {
    fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Cần Content-Type application/json.'); return;
  }
  next();
};

export function authenticate(users: UserRepository, config: AuthConfig): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    const match = typeof header === 'string' && /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(header);
    if (!match) { fail(res, 401, 'TOKEN_INVALID', 'Token không hợp lệ.'); return; }
    let subject: string;
    let expiresAt: number;
    let sid: string | undefined;
    try {
      const claims = jwt.verify(match[1]!, config.jwtSecret, {
        algorithms: ['HS256'], issuer: config.jwtIssuer, audience: config.jwtAudience, maxAge: 3600
      });
      if (typeof claims === 'string' || !Number.isInteger(claims.exp) || !Number.isInteger(claims.iat)
          || typeof claims.sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(claims.sub)) {
        fail(res, 401, 'TOKEN_INVALID', 'Token không hợp lệ.'); return;
      }
      subject = claims.sub;
      expiresAt = claims.exp!;
      if (claims.sid !== undefined) {
        if (typeof claims.sid !== 'string' || !/^[0-9a-f-]{36}$/i.test(claims.sid)) { fail(res, 401, 'TOKEN_INVALID', 'Token không hợp lệ.'); return; }
        sid = claims.sid;
      }
    } catch (error) {
      const expired = error instanceof jwt.TokenExpiredError;
      fail(res, 401, expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID', expired ? 'Token đã hết hạn.' : 'Token không hợp lệ.');
      return;
    }
    if (!config.revocations) { fail(res, 503, 'SERVICE_UNAVAILABLE', 'Dịch vụ tạm thời không sẵn sàng.'); return; }
    try {
      if (await config.revocations.isRevoked(match[1]!)) { fail(res, 401, 'TOKEN_INVALID', 'Token không hợp lệ.'); return; }
      if (sid && (!config.sessions || !await config.sessions.isActive(sid, subject))) {
        fail(res, config.sessions ? 401 : 503, config.sessions ? 'TOKEN_INVALID' : 'SERVICE_UNAVAILABLE', 'Phiên đăng nhập không hợp lệ.'); return;
      }
    } catch { fail(res, 503, 'SERVICE_UNAVAILABLE', 'Dịch vụ tạm thời không sẵn sàng.'); return; }
    let user: AuthUser | null;
    try { user = await users.findById(subject); }
    catch { fail(res, 503, 'SERVICE_UNAVAILABLE', 'Dịch vụ tạm thời không sẵn sàng.'); return; }
    if (!user) { fail(res, 401, 'TOKEN_INVALID', 'Token không hợp lệ.'); return; }
    if (!user.is_active || !['STUDENT', 'LECTURER'].includes(user.role)) {
      fail(res, 403, 'ACCESS_DENIED', 'Không có quyền truy cập.'); return;
    }
    res.locals.user = user;
    res.locals.authToken = match[1]!;
    res.locals.tokenExpiresAt = expiresAt;
    res.locals.authSessionId = sid;
    next();
  };
}

export function requireRoles(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    const user: AuthUser | undefined = res.locals.user;
    if (!user) { fail(res, 401, 'TOKEN_INVALID', 'Cần đăng nhập.'); return; }
    if (!roles.includes(user.role)) { fail(res, 403, 'ACCESS_DENIED', 'Không có quyền truy cập.'); return; }
    next();
  };
}
