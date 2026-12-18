import type { Request, Response, RequestHandler } from 'express';
import type { AuthConfig } from './auth.js';
import { fail } from '../../middleware/http.js';

const name = 'codentity_refresh';
const options = { httpOnly: true, sameSite: 'strict' as const, path: '/api/v1/auth', secure: false }; // Loopback HTTP synthetic profile only.
export function readRefresh(req: Request): string | undefined {
  const values = (req.headers.cookie ?? '').split(';').map(c => c.trim()).filter(c => c.startsWith(name + '='));
  return values.length === 1 ? values[0]!.slice(name.length + 1) : undefined;
}
export const hasRefresh = (req: Request) => (req.headers.cookie ?? '').split(';').some(c => c.trim().startsWith(name + '='));
export const clearRefresh = (res: Response) => res.clearCookie(name, options);
export function setRefresh(res: Response, token: string, expiresAt: number) {
  res.cookie(name, token, { ...options, maxAge: Math.max(0, expiresAt * 1000 - Date.now()) });
}
export function authOrigin(config: AuthConfig, customHeader = false): RequestHandler {
  const allowed = config.trustedOrigins ?? ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://localhost:3000'];
  return (req, res, next) => {
    if ((customHeader && req.get('X-Auth-Request') !== '1') || (req.headers.origin !== undefined && !allowed.includes(req.headers.origin)) || req.get('Sec-Fetch-Site') === 'cross-site') {
      fail(res, 403, 'ORIGIN_DENIED', 'Nguồn yêu cầu xác thực không hợp lệ.'); return;
    }
    next();
  };
}
