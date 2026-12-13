import type { AuthConfig } from '../modules/auth/auth.js';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig & { databaseUrl: string; redisUrl: string; port: number } {
  if (env.APP_PROFILE !== 'synthetic') throw new Error('PoC chỉ cho phép APP_PROFILE=synthetic.');
  const databaseUrl = env.DATABASE_URL ?? '';
  let url: URL;
  try { url = new URL(databaseUrl); } catch { throw new Error('Cần DATABASE_URL MySQL local hợp lệ.'); }
  if (url.protocol !== 'mysql:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.pathname !== '/w23_auth_poc' || url.port !== '3308') {
    throw new Error('PoC chỉ dùng DB local w23_auth_poc tại cổng 3308.');
  }
  const jwtSecret = env.JWT_SECRET ?? '';
  const jwtIssuer = env.JWT_ISSUER ?? '';
  const jwtAudience = env.JWT_AUDIENCE ?? '';
  if (Buffer.byteLength(jwtSecret) < 32 || !jwtIssuer.trim() || !jwtAudience.trim()) {
    throw new Error('Cần JWT_SECRET ít nhất 32 byte và JWT_ISSUER/JWT_AUDIENCE.');
  }
  const joinCodeSecret = env.JOIN_CODE_SECRET ?? '';
  if (Buffer.byteLength(joinCodeSecret) < 32 || joinCodeSecret === jwtSecret) throw new Error('Cần JOIN_CODE_SECRET riêng ít nhất 32 byte. Chạy npm run poc:join-secret.');
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT không hợp lệ.');
  let redis: URL;
  try { redis = new URL(env.REDIS_URL ?? ''); } catch { throw new Error('Cần REDIS_URL local để kiểm tra token đã logout.'); }
  if (redis.protocol !== 'redis:' || redis.hostname !== '127.0.0.1' || redis.port !== '6380' || redis.pathname !== '/0' || redis.password.length < 32) throw new Error('Redis PoC cần loopback cổng 6380, DB 0 và password mạnh.');
  return { databaseUrl, jwtSecret, jwtIssuer, jwtAudience, joinCodeSecret, port, redisUrl: redis.toString() };
}
