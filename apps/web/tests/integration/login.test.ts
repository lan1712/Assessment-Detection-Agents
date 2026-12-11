import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import bcrypt from 'bcryptjs'

import { createApp } from '../../../backend/src/app.ts'
import { previewRole } from '../../src/features/auth/mockLogin.ts'

test('web login reader consumes local backend success and error envelopes', async () => {
  const password = randomUUID()
  const user = { id: randomUUID(), username: 'fixture-user', display_name: 'Fixture Lecturer',
    role: 'LECTURER' as const, student_code: null, is_active: true,
    password_hash: await bcrypt.hash(password, 4) }
  const app = createApp({ findByUsername: async name => name === user.username ? user : null,
    findById: async id => id === user.id ? user : null }, {
    jwtSecret: randomUUID(), jwtIssuer: 'fixture', jwtAudience: 'fixture',
  })
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const login = (value: string) => fetch(`http://127.0.0.1:${address.port}/api/v1/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: user.username, password: value }),
    })
    const success = await login(password)
    assert.equal(success.status, 200)
    assert.equal(await previewRole(success), 'LECTURER')
    const denied = await login('wrong-fixture-input')
    assert.equal(denied.status, 401)
    await assert.rejects(previewRole(denied), /refused/)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})
