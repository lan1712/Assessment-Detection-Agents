import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

test('poc:join-secret tạo khóa riêng một lần, giữ env và không in secret', () => {
  const base = resolve(tmpdir());
  const sandbox = mkdtempSync(join(base, 'codentity-join-secret-test-'));
  try {
    mkdirSync(join(sandbox, 'scripts'));
    const script = join(sandbox, 'scripts/poc-join-secret.mjs');
    copyFileSync(resolve('scripts/poc-join-secret.mjs'), script);
    const file = join(sandbox, '.env');
    writeFileSync(file, 'APP_PROFILE=synthetic\nJWT_SECRET=synthetic-jwt-secret-only\n');
    const output = execFileSync(process.execPath, [script], { encoding: 'utf8' });
    const env = parseEnv(readFileSync(file, 'utf8'));
    assert.match(env.JOIN_CODE_SECRET!, /^[a-f0-9]{96}$/);
    assert.equal(env.JWT_SECRET, 'synthetic-jwt-secret-only');
    assert.equal(output.includes(env.JOIN_CODE_SECRET!), false);
    const before = readFileSync(file, 'utf8');
    execFileSync(process.execPath, [script], { stdio: 'pipe' });
    assert.equal(readFileSync(file, 'utf8'), before);
    for (const invalid of ['APP_PROFILE=production\n', 'APP_PROFILE=synthetic\nJOIN_CODE_SECRET=short\n']) {
      writeFileSync(file, invalid);
      assert.throws(() => execFileSync(process.execPath, [script], { stdio: 'pipe' }));
      assert.equal(readFileSync(file, 'utf8'), invalid);
    }
  } finally {
    if (dirname(resolve(sandbox)) !== base || !sandbox.startsWith(join(base, 'codentity-join-secret-test-'))) throw Error('Unsafe sandbox path');
    rmSync(sandbox, { recursive: true });
  }
});
