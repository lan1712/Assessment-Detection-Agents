import { execFileSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const container = 'codentity-auth-redis', volume = 'codentity-auth-redis-data';
const docker = (...args) => execFileSync('docker', args, { cwd: backend, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
try {
  const envFile = resolve(backend, '.env');
  const env = parseEnv(readFileSync(envFile, 'utf8'));
  if (env.APP_PROFILE !== 'synthetic') throw new Error('Profile');
  const names = docker('ps', '-a', '--format', '{{.Names}}').split(/\r?\n/);
  if (names.includes(container) && !env.REDIS_URL) throw new Error('Missing existing credentials');
  let redisUrl = env.REDIS_URL;
  if (!redisUrl) { redisUrl = `redis://:${randomBytes(24).toString('hex')}@127.0.0.1:6380/0`; appendFileSync(envFile, '\nREDIS_URL=' + redisUrl + '\n'); }
  const url = new URL(redisUrl);
  if (url.protocol !== 'redis:' || url.hostname !== '127.0.0.1' || url.port !== '6380' || url.pathname !== '/0' || url.password.length < 32) throw new Error('Redis profile');
  if (names.includes(container)) {
    const info = JSON.parse(docker('inspect', container))[0];
    const binding = info.HostConfig.PortBindings?.['6379/tcp']?.[0];
    if (info.Config.Labels?.['codex.purpose'] !== 'w23-auth-revocations' || binding?.HostIp !== '127.0.0.1' || binding?.HostPort !== '6380'
        || !info.Mounts.some(m => m.Name === volume && m.Destination === '/data') || info.Mounts.some(m => m.Type === 'bind')) throw new Error('Unverified container');
    docker('start', container);
  } else {
    if (docker('volume', 'ls', '--format', '{{.Name}}').split(/\r?\n/).includes(volume)) throw new Error('Unverified volume');
    docker('pull', 'redis:7.4-alpine');
    const image = docker('image', 'inspect', 'redis:7.4-alpine', '--format', '{{index .RepoDigests 0}}');
    docker('volume', 'create', '--label', 'codex.purpose=w23-auth-revocations', volume);
    docker('run', '-d', '--name', container, '--label', 'codex.purpose=w23-auth-revocations', '--memory', '128m', '--cpus', '1', '-p', '127.0.0.1:6380:6379', '--mount', `source=${volume},target=/data`, image,
      'redis-server', '--appendonly', 'yes', '--appendfsync', 'always', '--maxmemory', '64mb', '--maxmemory-policy', 'noeviction', '--requirepass', decodeURIComponent(url.password));
    console.log('Redis image đã pin khi chạy: ' + image);
  }
  let ready = false;
  for (let i = 0; i < 20; i++) {
    try { if (docker('exec', '-e', `REDISCLI_AUTH=${decodeURIComponent(url.password)}`, container, 'redis-cli', 'PING') === 'PONG') { ready = true; break; } } catch { /* startup */ }
    await new Promise(r => setTimeout(r, 500));
  }
  if (!ready) throw new Error('Not ready');
  console.log('Redis auth local 6380 sẵn sàng; AOF/volume + TTL, noeviction. REDIS_URL chỉ ở .env local.');
} catch { console.error('Không thể setup Redis PoC. Kiểm tra Docker, cổng 6380 và .env; không dùng kho RAM hoặc Redis khác làm fallback.'); process.exitCode = 1; }
