import { createHash } from 'node:crypto';
import type Redis from 'ioredis';
import type { TokenRevocations } from './auth.js';

export function redisRevocations(redis: Redis): TokenRevocations {
  const key = (token: string) => 'codentity:auth:poc:revoked:' + createHash('sha256').update(token).digest('hex');
  return {
    async isRevoked(token) { return await redis.exists(key(token)) === 1; },
    async revoke(token, expiresAt) {
      const ttl = Math.ceil(expiresAt - Date.now() / 1000);
      if (ttl > 0) await redis.set(key(token), '1', 'EX', ttl);
    }
  };
}
