import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { createServer } from 'vite'

const id = '00000000-0000-4000-8000-000000000001'
const key = crypto.randomUUID()
const base = '/api/v2/deliveries/' + id
let vite, api, onSessionExpired

before(async () => {
  vite = await createServer({
    configFile: false, envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  const shared = await vite.ssrLoadModule('/src/shared/api/client.ts')
  onSessionExpired = shared.onSessionExpired
  const client = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
  api = client.createV2Client('synthetic')
})
after(() => vite.close())

test('Review 05: student reads follow server publication, including revocation, without caching', async t => {
  const published = { status: 'PUBLISHED', final_score: 8.25, ai_feedback: 'Good' }
  const states = ['WAITING_DEADLINE', 'GRADING', 'PUBLISHED', 'PENDING_REVIEW', 'HELD', 'REVOKED']
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + '/result/me')
    assert.equal(init.cache, 'no-store')
    return Response.json({ ...published, status: states.shift(), risk: 'low', private_reason: 'internal' })
  })
  for (const status of [...states].slice(0, -1))
    assert.deepEqual(await api.myResult(id), status === 'PUBLISHED' ? published : { status })
  await assert.rejects(api.myResult(id), { code: 'INVALID_RESPONSE' })
})

const waiting = { submission_id: id, student_id: key, student_code: '001', language: 'cpp',
  revision: 0, held: false, risk: 'low', status: 'WAITING_DEADLINE', proposed_score: 8 }

test('Review 05: gradebook distinguishes waiting, published and revoked results', async t => {
  const published = { ...waiting, status: 'PUBLISHED', final_score: 0, publication_method: 'AUTO' }
  const pending = { ...waiting, status: 'PENDING_REVIEW', reason: 'NO_PEER', risk: null }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + '/gradebook')
    assert.equal(init.cache, 'no-store')
    return Response.json([{ ...waiting, private_reason: 'internal' }, published, { ...pending, final_score: 8 }])
  })
  assert.deepEqual(await api.gradebook(id), [waiting, published, pending])
})

test('Review 05: reject contradictory waiting rows and action-only result states', async t => {
  const overrides = [{ risk: 'medium' }, { risk: null }, { held: true }, { final_score: 0 },
    { reason: 'NO_PEER' }, { blocker_code: 'UNKNOWN' }, { status: 'REVOKED' }, { status: 'OTHER' }]
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ ...waiting, ...overrides.shift() }]))
  while (overrides.length) await assert.rejects(api.gradebook(id), { code: 'INVALID_RESPONSE' })
})

test('jobs encode opaque cursors, omit absent fields and forward cancellation', async t => {
  const abort = new AbortController()
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + '/jobs?stage=STATIC&cursor=a%2Bb%2F%3D&limit=10')
    assert.equal(init.headers.get('Authorization'), 'Bearer synthetic')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.headers.has('Idempotency-Key'), false)
    assert.ok(init.signal)
    return Response.json({ items: [] })
  })
  assert.deepEqual(await api.listJobs(id, { stage: 'STATIC', cursor: 'a+b/=', limit: 10 }, abort.signal), { items: [] })
  abort.abort()
  await assert.rejects(api.listJobs(id, {}, abort.signal), { name: 'AbortError' })
})

test('grade now preserves intent and flat conflict metadata without retry or raw details', async t => {
  const send = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + '/grade-now')
    assert.equal(init.headers.get('Idempotency-Key'), key)
    assert.deepEqual(JSON.parse(init.body), { revision: 3, confirm_close: true })
    return Response.json({ code: 'ALREADY_CLOSED', request_id: 'trace', batch_id: id, message: 'private' },
      { status: 409, headers: { 'Retry-After': '2' } })
  })
  await assert.rejects(api.gradeNow(id, { revision: 3, confirm_close: true }, key), err => {
    assert.notEqual(err.message, 'private')
    return err.status === 409 && err.code === 'ALREADY_CLOSED' && err.requestId === 'trace'
      && err.batchId === id && err.retryAfterMs === 2000
  })
  assert.equal(send.mock.callCount(), 1)
})

test('one submission file, browser supplies boundary; never replay a write after renewal', async t => {
  const end = onSessionExpired('synthetic', () => assert.fail(), async () => ({ accessToken: 'next' }))
  t.after(end)
  const send = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, base + '/submissions')
    assert.equal(init.method, 'POST')
    assert.equal(init.headers.has('Content-Type'), false)
    assert.equal(init.headers.get('Idempotency-Key'), key)
    assert.deepEqual([...init.body.keys()], ['language', 'file'])
    assert.equal(init.body.get('file').name, 'demo.py')
    return Response.json({ code: 'TOKEN_EXPIRED', request_id: 'r' }, { status: 401 })
  })
  await assert.rejects(api.submit(id, { language: 'python', file: new File(['# demo'], 'demo.py') }, key),
    { code: 'SESSION_RENEWED' })
  assert.equal(send.mock.callCount(), 1)
})

test('student result excludes private fields and stale grades; malformed responses fail closed', async t => {
  const data = [
    { status: 'PUBLISHED', final_score: 0, ai_feedback: 'ok', teacher_feedback: 'note', private_reason: 'private' },
    { status: 'PENDING_REVIEW', final_score: 9, teacher_feedback: 'old' },
    { status: 'PUBLISHED', final_score: 15 }, { status: 'UNKNOWN' }, null,
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(data.shift()))
  assert.deepEqual(await api.myResult(id), { status: 'PUBLISHED', final_score: 0, ai_feedback: 'ok', teacher_feedback: 'note' })
  assert.deepEqual(await api.myResult(id), { status: 'PENDING_REVIEW' })
  for (let i = 0; i < 3; i++) await assert.rejects(api.myResult(id), { code: 'INVALID_RESPONSE' })
})

