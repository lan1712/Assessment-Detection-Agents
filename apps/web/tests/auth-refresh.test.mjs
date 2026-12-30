import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('Refresh session — synthetic HTTP boundary', async t => {
  const vite = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') }, server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => vite.close())
  const auth = await vite.ssrLoadModule('/src/features/auth/auth.api.ts')
  const client = await vite.ssrLoadModule('/src/shared/api/client.ts')
  const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
  const profile = { id: 'synthetic', username: 'student', display_name: 'Synthetic', role: 'STUDENT' }
  const expired = token => Response.json({ error: { code: token ?? 'TOKEN_EXPIRED', message: 'Expired' } }, { status: 401 })

  await t.test('profile keeps optional account fields from login and rotation without another read', async context => {
    const calls = []
    let user = { ...profile, student_code: 'DEMO024', email: 'demo@example.com' }
    context.mock.method(globalThis, 'fetch', async url => {
      calls.push(url)
      const data = url.endsWith('/me') ? user : { access_token: 'synthetic-token', user }
      return Response.json({ success: true, data })
    })
    const session = await auth.loginWithApi('student', 'synthetic')
    assert.equal(session.user.studentCode, 'DEMO024')
    assert.equal(session.user.email, 'demo@example.com')
    user = { ...profile, student_code: 'DEMO025', email: null }
    const next = await auth.refreshSession(session.user)
    assert.equal(next.user.studentCode, 'DEMO025')
    assert.equal(next.user.email, undefined)
    user = { ...profile, role: 'LECTURER', student_code: 'hidden' }
    assert.equal((await auth.loginWithApi('lecturer', 'synthetic')).user.studentCode, undefined)
    assert.deepEqual(calls.map(url => url.split('/').pop()), ['login', 'me', 'refresh', 'login', 'me'])
  })

  function bind(handler) {
    return client.onSessionExpired(handler.getToken(), handler.expired,
      async () => ({ accessToken: await handler.refresh() }), handler.expiresAt)
  }
  const read = path => client.apiRequest(path, { token: 'old' })
  await t.test('parallel restores share one cookie rotation and check identity', async context => {
    const calls = []
    context.mock.method(globalThis, 'fetch', async (url, options) => {
      calls.push(url)
      assert.equal(options.credentials, 'same-origin')
      assert.equal(options.method, 'POST')
      assert.equal(options.headers.get('X-Auth-Request'), '1')
      assert.equal(options.headers.has('Authorization'), false)
      return Response.json({ success: true, data: { access_token: 'restored', user: profile } })
    })
    const user = { id: profile.id, role: 'student' }
    const results = await Promise.all([auth.refreshSession(user), auth.refreshSession(user)])
    assert.equal(results[0].accessToken, 'restored')
    assert.equal(results[1].user.role, 'student')
    assert.deepEqual(calls, ['/api/v1/auth/refresh'])
  })
  await t.test('login includes credentials; logout sends cookie header and awaits server confirmation', async context => {
    context.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(options.credentials, 'same-origin')
      if (url.endsWith('/login')) return Response.json({ success: true, data: { access_token: 'token' } })
      if (url.endsWith('/me')) return Response.json({ success: true, data: profile })
      assert.equal(options.headers.get('X-Auth-Request'), '1'); return Response.json({ success: true, data: { logged_out: true } })
    })
    await auth.loginWithApi('synthetic', 'synthetic-only'); await auth.logoutWithApi('token')
  })
  await t.test('parallel expired reads share one refresh then retry once with new access token', async context => {
    let renewals = 0, requests = 0
    const cleanup = bind({ getToken: () => 'old', async refresh() { renewals++; await new Promise(r => setTimeout(r, 5)); return 'new' }, expired() {} })
    try {
      context.mock.method(globalThis, 'fetch', async (_url, options) => { requests++; return options.headers.get('Authorization') === 'Bearer new' ? Response.json({ ok: true }) : expired() })
      await Promise.all([read('/protected'), read('/protected')]); assert.equal(renewals, 1); assert.equal(requests, 4)
    } finally { cleanup() }
  })
  await t.test('known-expired JWT refreshes before dispatching a multipart mutation exactly once', async context => {
    const old = 'header.' + Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url') + '.signature'
    let renewals = 0
    const cleanup = bind({ getToken: () => old, expiresAt: 1, async refresh() { renewals++; return 'fresh' }, expired() {} })
    try {
      const body = new FormData(); body.set('file', new File(['# synthetic'], 'main.py'))
      const requests = context.mock.method(globalThis, 'fetch', async (_url, options) => { assert.equal(options.headers.get('Authorization'), 'Bearer fresh'); assert.equal(options.headers.has('Content-Type'), false); assert.equal(options.body, body); return Response.json({ ok: true }) })
      await client.apiRequest('/submit', { method: 'POST', body, token: old }); assert.equal(renewals, 1); assert.equal(requests.mock.callCount(), 1)
    } finally { cleanup() }
  })
  await t.test('late 401 reuses the token already refreshed by another request', async context => {
    let current = 'old', renewals = 0, release
    const barrier = new Promise(resolve => { release = resolve })
    const cleanup = bind({ getToken: () => current, async refresh() { renewals++; current = 'new'; return current }, expired() {} })
    try {
      context.mock.method(globalThis, 'fetch', async (url, options) => {
        if (options.headers.get('Authorization') === 'Bearer new') return Response.json({ ok: true })
        if (url === '/slow') await barrier
        return expired()
      })
      const slow = read('/slow'); await read('/fast'); release(); await slow; assert.equal(renewals, 1)
    } finally { cleanup() }
  })
  await t.test('revoked access token ends session without refreshing', async context => {
    let renewals = 0, ended = 0
    const cleanup = bind({ getToken: () => 'old', async refresh() { renewals++; return 'new' }, expired() { ended++ } })
    try { context.mock.method(globalThis, 'fetch', async () => expired('TOKEN_INVALID')); await assert.rejects(read('/protected')); assert.equal(renewals, 0); assert.equal(ended, 1) } finally { cleanup() }
  })
  await t.test('a dispatched mutation is not replayed after 401; next action can use refreshed state', async context => {
    let renewals = 0
    const cleanup = bind({ getToken: () => 'old', async refresh() { renewals++; return 'fresh' }, expired() {} })
    try { const requests = context.mock.method(globalThis, 'fetch', async () => expired()); await assert.rejects(client.apiRequest('/submit', { method: 'POST', token: 'old', body: { synthetic: true } })); assert.equal(requests.mock.callCount(), 1); assert.equal(renewals, 1) } finally { cleanup() }
  })
  await t.test('revoked token and failed refresh end session; no infinite loop', async context => {
    let renewals = 0, ended = 0
    const cleanup = bind({ getToken: () => 'old', async refresh() { renewals++; throw new ApiError('Expired', 401, 'REFRESH_INVALID') }, expired() { ended++ } })
    try { context.mock.method(globalThis, 'fetch', async () => expired()); await assert.rejects(read('/protected')); assert.equal(renewals, 1); assert.equal(ended, 1) } finally { cleanup() }
  })
  await t.test('503 during refresh preserves local session and is not retried automatically', async context => {
    let ended = 0
    const cleanup = bind({ getToken: () => 'old', async refresh() { throw new ApiError('Unavailable', 503) }, expired() { ended++ } })
    try { context.mock.method(globalThis, 'fetch', async () => expired()); await assert.rejects(read('/protected'), { code: 'REFRESH_UNAVAILABLE' }); assert.equal(ended, 0) } finally { cleanup() }
  })
  await t.test('logout/new provider during refresh prevents an old request being replayed', async context => {
    let release; const barrier = new Promise(resolve => { release = resolve }); let started; const entered = new Promise(resolve => { started = resolve })
    const cleanup = bind({ getToken: () => 'old', async refresh() { started(); await barrier; return 'fresh' }, expired() {} })
    const requests = context.mock.method(globalThis, 'fetch', async () => expired())
    const pending = read('/protected'); await entered; cleanup(); release(); await assert.rejects(pending, { name: 'AbortError' }); assert.equal(requests.mock.callCount(), 1)
  })
  await t.test('logout 503 is surfaced instead of being called a successful logout', async context => {
    context.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: 'SERVICE_UNAVAILABLE' } }, { status: 503 }))
    context.after(client.onSessionExpired('token', () => {}))
    await assert.rejects(auth.logoutWithApi('token'), { status: 503 })
    await assert.rejects(client.apiRequest('/read', { token: 'token' }), { status: 503 })
  })
  await t.test('a late response from the previous account is discarded after account changes', async context => {
    const token = sub => 'header.' + Buffer.from(JSON.stringify({ sub, exp: 9999999999 })).toString('base64url') + '.signature'
    let current = token('student-a'), release, entered
    const waiting = new Promise(resolve => { entered = resolve }), barrier = new Promise(resolve => { release = resolve })
    const cleanup = bind({ getToken: () => current, async refresh() { throw Error('Must not refresh another account') }, expired() {} })
    try {
      const request = context.mock.method(globalThis, 'fetch', async () => { entered(); await barrier; return Response.json({ data: 'previous-account-only' }) })
      const pending = client.apiRequest('/protected', { token: current }); await waiting; cleanup(); release(); await assert.rejects(pending, { name: 'AbortError' }); assert.equal(request.mock.callCount(), 1)
    } finally { cleanup() }
  })
})
