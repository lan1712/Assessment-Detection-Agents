import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MemoryRouter } from 'react-router'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())

test('sign-in restores only destinations belonging to the new role', async () => {
  const { homeFor } = await vite.ssrLoadModule('/src/app/navigation.ts')
  assert.equal(homeFor('student', '/lecturer/assignments/new'), '/student/dashboard')
  assert.equal(homeFor('lecturer', '/student/results'), '/lecturer')
  assert.equal(homeFor('student', '/student/results?page=2#score'), '/student/results?page=2#score')
  assert.equal(homeFor('lecturer', '/lecturer/gradebook?assignment=a'), '/lecturer/gradebook?assignment=a')
  assert.equal(homeFor('student', '//other.invalid/student/results'), '/student/dashboard')
})

test('jobs show explicit mock loading and disable unsupported actions', async () => {
  const { JobMonitoringPage } = await vite.ssrLoadModule('/src/features/lecturer/jobs/JobMonitoringPage.tsx')
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(JobMonitoringPage)))
  assert.match(html, /Mock data/)
  assert.match(html, /feedback-loading/)
  const { JobStatusTable } = await vite.ssrLoadModule('/src/features/lecturer/jobs/JobStatusTable.tsx')
  const { listMockJobs } = await vite.ssrLoadModule('/src/features/lecturer/jobs/jobs.mock.api.ts')
  const rows = await listMockJobs({ delayMs: 0 })
  const table = renderToStaticMarkup(createElement(JobStatusTable, { rows }))
  assert.match(table, /FAILED/)
  assert.equal(table.match(/<button[^>]*disabled/g)?.length, rows.length)
  assert.deepEqual(await listMockJobs({ scenario: 'empty', delayMs: 0 }), [])
  await assert.rejects(listMockJobs({ scenario: 'error', delayMs: 0 }), /jobs/)
})

test('only a 401 for the active token expires the session', async t => {
  const client = await vite.ssrLoadModule('/src/shared/api/client.ts')
  const expire = t.mock.fn()
  const unsubscribe = client.onSessionExpired('current', expire)
  t.after(() => unsubscribe())
  t.mock.method(globalThis, 'fetch', async url => new Response(null, { status: Number(url.slice(1)) }))
  for (const [status, token] of [[401, undefined], [401, 'old'], [403, 'current']]) {
    await assert.rejects(client.apiRequest('/' + status, { token }))
  }
  assert.equal(expire.mock.callCount(), 0)
  await assert.rejects(client.apiRequest('/401', { token: 'current' }))
  assert.equal(expire.mock.callCount(), 1)
  unsubscribe()
  await assert.rejects(client.apiRequest('/401', { token: 'current' }))
  assert.equal(expire.mock.callCount(), 1)
})

test('student assignment choices include later pages in order', async t => {
  const api = await vite.ssrLoadModule('/src/features/student/assignments/assignment.api.ts')
  t.mock.method(globalThis, 'fetch', async url => {
    const page = Number(new URL(url, 'http://local').searchParams.get('page'))
    return Response.json({ success: true, data: [{ id: page }], pagination: { total_pages: 3 } })
  })
  const rows = await api.listAllAssignments('student')
  assert.deepEqual(rows.map(row => row.id), [1, 2, 3])
})
