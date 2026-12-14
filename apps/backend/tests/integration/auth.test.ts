import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';

test('POST login trả JWT cho tài khoản synthetic hợp lệ', async () => {
  const user = {
    id: '00000000-0000-4000-8000-000000000011', username: 'synthetic_student',
    display_name: 'Synthetic Student', role: 'STUDENT' as const, student_code: 'SYNTHETIC-011',
    is_active: true, password_hash: await bcrypt.hash('synthetic-test-only', 4)
  };
  const app = createApp({
    findByUsername: async name => name === user.username ? user : null,
    findById: async id => id === user.id ? user : null
  }, { jwtSecret: 'test-only-key-not-used-outside-tests-0123456789', jwtIssuer: 'synthetic-tests', jwtAudience: 'synthetic-tests' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'synthetic_student', password: 'synthetic-test-only' })
    });
    assert.equal(response.status, 200, 'API login còn thiếu trên scaffold');
    const result = await response.json();
    assert.equal(result.data.token_type, 'Bearer');
    assert.equal(result.data.expires_in, 3600);
    assert.equal(typeof result.data.access_token, 'string');
    assert.equal('password_hash' in result.data.user, false);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
