import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => vite.close())

test('TV5 v2 is opt-in and cannot override Mock or the staging workspace', async () => {
  const { workspaceMode } = await vite.ssrLoadModule('/src/app/workspace.ts')
  assert.equal(workspaceMode('api', {}), 'legacy')
  assert.equal(workspaceMode('api', { VITE_TV5_V2: '1' }), 'v2')
  const both = { VITE_STAGE_AUTH: '1', VITE_TV5_V2: '1' }
  assert.equal(workspaceMode('api', both), 'stage')
  assert.equal(workspaceMode('mock', both), 'mock')
})

test('dev server routes auth and v2 to the same backend and leaves legacy assignments available', async t => {
  const previous = process.env.TV5_DEV_BACKEND
  t.after(() => {
    if (previous === undefined) delete process.env.TV5_DEV_BACKEND
    else process.env.TV5_DEV_BACKEND = previous
  })
  process.env.TV5_DEV_BACKEND = 'http://127.0.0.1:8787'
  const { loadConfigFromFile } = await import('vite')
  const { config } = await loadConfigFromFile({ command: 'serve', mode: 'development' })
  const proxy = config.server.proxy
  assert.equal(proxy['/api/v2/'], proxy['/api/v1/auth/'])
  assert.equal(proxy['/api/v2/'], process.env.TV5_DEV_BACKEND)
  assert.equal(proxy['/api/v1/assignments'], proxy['/api/v1/auth/'])
})

test('role overview uses the active session, rotates a read once and keeps 403 separate from 401', async t => {
  const { loadOverview } = await vite.ssrLoadModule('/src/app/workspace.ts')
  const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
  const { onSessionExpired } = await vite.ssrLoadModule('/src/shared/api/client.ts')
  let expired = 0, renewals = 0
  const calls = []
  const api = createV2Client('first')
  t.after(onSessionExpired('first', () => expired++, async () => {
    renewals++
    return { accessToken: 'next' }
  }))
  const responses = [[401, 'TOKEN_EXPIRED'], [200], [403, 'FORBIDDEN'], [401, 'UNAUTHENTICATED']]
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init.headers.get('Authorization')])
    const [status, code] = responses.shift()
    return Response.json(code ? { code } : [], { status })
  })
  const signal = new AbortController().signal
  assert.deepEqual(await loadOverview(api, 'lecturer', signal), { role: 'lecturer', rows: [] })
  await assert.rejects(loadOverview(api, 'student', signal), { status: 403 })
  assert.equal(expired, 0)
  await assert.rejects(loadOverview(api, 'student', signal), { status: 401 })
  assert.equal(expired, 1)
  assert.equal(renewals, 1)
  assert.deepEqual(calls, [
    ['/api/v2/classes', 'Bearer first'], ['/api/v2/classes', 'Bearer next'],
    ['/api/v2/deliveries/me', 'Bearer next'], ['/api/v2/deliveries/me', 'Bearer next'],
  ])
})

test('each TV5 overview links to the correct classroom workspace', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router')
  const { V2Overview } = await vite.ssrLoadModule('/src/app/V2Overview.tsx')
  for (const role of ['student', 'lecturer']) {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(V2Overview, { api: {}, role })))
    assert.ok(html.includes('href="/' + role + '/classes"'), role)
    assert.ok(html.includes(role === 'student' ? 'Join class' : 'Manage classes'))
  }
})
