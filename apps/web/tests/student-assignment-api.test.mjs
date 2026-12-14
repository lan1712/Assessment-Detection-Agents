import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('Student assignment API adapter joins, lists, and reads assignments with the bearer token', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { joinAssignment, listAssignments, getAssignment } = await vite.ssrLoadModule('/src/features/student/assignments/assignment.api.ts')
  const token = 'synthetic-student-token'
  const id = '11111111-1111-4111-8111-111111111111'
  const summary = { id, title: 'Synthetic assignment', language: 'cpp', status: 'OPEN', deadline_at: '2027-01-01T10:00:00.000Z' }
  const detail = { assignment: summary, statement: 'Synthetic statement', template_code: '', test_cases: [{ input_text: '1', expected_output: '2', is_public: true }], rubric: [] }
  const calls = []
  const request = t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    calls.push({ url, options })
    if (url.endsWith('/join')) return Response.json({ success: true, data: { assignment: summary, membership_created: true } })
    if (url.endsWith('/assignments?page=1&limit=20')) return Response.json({ success: true, data: [summary], pagination: { page: 1, limit: 20, total: 1, total_pages: 1 } })
    return Response.json({ success: true, data: detail })
  })

  assert.deepEqual(await joinAssignment(token, 'ABCD2345'), { assignment: summary, membership_created: true })
  assert.deepEqual(await listAssignments(token), { assignments: [summary], pagination: { page: 1, limit: 20, total: 1, total_pages: 1 } })
  assert.deepEqual(await getAssignment(token, id), detail)
  assert.equal(request.mock.callCount(), 3)
  assert.equal(calls[0].url, '/api/v1/assignments/join')
  assert.equal(calls[0].options.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].options.body), { join_code: 'ABCD2345' })
  assert.equal(calls[0].options.headers.get('Authorization'), `Bearer ${token}`)
  assert.equal(calls[1].url, '/api/v1/assignments?page=1&limit=20')
  assert.equal(calls[2].url, `/api/v1/assignments/${id}`)
})

test('Student join surfaces backend errors', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { joinAssignment } = await vite.ssrLoadModule('/src/features/student/assignments/assignment.api.ts')
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, error: { code: 'INVALID_JOIN_CODE', message: 'Invalid code.' } }, { status: 400 }))
  await assert.rejects(joinAssignment('synthetic-student-token', 'ABCD2345'), { status: 400, code: 'INVALID_JOIN_CODE', message: 'Invalid code.' })
})
