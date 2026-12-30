import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('Auth API adapter', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://mock.invalid') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { loginWithApi, registerWithApi, logoutWithApi } = await vite.ssrLoadModule('/src/features/auth/auth.api.ts')

  for (const role of ['STUDENT', 'LECTURER']) {
    await t.test(role, async context => {
      const profile = { id: 'demo', username: 'demo', display_name: 'Demo User', role }
      const request = context.mock.method(globalThis, 'fetch', async (url, options) => {
        if (url === 'https://mock.invalid/api/v1/auth/login') {
          assert.equal(options.method, 'POST')
          return Response.json({ success: true, data: { access_token: 'mock-token', token_type: 'Bearer' } })
        }
        assert.equal(url, 'https://mock.invalid/api/v1/auth/me')
        assert.equal(options.headers.get('Authorization'), 'Bearer mock-token')
        return Response.json({ success: true, data: profile })
      })
      const session = await loginWithApi('demo', 'synthetic')
      assert.equal(request.mock.callCount(), 2)
      assert.deepEqual(session, {
        accessToken: 'mock-token',
        user: { id: 'demo', username: 'demo', displayName: 'Demo User', role: role.toLowerCase() },
      })
    })
  }

  await t.test('registers a student using the backend DTO envelope', async context => {
    const request = context.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, 'https://mock.invalid/api/v1/auth/register')
      assert.equal(options.method, 'POST')
      assert.deepEqual(JSON.parse(options.body), {
        username: 'new_student', password: 'synthetic-password-123', display_name: 'Synthetic Student', student_code: 'SYN-NEW',
      })
      return Response.json({ success: true, data: { id: 'demo-new', username: 'new_student', display_name: 'Synthetic Student', role: 'STUDENT', student_code: 'SYN-NEW' } }, { status: 201 })
    })
    const user = await registerWithApi({ username: 'new_student', password: 'synthetic-password-123', display_name: 'Synthetic Student', student_code: 'SYN-NEW' })
    assert.equal(request.mock.callCount(), 1)
    assert.deepEqual(user, { id: 'demo-new', username: 'new_student', displayName: 'Synthetic Student', role: 'student', studentCode: 'SYN-NEW' })
  })

  await t.test('revokes the current bearer token on logout', async context => {
    const request = context.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, 'https://mock.invalid/api/v1/auth/logout')
      assert.equal(options.method, 'POST')
      assert.equal(options.headers.get('Authorization'), 'Bearer mock-token')
      return Response.json({ success: true, data: { logged_out: true } })
    })
    await logoutWithApi('mock-token')
    assert.equal(request.mock.callCount(), 1)
  })

  await t.test('rejects a missing token before requesting the profile', async context => {
    const request = context.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data: {} }))
    await assert.rejects(loginWithApi('demo', 'synthetic'), /access token/)
    assert.equal(request.mock.callCount(), 1)
  })

  await t.test('rejects an unsupported role from the profile', async context => {
    context.mock.method(globalThis, 'fetch', async url => Response.json({
      success: true,
      data: url.endsWith('/login') ? { access_token: 'mock-token' } : { id: 'demo', username: 'demo', role: 'ADMIN' },
    }))
    await assert.rejects(loginWithApi('demo', 'synthetic'), /Unsupported account role/)
  })

  await t.test('reads the backend error code and message', async context => {
    const error = { code: 'INVALID_CREDENTIALS', message: 'Thông tin đăng nhập không hợp lệ.' }
    context.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, error }, { status: 401 }))
    await assert.rejects(loginWithApi('demo', 'synthetic'), { status: 401, ...error })
  })
})
