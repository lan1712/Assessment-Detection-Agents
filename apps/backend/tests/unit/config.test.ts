import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as auth from '../../src/config/env.js';

test('config fail-closed: chỉ synthetic/local, cần secret và URL DB',()=>{
  assert.equal(typeof auth.loadConfig,'function','Còn thiếu kiểm tra cấu hình fail-closed');
  const env={APP_PROFILE:'synthetic',DATABASE_URL:'mysql://poc:test@127.0.0.1:3308/w23_auth_poc',JWT_SECRET:'synthetic-only-secret-01234567890123456789',JOIN_CODE_SECRET:'synthetic-join-only-secret-0123456789012345',JWT_ISSUER:'codentity-auth-poc',JWT_AUDIENCE:'codentity-local',REDIS_URL:'redis://:synthetic-only-password-0123456789012345@127.0.0.1:6380/0'};
  const loaded=auth.loadConfig(env);
  assert.equal(loaded.port,3000);
  assert.throws(()=>auth.loadConfig({...env,REDIS_URL:'redis://remote-host:6379'}));
  for(const patch of [{APP_PROFILE:'production'},{JWT_SECRET:''},{JWT_SECRET:'short'},{DATABASE_URL:''},{DATABASE_URL:'mysql://poc:test@other-host/w23_auth_poc'},{DATABASE_URL:'mysql://poc:test@127.0.0.1:3308/real_db'},{JWT_ISSUER:''},{JWT_AUDIENCE:''},{PORT:'NaN'},{PORT:'0'}]){
    assert.throws(()=>auth.loadConfig({...env,...patch}));
  }
});

test('Join Code có secret riêng, không dùng JWT_SECRET làm khóa lưu mã', () => {
  const env = { APP_PROFILE: 'synthetic', DATABASE_URL: 'mysql://poc:test@127.0.0.1:3308/w23_auth_poc', JWT_SECRET: 'synthetic-only-secret-01234567890123456789', JWT_ISSUER: 'tests', JWT_AUDIENCE: 'tests', REDIS_URL: 'redis://:synthetic-only-password-0123456789012345@127.0.0.1:6380/0', JOIN_CODE_SECRET: 'synthetic-join-only-secret-0123456789012345' };
  const loaded = auth.loadConfig(env) as unknown as { joinCodeSecret?: string };
  assert.equal(loaded.joinCodeSecret, env.JOIN_CODE_SECRET);
  assert.throws(() => auth.loadConfig({ ...env, JOIN_CODE_SECRET: '' }));
  assert.throws(() => auth.loadConfig({ ...env, JOIN_CODE_SECRET: env.JWT_SECRET }));
});

test('Refresh config: TTL hữu hạn, Origin exact loopback; không wildcard/remote', () => {
  const env = { APP_PROFILE: 'synthetic', DATABASE_URL: 'mysql://poc:test@127.0.0.1:3308/w23_auth_poc', JWT_SECRET: 'synthetic-only-secret-01234567890123456789', JWT_ISSUER: 'tests', JWT_AUDIENCE: 'tests', REDIS_URL: 'redis://:synthetic-only-password-0123456789012345@127.0.0.1:6380/0', JOIN_CODE_SECRET: 'synthetic-join-only-secret-0123456789012345' };
  const defaults = auth.loadConfig(env); assert.equal(defaults.refreshTtlSeconds, 604800);
  assert.deepEqual(auth.loadConfig({ ...env, AUTH_TRUSTED_ORIGINS: 'http://127.0.0.1:5175', REFRESH_TOKEN_TTL_SECONDS: '3600' }).trustedOrigins, ['http://127.0.0.1:5175']);
  for (const value of ['0', 'NaN', '604801', '60.5']) assert.throws(() => auth.loadConfig({ ...env, REFRESH_TOKEN_TTL_SECONDS: value }));
  for (const value of ['*', 'https://remote.invalid', 'http://localhost:5173/path', 'http://user:pass@localhost:5173', 'null', '']) assert.throws(() => auth.loadConfig({ ...env, AUTH_TRUSTED_ORIGINS: value }));
});
