import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('Lecturer assignment API adapter', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { createDraft, updateDraft, replaceTestCases, replaceRubric, openAssignment, listAssignments, getAssignment } = await vite.ssrLoadModule('/src/features/lecturer/assignments/assignment.api.ts')

  const token = 'synthetic-access-token'
  const assignmentId = '11111111-1111-4111-8111-111111111111'
  const draft = { id: assignmentId, title: 'Synthetic task', language: 'cpp', status: 'DRAFT', deadline_at: '2027-01-01T10:00:00.000Z' }
  const detail = { assignment: draft, statement: 'Synthetic statement', template_code: '', test_cases: [{ input_text: '1', expected_output: '1', is_public: false }], rubric: [{ criterion_key: 'quality', label: 'Quality', description: '', max_score: '10.00' }] }
  const calls = []
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    if (url.endsWith('/api/v1/assignments')) return Response.json({ success: true, data: draft }, { status: 201 })
    if (url.endsWith('/api/v1/assignments?page=1&limit=100')) return Response.json({ success: true, data: [draft], pagination: { page: 1, limit: 100, total: 1, total_pages: 1 } })
    if ((!options.method || options.method === 'GET') && url.endsWith(`/api/v1/assignments/${assignmentId}`)) return Response.json({ success: true, data: detail })
    if (url.endsWith('/test-cases')) return Response.json({ success: true, data: { test_cases: JSON.parse(options.body).test_cases } })
    if (url.endsWith('/rubric')) return Response.json({ success: true, data: { criteria: JSON.parse(options.body).criteria } })
    if (url.endsWith('/open')) return Response.json({ success: true, data: { assignment: { ...draft, status: 'OPEN' }, join_code: 'ABCD2345' } })
    return Response.json({ success: true, data: draft })
  })

  const metadata = { title: draft.title, statement: 'Synthetic statement', language: 'cpp', template_code: '', deadline_at: draft.deadline_at }
  assert.deepEqual(await createDraft(token, metadata, '22222222-2222-4222-8222-222222222222'), draft)
  assert.equal(calls[0].url, 'https://api.example.test/api/v1/assignments')
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[0].options.headers.get('Authorization'), `Bearer ${token}`)
  assert.equal(calls[0].options.headers.get('Idempotency-Key'), '22222222-2222-4222-8222-222222222222')

  await updateDraft(token, assignmentId, metadata)
  await replaceTestCases(token, assignmentId, [{ input_text: '2\n', expected_output: '4\n', is_public: true }])
  await replaceRubric(token, assignmentId, [{ criterion_key: 'correctness', label: 'Correctness', description: 'Synthetic rubric', max_score: '10' }])
  assert.deepEqual(await openAssignment(token, assignmentId), { assignment: { ...draft, status: 'OPEN' }, join_code: 'ABCD2345' })
  assert.deepEqual(await listAssignments(token, 1, 100), { assignments: [draft], pagination: { page: 1, limit: 100, total: 1, total_pages: 1 } })
  assert.deepEqual(await getAssignment(token, assignmentId), detail)
  assert.equal(request.mock.callCount(), 7)
  assert.deepEqual(calls.map(call => new URL(call.url).pathname), [
    '/api/v1/assignments',
    `/api/v1/assignments/${assignmentId}`,
    `/api/v1/assignments/${assignmentId}/test-cases`,
    `/api/v1/assignments/${assignmentId}/rubric`,
    `/api/v1/assignments/${assignmentId}/open`,
    '/api/v1/assignments',
    `/api/v1/assignments/${assignmentId}`,
  ])
  assert.equal(new URL(calls[5].url).search, '?page=1&limit=100')
  assert.equal(calls[6].options.headers.get('Authorization'), `Bearer ${token}`)
})

test('assignment API adapter reports backend errors without switching to mock data', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { createDraft } = await vite.ssrLoadModule('/src/features/lecturer/assignments/assignment.api.ts')
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, error: { code: 'INVALID_REQUEST', message: 'Invalid assignment.' } }, { status: 400 }))

  await assert.rejects(
    createDraft('synthetic-access-token', { title: '', statement: '', language: 'cpp', template_code: '', deadline_at: null }, '22222222-2222-4222-8222-222222222222'),
    { status: 400, code: 'INVALID_REQUEST', message: 'Invalid assignment.' },
  )
})
