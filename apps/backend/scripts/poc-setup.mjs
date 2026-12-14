import { execFileSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createRequire } from 'node:module';

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const container = 'codentity-auth-mysql';
const volume = 'codentity-auth-mysql-data';
const image = 'mysql@sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378';
let stage = 'đọc input';
const run = (program, args, extra = {}) => execFileSync(program, args, {
  cwd: backend, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...extra
}).trim();
const docker = (...args) => run('docker', args);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

try {
  const prismaDir = join(backend, 'prisma');
  const schema = readFileSync(join(prismaDir, 'schema.prisma'));
  const sql = readFileSync(join(prismaDir, 'schema_bootstrap_REVIEW.sql'));
  const hashes = { schema: sha(schema), sql: sha(sql) };

  // Legacy commands may verify their Lite Pack against the tracked pair.
  const sourceIndex = process.argv.indexOf('--source-dir');
  const sourceDir = sourceIndex >= 0 ? process.argv[sourceIndex + 1] : process.env.POC_SCHEMA_DIR;
  if (sourceIndex >= 0 && !sourceDir) throw new Error('Thiếu --source-dir.');
  if (sourceDir) {
    stage = 'đối chiếu bản ngoài với apps/backend/prisma';
    if (!schema.equals(readFileSync(join(sourceDir, 'schema.prisma')))
        || !sql.equals(readFileSync(join(sourceDir, 'schema_bootstrap_REVIEW.sql')))) {
      throw new Error('Bản ngoài khác file trong repo.');
    }
  }

  const envPath = join(backend, '.env');
  const exists = existsSync(envPath);
  let env;
  if (exists) env = parseEnv(readFileSync(envPath, 'utf8'));
  else {
    const password = randomBytes(24).toString('hex');
    env = {
      APP_PROFILE: 'synthetic', DATABASE_URL: `mysql://auth_poc:${password}@127.0.0.1:3308/w23_auth_poc`,
      JWT_SECRET: randomBytes(48).toString('hex'), JWT_ISSUER: 'codentity-auth-poc', JWT_AUDIENCE: 'codentity-local',
      PORT: '3000', POC_SEED_PASSWORD: randomBytes(18).toString('hex'), POC_MYSQL_ROOT_PASSWORD: randomBytes(24).toString('hex')
    };
  }
  const url = new URL(env.DATABASE_URL);
  if (env.APP_PROFILE !== 'synthetic' || url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1'
      || url.port !== '3308' || url.pathname !== '/w23_auth_poc' || url.username !== 'auth_poc'
      || !url.password || !env.POC_MYSQL_ROOT_PASSWORD || !env.POC_SEED_PASSWORD || !env.JWT_SECRET) throw new Error('Env không đúng profile PoC.');

  stage = 'kiểm tra Docker';
  docker('version', '--format', '{{.Server.Version}}');
  const names = docker('ps', '-a', '--format', '{{.Names}}').split(/\r?\n/);
  const known = names.includes(container);
  if (known && !exists) throw new Error('Container tồn tại nhưng không có env local; không ghi đè.');
  if (known) {
    const inspect = JSON.parse(docker('inspect', container))[0];
    const binding = inspect.HostConfig.PortBindings?.['3306/tcp']?.[0];
    if (inspect.Config.Labels?.['codex.purpose'] !== 'w23-auth-poc' || binding?.HostIp !== '127.0.0.1'
        || binding?.HostPort !== '3308' || inspect.Mounts.some(m => m.Type === 'bind')
        || !inspect.Mounts.some(m => m.Name === volume && m.Destination === '/var/lib/mysql')) throw new Error('Container không đúng profile đã tạo.');
    docker('start', container);
  } else {
    const volumes = docker('volume', 'ls', '--format', '{{.Name}}').split(/\r?\n/);
    if (volumes.includes(volume)) throw new Error('Volume đã tồn tại; không dùng lại volume không xác minh.');
    if (!exists) writeFileSync(envPath, Object.entries(env).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    const images = docker('image', 'ls', '--digests', '--format', '{{.Repository}}@{{.Digest}}').split(/\r?\n/);
    if (!images.includes(image)) { stage = 'tải MySQL image'; docker('pull', image); }
    docker('volume', 'create', '--label', 'codex.purpose=w23-auth-poc', volume);
    stage = 'tạo container';
    docker('run', '-d', '--name', container, '--label', 'codex.purpose=w23-auth-poc', '--memory', '1g', '--cpus', '2',
      '-p', '127.0.0.1:3308:3306', '-e', `MYSQL_ROOT_PASSWORD=${env.POC_MYSQL_ROOT_PASSWORD}`,
      '-e', 'MYSQL_DATABASE=w23_auth_poc', '-e', 'MYSQL_USER=auth_poc', '-e', `MYSQL_PASSWORD=${decodeURIComponent(url.password)}`,
      '--mount', `source=${volume},target=/var/lib/mysql`, image);
  }
  const query = sqlText => run('docker', ['exec', '-i', '-e', `MYSQL_PWD=${env.POC_MYSQL_ROOT_PASSWORD}`, container,
    'mysql', '-uroot', '--default-character-set=utf8mb4', '-N', 'w23_auth_poc'], { input: sqlText });
  stage = 'đợi MySQL';
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    try { query('SELECT 1;'); ready = true; break; }
    catch { await new Promise(r => setTimeout(r, 1000)); }
  }
  if (!ready) throw new Error('MySQL chưa sẵn sàng.');
  stage = 'bootstrap DB rỗng';
  const count = Number(query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='w23_auth_poc';"));
  const markerPath = join(backend, '.env.poc-bootstrap.json');
  if (count === 0) {
    query(sql);
    const inventory = query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='w23_auth_poc'; SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema='w23_auth_poc' AND constraint_type='CHECK';");
    if (inventory.split(/\r?\n/).join(',') !== '20,39') throw new Error('Inventory không đúng candidate.');
    writeFileSync(markerPath, JSON.stringify(hashes) + '\n', { mode: 0o600 });
    console.log('Bootstrap thành công trên DB rỗng: 20 bảng, 39 CHECK.');
  } else {
    if (!existsSync(markerPath) || JSON.stringify(JSON.parse(readFileSync(markerPath, 'utf8'))) !== JSON.stringify(hashes)) throw new Error('DB có dữ liệu chưa xác minh; không bootstrap/reset.');
    console.log('DB PoC đã bootstrap cùng input; giữ dữ liệu hiện tại.');
  }
  stage = 'Prisma validate/generate';
  const prisma = require.resolve('prisma/build/index.js');
  for (const action of ['validate', 'generate']) {
    console.log(run(process.execPath, [prisma, action, '--schema', 'prisma/schema.prisma'], { env: { ...process.env, ...env } }));
  }
  console.log('Setup hoàn tất. Chạy npm run seed, sau đó npm run dev trong apps/backend. Credential chỉ ở apps/backend/.env.');
} catch {
  console.error(`Setup dừng tại bước: ${stage}. Kiểm tra input, Docker, cổng 3308 và .env local. Không tự reset hoặc chuyển sang DB khác.`);
  process.exitCode = 1;
}