test('reject local IDs, invalid paging and missing intent before sending', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail())
  assert.throws(() => api.listJobs('..'), /UUID/)
  assert.throws(() => api.listJobs(id, { limit: 101 }), /limit/)
  assert.throws(() => api.createClass({ name: 'demo' }, ''), /UUID/)
})

test('student assignment and run expose only public data', async t => {
  const problem = { title: 'Demo', format: 'TEXT', statement: 'Example',
    languages: [{ language: 'cpp', template: '', editable_lines: [] }],
    public_tests: [{ input: '1', expected_output: '1' }] }
  const payloads = [{ ...problem, rubric: ['private'], public_tests: [...problem.public_tests,
    { visibility: 'HIDDEN', input: '2', expected_output: '2' }] },
    { status: 'DONE', passed: 1, total: 2, tests: ['private'] }, { status: 'PROCESSING', passed: 1 }]
  t.mock.method(globalThis, 'fetch', async () => Response.json(payloads.shift()))
  assert.deepEqual(await api.openAssignment(id), problem)
  assert.deepEqual(await api.runStatus(id, id), { status: 'DONE', passed: 1, total: 2 })
  assert.deepEqual(await api.runStatus(id, id), { status: 'PROCESSING' })
})

test('Review 05: review action strips stale data and accepts only publication outcomes', async t => {
  const published = { status: 'PUBLISHED', final_score: 7.5, ai_feedback: 'OK' }
  const replies = [{ ...published, status: 'REVOKED' }, published, { status: 'PUBLISHED' }, { status: 'GRADING' }]
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...replies.shift(), private_reason: 'private' }))
  const revoke = { revision: 1, decision: 'REVOKE', private_reason: 'synthetic' }
  const keep = () => api.publish(id, id, { revision: 2, decision: 'KEEP', viva_confirmed: true }, crypto.randomUUID())
  assert.deepEqual(await api.publish(id, id, revoke, key), { status: 'REVOKED' })
  assert.deepEqual(await keep(), published)
  await assert.rejects(keep(), { code: 'INVALID_RESPONSE' })
  await assert.rejects(keep(), { code: 'INVALID_RESPONSE' })
})

test('nested resources and non-POST writes do not carry intent keys', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init.method, init.headers.get('Idempotency-Key')])
    if (url.endsWith('/review')) return Response.json({ status: 'PUBLISHED', final_score: 6, ai_feedback: 'OK' })
    return Response.json({})
  })
  await api.editClass(id, { name: 'Demo' })
  await api.dropTest(id, id)
  await api.issueJoinCode(id, key)
  await api.publish(id, id, { revision: 2, decision: 'KEEP', viva_confirmed: true }, key)
  assert.deepEqual(calls, [
    ['/api/v2/classes/' + id, 'PATCH', null],
    ['/api/v2/revisions/' + id + '/tests/' + id, 'DELETE', null],
    ['/api/v2/classes/' + id + '/join-code', 'POST', key],
    [base + '/submissions/' + id + '/review', 'POST', key],
  ])
})

test('jobs allow only public fields and reject inconsistent recovery', async t => {
  const job = { job_id: id, stage: 'SIMILARITY', state: 'RUNNING', language: 'cpp',
    generation: 1, attempts: 1, max_attempts: 3, recovery_action: 'NONE' }
  const data = [{ items: [{ ...job, lease_owner: 'private', log: 'private' }], next_cursor: 'more' },
    { items: [{ ...job, state: 'BLOCKED' }] }, { items: [{ ...job, stage: 'JUDGE' }] },
    { items: [{ ...job, state: 'BLOCKED', recovery_action: 'CONTACT_SUPPORT', blocker_code: 'PRIVATE' }] }]
  t.mock.method(globalThis, 'fetch', async () => Response.json(data.shift()))
  assert.deepEqual(await api.listJobs(id), { items: [job], next_cursor: 'more' })
  for (let i = 0; i < 3; i++) await assert.rejects(api.listJobs(id), { code: 'INVALID_RESPONSE' })
})

test('student class, delivery and receipt drop unrelated data', async t => {
  const classroom = { id, name: 'Demo' }
  const delivery = { id, class_id: id, revision_id: id, revision: 1, status: 'OPEN', mode: 'MANUAL',
    opens_at: '2026-01-01T00:00:00Z', deadline_at: '2026-01-02T00:00:00Z' }
  const receipt = { submission_id: id, accepted_at: delivery.opens_at, language: 'cpp' }
  const data = [{ ...classroom, join_code: 'private' }, [{ ...delivery, proposed_score: 10 }], { ...receipt, final_score: 9 }]
  t.mock.method(globalThis, 'fetch', async () => Response.json(data.shift()))
  assert.deepEqual(await api.joinClass({ join_code: 'demo' }, key), classroom)
  assert.deepEqual(await api.myDeliveries(), [delivery])
  assert.deepEqual(await api.submit(id, { language: 'cpp', file: new File(['//'], 'demo.cpp') }, key), receipt)
})

test('flat non-expiry 401 stops without refreshing', async t => {
  let expired = false
  t.after(onSessionExpired('synthetic', () => { expired = true }, async () => assert.fail()))
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 'UNAUTHENTICATED', request_id: 'trace' }, { status: 401 }))
  await assert.rejects(api.myResult(id), { code: 'UNAUTHENTICATED' })
  assert.ok(expired)
})
