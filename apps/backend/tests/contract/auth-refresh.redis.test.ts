import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { redisSessions, refreshHash, newRefreshToken, refreshIdentity } from '../../src/modules/auth/auth.sessions.js';

test('Refresh Redis thật — chỉ key test riêng, không FLUSH/restart', { skip: process.env.RUN_REFRESH_REDIS !== '1' }, async t => {
  const url = new URL(process.env.REDIS_URL ?? ''); assert.ok(url.protocol === 'redis:' && url.hostname === '127.0.0.1' && url.port === '6380' && url.pathname === '/0');
  const redis = new Redis(url.toString(), { lazyConnect: true, maxRetriesPerRequest: 1 }); redis.on('error', () => {}); await redis.connect();
  const prefix = 'codentity:auth:test:refresh:' + randomUUID() + ':';
  const store = redisSessions(redis, prefix), keys: string[] = [];
  t.after(async () => { if (keys.length) await redis.del(...keys); await redis.quit(); });
  async function create(ttl = 300) { const token = newRefreshToken(), i = refreshIdentity(token)!; keys.push(prefix + i.sid); const expires = Math.floor(Date.now() / 1000) + ttl; await store.create(i.sid, 'synthetic-user', i.hash, expires); return { token, ...i, expires }; }
  await t.test('hash only, fixed absolute TTL, rotations survive a new store instance', async () => {
    const f = await create(); const row = await store.lookup(f.sid, f.hash); assert.equal(row?.userId, 'synthetic-user'); assert.equal(row?.expiresAt, f.expires);
    const next = refreshHash(newRefreshToken(f.sid)); assert.equal(await store.rotate(f.sid, f.hash, next), true); assert.ok(await redis.ttl(prefix + f.sid) <= 300); assert.equal((await redis.hgetall(prefix + f.sid)).expires_at, String(f.expires)); assert.equal(JSON.stringify(await redis.hgetall(prefix + f.sid)).includes(f.token), false); assert.ok(await redisSessions(redis, prefix).lookup(f.sid, next));
  });
  await t.test('replay of any spent token revokes the family; invented hash does not revoke', async () => {
    const f = await create(), h2 = refreshHash(newRefreshToken(f.sid)), h3 = refreshHash(newRefreshToken(f.sid)); assert.equal(await store.lookup(f.sid, 'invented'), null); assert.equal(await store.isActive(f.sid, 'synthetic-user'), true);
    assert.equal(await store.rotate(f.sid, f.hash, h2), true); assert.equal(await store.rotate(f.sid, h2, h3), true); assert.equal(await store.lookup(f.sid, f.hash), null); assert.equal(await store.isActive(f.sid, 'synthetic-user'), false); assert.equal(await store.lookup(f.sid, h3), null);
  });
  await t.test('two concurrent rotations have one winner and detect the replay', async () => {
    const f = await create(); const results = await Promise.all([store.rotate(f.sid, f.hash, refreshHash(newRefreshToken(f.sid))), store.rotate(f.sid, f.hash, refreshHash(newRefreshToken(f.sid)))]); assert.deepEqual(results.sort(), [false, true]); assert.equal(await store.isActive(f.sid, 'synthetic-user'), false);
  });
  await t.test('logout checks token hash, revokes family and keeps other sessions active', async () => {
    const f = await create(), other = await create(); assert.equal(await store.revoke(f.sid, 'invented'), false); assert.equal(await store.revoke(f.sid, f.hash), true); assert.equal(await store.isActive(f.sid, 'synthetic-user'), false); assert.equal(await store.isActive(other.sid, 'synthetic-user'), true);
  });
  await t.test('session expires even if access token would still be valid', async () => {
    const f = await create(1); await new Promise(r => setTimeout(r, 1200)); assert.equal(await store.lookup(f.sid, f.hash), null); assert.equal(await store.isActive(f.sid, 'synthetic-user'), false); assert.equal(await redis.exists(prefix + f.sid), 0);
  });
});
