import type { RequestHandler } from 'express';
import { fail } from '../../middleware/http.js';
import { publicUser } from './auth.js';
import type { AuthService } from './auth.service.js';

export function createAuthController(service: AuthService) {
  const login: RequestHandler = async (req, res) => {
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 2 || !('username' in body) || !('password' in body)
        || typeof body.username !== 'string' || !body.username.length || body.username.length > 80
        || typeof body.password !== 'string' || !body.password.length || Buffer.byteLength(body.password, 'utf8') > 72) {
      fail(res, 400, 'INVALID_REQUEST', 'Username/password không hợp lệ.'); return;
    }
    const result = await service.login(body.username, body.password);
    if (!result.ok) {
      if (result.code === 'SERVICE_UNAVAILABLE') {
        fail(res, 503, result.code, 'Dịch vụ tạm thời không sẵn sàng.');
      } else {
        fail(res, 401, result.code, 'Thông tin đăng nhập không hợp lệ.');
      }
      return;
    }
    res.json({ success: true, data: result.data });
  };
  const me: RequestHandler = (_req, res) => {
    res.json({ success: true, data: publicUser(res.locals.user) });
  };
  return { login, me };
}
