import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';

test('Refresh HTTP — synthetic users, mock session boundary', async t => {
  const user = { id: '00000000-0000-4000-8000-000000000181', username: 'refresh_student', display_name: 'Synthetic', role: 'STUDENT' as const, student_code: 'SYN', is_active: true, password_hash: await bcrypt.hash('synthetic-refresh-123', 4) };
  const rows = new Map<string, { userId: string; current: string; used: Set<string>; expiresAt: number; revoked: boolean }>();
  let down = false;
  const get = (sid: string) => { if (down) throw Error('PRIVATE_REDIS'); const r = rows.get(sid); return r && !r.revoked && r.expiresAt > Date.now() / 1000 ? r : undefined; };
  const sessions = {
    async create(sid: string, userId: string, hash: string, expiresAt: number) { if (down) throw Error('PRIVATE_REDIS'); rows.set(sid, { userId, current: hash, used: new Set(), expiresAt, revoked: false }); },
    async lookup(sid: string, hash: string) { const r = get(sid); if (!r) return null; if (r.used.has(hash)) { r.revoked = true; return null; } return r.current === hash ? { userId: r.userId, expiresAt: r.expiresAt } : null; },
    async rotate(sid: string, old: string, next: string) { const r = get(sid); if (!r) return false; if (r.used.has(old)) r.revoked = true; if (r.current !== old || r.revoked) return false; r.used.add(old); r.current = next; return true; },
    async revoke(sid: string, hash?: string) { const r = get(sid); if (!r || (hash && r.current !== hash && !r.used.has(hash))) return false; r.revoked = true; return true; },
    async isActive(sid: string, uid: string) { return get(sid)?.userId === uid; }
  };
  const revoked = new Set<string>();
  const config = { jwtSecret: 'synthetic-refresh-only-01234567890123456789', jwtIssuer: 'tests', jwtAudience: 'tests', sessions, revocations: { async isRevoked(token: string) { return revoked.has(token); }, async revoke(token: string) { revoked.add(token); } } };
  const server = createApp({ async findById(id) { return id === user.id ? user : null; }, async findByUsername(name) { return name === user.username ? user : null; } }, config).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r)); t.after(() => { server.closeAllConnections(); server.close(); }); const a = server.address(); assert.ok(a && typeof a !== 'string'); const base = `http://127.0.0.1:${a.port}/api/v1/auth`;
  const login = () => fetch(base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user.username, password: 'synthetic-refresh-123' }) });
  const cookie = (r: Response) => r.headers.get('set-cookie')?.split(';')[0] ?? '';
  const refresh = (c: string, extra: Record<string, string> = {}) => fetch(base + '/refresh', { method: 'POST', headers: { Cookie: c, 'X-Auth-Request': '1', ...extra } });
  const me = (token: string) => fetch(base + '/me', { headers: { Authorization: 'Bearer ' + token } });
  await t.test('login sets HttpOnly Strict scoped cookie; refresh token never appears in JSON', async () => {
    const r = await login(), b = await r.json(); assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie') ?? '', /HttpOnly/); assert.match(r.headers.get('set-cookie') ?? '', /SameSite=Strict/); assert.match(r.headers.get('set-cookie') ?? '', /Path=\/api\/v1\/auth/); assert.ok(cookie(r).startsWith('codentity_refresh=')); assert.equal(b.data.expires_in, 3600); assert.equal('refresh_token' in b.data, false); assert.equal((await me(b.data.access_token)).status, 200);
  });
  await t.test('refresh without Bearer rotates cookie and issues access token with same session', async () => {
    const first = await login(), b = await first.json(); const r = await refresh(cookie(first)); assert.equal(r.status, 200); const next = await r.json(); assert.notEqual(cookie(r), cookie(first)); assert.notEqual(next.data.access_token, b.data.access_token); assert.equal((jwt.decode(next.data.access_token) as jwt.JwtPayload).sid, (jwt.decode(b.data.access_token) as jwt.JwtPayload).sid); assert.equal((await me(next.data.access_token)).status, 200);
  });
  await t.test('reusing an old refresh revokes its family, including already-issued access', async () => {
    const first = await login(); const next = await refresh(cookie(first)); const token = (await next.json()).data?.access_token; assert.equal((await refresh(cookie(first))).status, 401); assert.equal((await refresh(cookie(next))).status, 401); assert.equal((await me(token)).status, 401);
  });
  await t.test('cookie logout works without access, revokes family, preserves another login', async () => {
    const first = await login(), b = await first.json(), second = await login(), other = await second.json(); const r = await fetch(base + '/logout', { method: 'POST', headers: { Cookie: cookie(first), 'X-Auth-Request': '1' } }); assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie') ?? '', /Expires=Thu, 01 Jan 1970/); assert.equal((await refresh(cookie(first))).status, 401); assert.equal((await me(b.data.access_token)).status, 401); assert.equal((await me(other.data.access_token)).status, 200);
  });
  await t.test('expired access does not block refresh or cookie logout', async () => {
    const first = await login(), b = await first.json(); const claims = jwt.decode(b.data.access_token) as jwt.JwtPayload; const expired = jwt.sign({ sid: claims.sid, iat: Math.floor(Date.now() / 1000) - 4000 }, config.jwtSecret, { subject: user.id, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: 3600 }); assert.equal((await me(expired)).status, 401); const r = await refresh(cookie(first)); assert.equal(r.status, 200); assert.equal((await fetch(base + '/logout', { method: 'POST', headers: { Cookie: cookie(r), Authorization: 'Bearer ' + expired, 'X-Auth-Request': '1' } })).status, 200);
  });
  await t.test('CSRF: custom header required, foreign Origin rejected, login foreign origin rejected', async () => {
    const first = await login(); assert.equal((await fetch(base + '/refresh', { method: 'POST', headers: { Cookie: cookie(first) } })).status, 403); assert.equal((await refresh(cookie(first), { Origin: 'https://evil.invalid' })).status, 403); assert.equal((await fetch(base + '/login', { method: 'POST', headers: { Origin: 'https://evil.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user.username, password: 'synthetic-refresh-123' }) })).status, 403); assert.equal((await refresh(cookie(first), { Origin: 'http://localhost:5173' })).status, 200);
  });
  await t.test('missing/malformed/duplicate cookie and expired session rejected', async () => {
    for (const c of ['', 'codentity_refresh=invalid', 'codentity_refresh=invalid; codentity_refresh=other']) assert.equal((await refresh(c)).status, 401); const first = await login(); const claims = jwt.decode((await first.json()).data.access_token) as jwt.JwtPayload; const row = rows.get(claims.sid)!; row.expiresAt = 0; assert.equal((await refresh(cookie(first))).status, 401);
  });
  await t.test('disabled user cannot refresh; Redis failure is 503, does not clear cookie or leak', async () => {
    const first = await login(); user.is_active = false; assert.equal((await refresh(cookie(first))).status, 401); user.is_active = true;
    const next = await login(); down = true; try { const r = await refresh(cookie(next)); assert.equal(r.status, 503); assert.equal(r.headers.get('set-cookie'), null); assert.doesNotMatch(JSON.stringify(await r.json()), /PRIVATE_REDIS/); assert.equal((await login()).status, 503); } finally { down = false; }
  });
});
