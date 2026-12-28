import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())
const load = path => vite.ssrLoadModule('/src/' + path)
const item = { id: 'a', title: 'Đồ thị', language: 'cpp', status: 'OPEN', deadline_at: null }

test('assignment action respects deadline, failed status and publication', async () => {
  const { SubmissionAction } = await load('features/student/assignments/AssignmentDetailPage.tsx')
  const render = (processing_status, deadline_at = null, error = null) => renderToStaticMarkup(h(MemoryRouter, null,
    h(SubmissionAction, { assignment: { ...item, deadline_at }, now: 1000, error,
      submission: processing_status ? { processing_status, submission: { original_filename: 'demo.cpp', accepted_at: '2026-01-01' }, result: { final_score: '9.82' } } : null })))
  assert.match(render(null), /Submit solution/)
  assert.match(render(null, new Date(1000).toISOString()), /Submission closed/)
  assert.doesNotMatch(render(null, null, 'Unavailable'), /Submit solution/)
  assert.match(render('ACCEPTED'), /View submission/)
  assert.match(render('JUDGING'), /Track progress/)
  assert.match(render('PENDING_REVIEW'), /View status/)
  assert.doesNotMatch(render('PENDING_REVIEW'), /9.82|Submit solution/)
  assert.match(render('PUBLISHED'), /9.82/)
  assert.match(render('PUBLISHED'), /demo.cpp/)
})

test('search filters before paging, folds Vietnamese and sorts null deadlines last', async () => {
  const { findAssignments, pageOf } = await load('shared/assignmentSearch.tsx')
  const list = [...Array(22).fill({ ...item, title: 'Other' }), item, { ...item, id: 'b', deadline_at: '2026-12-01' }]
  assert.deepEqual(findAssignments(list, ' DO THI ', 'deadline').map(x => x.id), ['b', 'a'])
  assert.equal(pageOf(list, 2, 20).items.length, 4)
  assert.equal(pageOf([], 88, 20).page, 1)
  assert.equal(pageOf(list, 900, 8).page, 3)
})

test('HTTP errors protect diagnostics and explain retry delays', async t => {
  const { apiRequest } = await load('shared/api/client.ts')
  let status = 503
  t.mock.method(globalThis, 'fetch', async () => Response.json({error:{message:'private SQL trace'}}, {status,headers:{'Retry-After':'47'}}))
  await assert.rejects(apiRequest('/test'), e => e.status === 503 && !e.message.includes('private'))
  status = 429
  await assert.rejects(apiRequest('/test'), /47/)
  status = 403
  await assert.rejects(apiRequest('/test'), /permission/)
})

test('unknown student states cannot imply processing or publication', async t => {
  const { getMySubmission } = await load('features/student/submissions/submission.api.ts')
  t.mock.method(globalThis,'fetch',async () => Response.json({success:true,data:{
    submission:{id:'s',assignment_id:'a'},processing_status:'NEW_UNKNOWN',result:{final_score:'9.82'}
  }}))
  await assert.rejects(getMySubmission('token','a'), /status/i)
})

test('assignment metadata rejects duplicate IDs across changing pages', async t => {
  const { listAllAssignments } = await load('features/student/assignments/assignment.api.ts')
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data: [item], pagination: { total: 2, total_pages: 2 } }))
  await assert.rejects(listAllAssignments('token'), /changed/)
})

test('429 stops dispatching remaining status reads and preserves Retry-After', async () => {
  const { loadStudentResultRows } = await load('features/student/results/studentResultsPresentation.ts')
  const { ApiError } = await load('shared/api/errors.ts')
  let reads = 0
  await assert.rejects(loadStudentResultRows(Array.from({ length: 25 }, (_, id) => ({ id: String(id) })), async () => {
    reads++
    throw new ApiError('Wait', 429, 'RATE_LIMIT', 10000)
  }), { status: 429, retryAfterMs: 10000 })
  assert.ok(reads <= 3)
})

test('timeout is ambiguous for a write and never replays the request', async t => {
  const { apiRequest } = await load('shared/api/client.ts')
  const controller = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => controller.signal)
  const calls = t.mock.method(globalThis, 'fetch', async (_, options) => {
    controller.abort(new DOMException('Timed out', 'TimeoutError'))
    options.signal.throwIfAborted()
  })
  await assert.rejects(apiRequest('/submit', { method: 'POST' }), { status: 504, code: 'REQUEST_TIMEOUT' })
  assert.equal(calls.mock.callCount(), 1)
})

test('URL filters ignore unknown statuses and hidden language settings on My results', async () => {
  const { useListQuery } = await load('shared/assignmentSearch.tsx')
  function Probe() {
    const query = useListQuery(['All', 'Published'])
    return h('span', null, [query.status, query.language, query.order, query.requested].join(':'))
  }
  const html = renderToStaticMarkup(h(MemoryRouter, {
    initialEntries: ['/student/results?lang=python&status=bad&sort=title&page=2'],
  }, h(Probe)))
  assert.match(html, /All:All:title:2/)
})

test('both assignment lists ignore repeated spaces, Vietnamese marks and letter case', async () => {
  const { findAssignments, pageOf } = await load('shared/assignmentSearch.tsx')
  const { selectRows } = await load('features/student/assignments/catalog.ts')
  const list = [...Array(99).fill({ ...item, title: 'Other' }), { ...item, title: 'Đếm số' }]
  const query = '  DEM   so  '
  const teacher = findAssignments(list, query, '')
  const student = selectRows(list, query, 'all', Date.now())
  assert.deepEqual(teacher, [list[99]])
  assert.deepEqual(student, teacher)
  assert.equal(pageOf(teacher, 1, 20).range, '1 of 1')
  assert.equal(pageOf(list, 13, 8).range, '97–100 of 100')
  assert.equal(pageOf([], 1, 20).range, '')
})
