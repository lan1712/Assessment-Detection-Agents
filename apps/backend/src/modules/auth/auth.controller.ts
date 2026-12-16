import type { RequestHandler } from 'express';
import { fail } from '../../middleware/http.js';
import { publicUser } from './auth.js';
import type { AuthService } from './auth.service.js';
import { clearRefresh, readRefresh, setRefresh } from './auth.cookies.js';

export function createAuthController(service: AuthService) {
  const register: RequestHandler = async (req, res) => {
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 4 || Object.keys(body).some(key => !['username', 'password', 'display_name', 'student_code'].includes(key))
        || !('username' in body) || typeof body.username !== 'string' || !/^[A-Za-z0-9_.-]{3,80}$/.test(body.username)
        || !('password' in body) || typeof body.password !== 'string' || body.password.length < 12 || Buffer.byteLength(body.password, 'utf8') > 72
        || !('display_name' in body) || typeof body.display_name !== 'string' || !body.display_name.trim() || [...body.display_name].length > 160
        || !('student_code' in body) || typeof body.student_code !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(body.student_code)) {
      fail(res, 400, 'INVALID_REQUEST', 'Thông tin đăng ký không hợp lệ.'); return;
    }
    const result = await service.register({ username: body.username, password: body.password, display_name: body.display_name, student_code: body.student_code });
    if (!result.ok) {
      if (result.code === 'ACCOUNT_CONFLICT') fail(res, 409, result.code, 'Không thể đăng ký với thông tin này.');
      else fail(res, 503, result.code, 'Dịch vụ tạm thời không sẵn sàng.');
      return;
    }
    res.status(201).json({ success: true, data: result.data });
  };
  const logout: RequestHandler = async (_req, res) => {
    const revoked = await service.logout(res.locals.authToken, res.locals.tokenExpiresAt, res.locals.authSessionId);
    if (!revoked) { fail(res, 503, 'SERVICE_UNAVAILABLE', 'Không thể xác nhận đăng xuất, vui lòng thử lại.'); return; }
    clearRefresh(res);
    res.json({ success: true, data: { logged_out: true } });
  };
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
    if (result.refreshToken) setRefresh(res, result.refreshToken, result.refreshExpiresAt);
    res.json({ success: true, data: result.data });
  };
  const refresh: RequestHandler = async (req, res) => {
    if (Object.keys(req.query).length || (req.body !== undefined && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length))) { fail(res, 400, 'INVALID_REQUEST', 'Refresh không nhận dữ liệu hoặc query.'); return; }
    const result = await service.refresh(readRefresh(req) ?? '');
    if (!result.ok) {
      if (result.code === 'REFRESH_INVALID') clearRefresh(res);
      fail(res, result.code === 'SERVICE_UNAVAILABLE' ? 503 : 401, result.code, result.code === 'SERVICE_UNAVAILABLE' ? 'Dịch vụ tạm thời không sẵn sàng.' : 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.'); return;
    }
    setRefresh(res, result.refreshToken, result.refreshExpiresAt);
    res.json({ success: true, data: result.data });
  };
  const cookieLogout: RequestHandler = async (req, res) => {
    const result = await service.logoutSession(readRefresh(req) ?? '');
    if (!result.ok) {
      if (result.code === 'REFRESH_INVALID') clearRefresh(res);
      fail(res, result.code === 'SERVICE_UNAVAILABLE' ? 503 : 401, result.code, 'Chưa xác nhận được đăng xuất.'); return;
    }
    clearRefresh(res);
    res.json({ success: true, data: { logged_out: true } });
  };
  const me: RequestHandler = (_req, res) => {
    res.json({ success: true, data: publicUser(res.locals.user) });
  };
  return { login, me, register, logout, refresh, cookieLogout };
}
