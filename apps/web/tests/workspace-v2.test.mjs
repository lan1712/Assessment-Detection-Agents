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

test('v2 assignment catalog scopes titles, protects scheduled work and filters submit candidates', async () => {
  const { catalog, selectRows } = await vite.ssrLoadModule('/src/features/student/assignments/catalog.ts')
  const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
  const signal = new AbortController().signal
  const rows = ['OPEN','OPEN','SCHEDULED','CLOSED','OPEN'].map((status,i)=>({
    id:String(i),revision_id:i===1?'0':String(i), status,opens_at:new Date(1).toISOString(),deadline_at:new Date(100).toISOString()
  }))
  const calls=[]
  const api={
    openAssignment:async id=>{calls.push(id);if(id==='4')throw Error();return {title:'Đếm số',statement:'secret'}},
    mySubmission:async id=>{
      if(id==='0')throw new ApiError('',404,'NO_SUBMISSION')
      if(id==='4')throw new ApiError('',403,'FORBIDDEN')
      return {status:'PUBLISHED',final_score:7,teacher_feedback:'secret'}
    }
  }
  const list=await catalog(api,rows,signal,10)
  assert.deepEqual(calls.sort(),['0','3','4'])
  assert.doesNotMatch(JSON.stringify(list),/secret|final_score/)
  assert.equal(selectRows(list,'dem so','all',10).length,3)
  assert.deepEqual(selectRows(list,'','ready',10).map(r=>r.id),['0'])
  assert.equal(selectRows(list,'','ready',100).length,0)
  assert.equal(selectRows(list,'','scheduled',10).length,1)
  assert.equal(list.find(r=>r.id==='4').submitted,undefined)
  await assert.rejects(catalog(api,rows,AbortSignal.abort(),10))
})

test('next change rechecks a scheduled opening once and drops expired windows', async () => {
  const { nextChange } = await vite.ssrLoadModule('/src/features/student/assignments/catalog.ts')
  const rows = [{status:'SCHEDULED',opens_at:new Date(12).toISOString()}, {status:'OPEN',deadline_at:new Date(16).toISOString()}]
  assert.equal(nextChange(rows,10),12)
  assert.equal(nextChange(rows,12),16)
  assert.equal(nextChange(rows,16),undefined)
})

test('lecturer class deliveries opens a schedule workspace without a grading action', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router')
  const { default: Workspace } = await vite.ssrLoadModule('/src/features/lecturer/gradebook/V2Gradebook.tsx')
  const html = renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(Workspace, { api: {}, deliveries: true })))
  assert.match(html, /Class deliveries/)
  assert.doesNotMatch(html, /Grade Now|Mock grading/)
})

test('v2 distinguishes simulated proposals from published decisions without inferring a reviewer', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router')
  const { V2Review } = await vite.ssrLoadModule('/src/features/lecturer/gradebook/V2Review.tsx')
  const render = (status, publication_method) => {
    const row = { student_code: '001', status, proposed_score: 10, final_score: 7, publication_method }
    return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(V2Review, { api: {}, row, rows: [row] })))
  }
  const adjusted = render('PUBLISHED', 'ADJUST')
  assert.match(adjusted, /Simulated proposal.*<strong>10/)
  assert.match(adjusted, /Published score.*<strong>7/)
  assert.match(adjusted, /Adjusted by lecturer/)
  assert.match(render('PUBLISHED', 'KEEP'), /Kept by lecturer/)
  assert.match(render('PUBLISHED', 'AUTO'), /Published automatically/)
  assert.doesNotMatch(render('PUBLISHED'), /by lecturer|Published automatically/)
  assert.doesNotMatch(render('PENDING_REVIEW', 'ADJUST'), /Adjusted by lecturer|<strong>7/)
})
