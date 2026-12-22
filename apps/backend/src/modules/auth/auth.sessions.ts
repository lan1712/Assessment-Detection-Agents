import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type Redis from 'ioredis';

export interface RefreshSessions {
  create(sid: string, userId: string, hash: string, expiresAt: number): Promise<void>;
  lookup(sid: string, hash: string): Promise<{ userId: string; expiresAt: number } | null>;
  rotate(sid: string, previousHash: string, nextHash: string): Promise<boolean>;
  revoke(sid: string, hash?: string): Promise<boolean>;
  isActive(sid: string, userId: string): Promise<boolean>;
}
export const refreshHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const newRefreshToken = (sid: string = randomUUID()) => `${sid}.${randomBytes(32).toString('base64url')}`;
export function refreshIdentity(token: string | undefined) {
  const match = token && /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[A-Za-z0-9_-]{43}$/.exec(token);
  return match ? { sid: match[1]!, hash: refreshHash(token!) } : null;
}

// Single Redis key per family. Lua performs compare/rotate/replay-revoke atomically.
// Only hashes are stored; absolute expiry is never extended by refresh.
const live = `local exp=tonumber(redis.call('HGET',KEYS[1],'expires_at') or '0')
local now=tonumber(redis.call('TIME')[1])
if exp<=now or redis.call('HGET',KEYS[1],'revoked')=='1' then return nil end
`;
const check = `local current=redis.call('HGET',KEYS[1],'current_hash')
if current~=ARGV[1] then
 if redis.call('HEXISTS',KEYS[1],'used:'..ARGV[1])==1 then redis.call('HSET',KEYS[1],'revoked','1') end
 return nil
end
`;
export function redisSessions(redis: Redis, prefix = 'codentity:auth:poc:refresh:'): RefreshSessions {
  const key = (sid: string) => prefix + sid;
  return {
    async create(sid, userId, hash, expiresAt) {
      const result = await redis.eval(`if redis.call('EXISTS',KEYS[1])==1 then return 0 end
redis.call('HSET',KEYS[1],'user_id',ARGV[1],'current_hash',ARGV[2],'expires_at',ARGV[3],'revoked','0')
redis.call('EXPIREAT',KEYS[1],ARGV[3]); return 1`, 1, key(sid), userId, hash, expiresAt);
      if (result !== 1) throw new Error('Session creation unavailable');
    },
    async lookup(sid, hash) {
      const row = await redis.eval(live + check + `return {redis.call('HGET',KEYS[1],'user_id'),tostring(exp)}`, 1, key(sid), hash) as string[] | null;
      return row ? { userId: row[0]!, expiresAt: Number(row[1]) } : null;
    },
    async rotate(sid, oldHash, nextHash) {
      return await redis.eval(live + check + `redis.call('HSET',KEYS[1],'used:'..ARGV[1],'1','current_hash',ARGV[2]); return 1`, 1, key(sid), oldHash, nextHash) === 1;
    },
    async revoke(sid, hash) {
      return await redis.eval(live + `if ARGV[1]~='' and redis.call('HGET',KEYS[1],'current_hash')~=ARGV[1] and redis.call('HEXISTS',KEYS[1],'used:'..ARGV[1])==0 then return 0 end
redis.call('HSET',KEYS[1],'revoked','1'); return 1`, 1, key(sid), hash ?? '') === 1;
    },
    async isActive(sid, userId) {
      return await redis.eval(live + `if redis.call('HGET',KEYS[1],'user_id')==ARGV[1] then return 1 else return 0 end`, 1, key(sid), userId) === 1;
    }
  };
}
