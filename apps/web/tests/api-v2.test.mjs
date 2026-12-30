import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { createServer } from 'vite'

const id = '00000000-0000-4000-8000-000000000001'
const key = crypto.randomUUID()
const base = '/api/v2/deliveries/' + id
let vite, api, onSessionExpired, createClient

before(async () => {
  vite = await createServer({
    configFile: false, envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  const shared = await vite.ssrLoadModule('/src/shared/api/client.ts')
  onSessionExpired = shared.onSessionExpired
  const client = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
  createClient = client.createV2Client
  api = createClient('synthetic')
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
    if (url.endsWith('/join-code') || init.method === 'DELETE') {
      assert.equal(init.headers.get('Content-Type'), 'application/json')
      assert.equal(init.body, '{}')
    }
    if (url.endsWith('/review')) return Response.json({ status: 'PUBLISHED', final_score: 6, ai_feedback: 'OK' })
    if (url.endsWith('/join-code')) return Response.json({ join_code: 'demo' })
    if (init.method === 'DELETE') return Response.json({ removed: true })
    return Response.json({ id, name: 'Demo' })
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

const classroom = { id, name: 'Demo' }
const identity = { assessment_id: id, revision_id: key }
const delivery = { id, class_id: id, revision_id: key, revision: 0, status: 'OPEN', mode: 'AUTO',
  opens_at: '2026-01-01T07:00:00+07:00', deadline_at: '2026-01-02T00:00:00Z' }
const batch = { delivery_id: id, batch_id: key, accepted_count: 0, closed_at: delivery.deadline_at }
const progress = { batch, status: 'GRADING', published: 0, blocked: 0 }
const preview = { delivery_id: id, class_name: 'A', title: 'Test', revision: 0, received: 0, eligible: 0, will_close: false }
const draft = { id, visibility: 'HIDDEN', input: '', expected_output: '', verified: false }
const question = { question: 'Why?', expected_answer: 'A', evidence_lines: [{ from_line: 1, to_line: 1 }] }
const pair = { left_id: id, right_id: key, percent: 0, left_lines: [], right_lines: [] }
const member = { student_id: id, student_code: '01', display_name: 'A' }
const summary = { ...identity, version: 0, title: 'A', approved: false }
const detail = { ...summary, version: 1, statement: 'Sum', format: 'TEXT',
  languages: [{ language: 'cpp', template: '// header\n// code', editable_lines: [{ from_line: 2, to_line: 2 }] },
    { language: 'python', template: '', editable_lines: [] }],
  rubric: [{ key: 'logic', description: 'Correct', max_score: 7.25 }, { key: 'style', description: 'Clear', max_score: 2.75 }] }
const receipt = { submission_id: key, accepted_at: delivery.opens_at, language: 'cpp' }

test('readback uses uncached GETs and removes fields outside the DTO', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([url, init.method, init.cache])
    return Response.json(requests.length === 1
      ? { ...detail, tests: ['private'], rubric: detail.rubric.map(r => ({ ...r, internal: true })) }
      : { ...receipt, final_score: 7, internal: true })
  })
  assert.deepEqual(await api.getRevision(key), detail)
  assert.deepEqual(await api.mySubmission(id), receipt)
  assert.deepEqual(requests, [
    ['/api/v2/revisions/' + key, 'GET', 'no-store'],
    [base + '/submissions/me', 'GET', 'no-store'],
  ])
})


for (const [method, args, valid, ...malformed] of [
  ['listClasses', [], [classroom], [classroom, null]],
  ['createClass', [{ name: 'Demo' }, key], classroom, { ...classroom, id: 'bad' }],
  ['editClass', [id, { name: 'Demo' }], classroom, { id, name: '' }],
  ['listMembers', [id], [member], [{ ...member, student_id: 'bad' }]],
  ['editMembers', [id, { action: 'ADD', student_codes: ['01'] }, key], { affected: 0 }, { affected: -1 }],
  ['issueJoinCode', [id, key], { join_code: 'Demo' }, { join_code: '' }],
  ['getRevision', [key], detail, { ...detail, revision_id: id }, { ...detail, rubric: [] },
    { ...detail, languages: [{ ...detail.languages[0], template: 'one' }] }],
  ['mySubmission', [id], receipt, { ...receipt, language: 'java' }, { ...receipt, accepted_at: 'bad' }],
  ['listRevisions', [], [summary], [{ ...summary, version: 1.5 }]],
  ['createRevision', [{}, key], identity, { ...identity, assessment_id: 'bad' }],
  ['generateTests', [id, { count: 2 }, key], { task_id: key }, { task_id: 1 }],
  ['listTests', [id], { state: 'DONE', tests: [draft] }, { state: 'DONE', tests: [{ ...draft, verified: 1 }] },
    { state: 'UNKNOWN', tests: [] }],
  ['dropTest', [id, key], { removed: false }, { removed: 'false' }],
  ['approveTests', [id, { test_ids: [key] }, key], { revision_id: id }, { revision_id: key }, { revision_id: 'bad' }],
  ['listDeliveries', [id], [delivery], [{ ...delivery, revision: -1 }]],
  ['createDelivery', [delivery, key], delivery, { ...delivery, opens_at: '2026-02-30T00:00:00Z' }],
  ['changeSchedule', [id, delivery, delivery], { ...delivery, revision: 1 }, { ...delivery, deadline_at: '2026-01-01' }],
  ['tryCode', [id, {}, key], { run_id: key }, { run_id: '' }],
  ['previewGrade', [id], preview, { ...preview, will_close: 0 }],
  ['gradeNow', [id, { revision: 0, confirm_close: true }, key], batch, { ...batch, closed_at: 'bad' }],
  ['getBatch', [id], progress, { ...progress, batch: null }, { ...progress, status: 'DONE' }],
  ['pairs', [id, key], { availability: 'AVAILABLE', pairs: [pair] }, { availability: 'UNAVAILABLE', pairs: [] },
    { availability: 'WAITING', pairs: [], reason: 'NO_PEER' },
    { availability: 'PARTIAL', pairs: [{ ...pair, percent: 101 }] }],
  ['source', [id, key], { language: 'cpp', source_code: '//' }, { language: 'js', source_code: '//' }],
  ['viva', [id, key], [question, question], [question], Array(4).fill(question),
    [question, { ...question, evidence_lines: [] }],
    [question, { ...question, evidence_lines: [{ from_line: 3, to_line: 2 }] }]],
  ['hold', [id, key, { revision: 0, hold: true }, key], { revision: 1, held: true }, { revision: 1, held: 1 }],
]) {
  test(method + ': reject malformed success without replay', async t => {
    let response = Response.json(valid)
    const fetch = t.mock.method(globalThis, 'fetch', async () => response)
    assert.deepEqual(await api[method](...args), valid)
    const errors = [new Response('<html>SPA</html>'), new Response(null), ...[null, {}, ...malformed].map(x => Response.json(x))]
    for (response of errors) await assert.rejects(api[method](...args), { code: 'INVALID_RESPONSE' })
    assert.equal(fetch.mock.callCount(), errors.length + 1)
  })
}

test('no peer is not a zero similarity score', async t => {
  const result = { availability: 'UNAVAILABLE', reason: 'NO_PEER', pairs: [] }
  t.mock.method(globalThis, 'fetch', async () => Response.json(result))
  assert.deepEqual(await api.pairs(id, key), result)
})

test('flat non-expiry 401 stops without refreshing', async t => {
  let expired = false
  t.after(onSessionExpired('synthetic', () => { expired = true }, async () => assert.fail()))
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 'UNAUTHENTICATED', request_id: 'trace' }, { status: 401 }))
  await assert.rejects(api.myResult(id), { code: 'UNAUTHENTICATED' })
  assert.ok(expired)
})

const writes = {
  submit: (client, intent, target = id) => client.submit(target,
    { language: 'python', file: new File(['# demo'], 'demo.py') }, intent),
  publish: (client, intent, target = id) => client.publish(id, target,
    { revision: 1, decision: 'KEEP', viva_confirmed: true }, intent),
}

for (const [name, write] of Object.entries(writes)) {
  test(name + ': block overlapping intents only for the same session and target', async t => {
    const pending = Promise.withResolvers()
    const send = t.mock.method(globalThis, 'fetch', async () => {
      if (!send.mock.callCount()) await pending.promise
      return Response.json({ code: 'CONFLICT' }, { status: 409 })
    })
    const target = 'abcdefab-0000-4000-8000-000000000001'
    const first = write(api, key, target)
    try {
      await assert.rejects(write(api, key, target), { code: 'WRITE_IN_PROGRESS' })
      await assert.rejects(write(createClient('synthetic'), crypto.randomUUID(), target.toUpperCase()),
        { code: 'WRITE_IN_PROGRESS' })
      assert.equal(send.mock.callCount(), 1)
      await assert.rejects(write(api, crypto.randomUUID(), key), { code: 'CONFLICT' })
      await assert.rejects(write(createClient('another'), crypto.randomUUID(), target), { code: 'CONFLICT' })
    } finally {
      pending.resolve()
      await assert.rejects(first, { code: 'CONFLICT' })
    }
    await assert.rejects(write(api, key, target), { code: 'CONFLICT' })
    assert.equal(send.mock.callCount(), 4)
  })

  test(name + ': lost response and timeout require checking status, not automatic replay', async t => {
    const timeout = new AbortController()
    t.mock.method(AbortSignal, 'timeout', () => timeout.signal)
    let offline = true
    const send = t.mock.method(globalThis, 'fetch', async (_, init) => {
      assert.equal(init.headers.get('Idempotency-Key'), key)
      if (offline) throw new TypeError('private network details')
      timeout.abort(new DOMException('Timeout', 'TimeoutError'))
      init.signal.throwIfAborted()
    })
    await assert.rejects(write(api, key), { name: 'TypeError', message: /check the latest status/i })
    assert.equal(send.mock.callCount(), 1)
    offline = false
    await assert.rejects(write(api, key), { code: 'REQUEST_TIMEOUT', status: 504 })
    assert.equal(send.mock.callCount(), 2)
  })

  test(name + ': 403, 429, 503 and expired session never replay a write', async t => {
    const renew = t.mock.fn(async () => ({ accessToken: 'rotated' }))
    t.after(onSessionExpired('synthetic', () => assert.fail(), renew))
    const client = createClient('synthetic')
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const statuses = [403, 429, 503, 401]
    const send = t.mock.method(globalThis, 'fetch', async () => {
      const status = statuses.shift()
      return Response.json({ code: status === 401 ? 'TOKEN_EXPIRED' : 'ERROR', message: 'private' },
        { status, headers: { 'Retry-After': '3' } })
    })
    for (const status of [...statuses]) {
      await assert.rejects(write(client, key), error => {
        assert.equal(error.status, status)
        assert.doesNotMatch(error.message, /private/)
        if (status === 429) {
          assert.equal(error.retryAfterMs, 3000)
          now += error.retryAfterMs
        }
        if (status === 401) assert.equal(error.code, 'SESSION_RENEWED')
        return true
      })
    }
    assert.equal(send.mock.callCount(), 4)
    assert.equal(renew.mock.callCount(), 1)
  })
}

test('temporary proactive renewal failure dispatches neither write and keeps the session', async t => {
  const renew = t.mock.fn(async () => { throw new TypeError('offline') })
  t.after(onSessionExpired('synthetic', () => assert.fail(), renew, 0))
  const send = t.mock.method(globalThis, 'fetch', () => assert.fail())
  await Promise.all(Object.values(writes).map(write =>
    assert.rejects(write(api, key), { code: 'REFRESH_UNAVAILABLE' })))
  assert.equal(renew.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 0)
})

test('Gemini binds the trimmed statement to this revision and never falls back to Mock', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init })
    return calls.length === 1 ? Response.json({ code: 'AI_RATE_LIMIT' }, { status: 429 })
      : Response.json({ task_id: key })
  })
  await assert.rejects(api.generateTests(id, { count: 2 }, key, '  a < b  '), { code: 'AI_RATE_LIMIT' })
  assert.equal(calls.length, 1)
  const { url, init } = calls[0]
  assert.equal(url, '/api/v2/revisions/' + id + '/test-drafts')
  assert.equal(init.headers.get('Idempotency-Key'), key)
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('a < b'))
  assert.equal(init.headers.get('X-Gemini-Synthetic'), Buffer.from(bytes).toString('hex'))
  assert.deepEqual(JSON.parse(init.body), { count: 2 })
  await assert.rejects(api.generateTests(id, { count: 2 }, key, '   '))
  await api.generateTests(id, { count: 2 }, crypto.randomUUID())
  assert.equal(calls.length, 2)
  assert.equal(calls[1].init.headers.has('X-Gemini-Synthetic'), false)
})

test('generation locks the revision across providers until the request settles', async t => {
  const pending = Promise.withResolvers()
  const fetch = t.mock.method(globalThis, 'fetch', () => pending.promise)
  const generation = api.generateTests(id, { count: 1 }, key, 'Synthetic sum')
  await assert.rejects(api.generateTests(id, { count: 1 }, crypto.randomUUID()), { code: 'WRITE_IN_PROGRESS' })
  pending.resolve(Response.json({ task_id: key }))
  await generation
  assert.equal(fetch.mock.callCount(), 1)
})

test('Gemini edit and verification preserve whitespace and use the server audit fields', async t => {
  const path = '/api/v2/revisions/' + id + '/tests/' + key
  const content = { input: ' 4\n 5 \n', expected_output: '9\n', visibility: 'PUBLIC' }
  const saved = { ...content, id: key, origin: 'GEMINI', version: 2, verified: false,
    verified_by: null, verified_at: null, verification_method: null }
  const verified = { ...saved, version: 3, verified: true, verified_by: id,
    verified_at: '2026-12-25T04:30:00Z', verification_method: 'MANUAL' }
  const intent = crypto.randomUUID()
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init.method === 'PATCH') {
      assert.equal(url, path)
      assert.deepEqual(JSON.parse(init.body), { ...content, version: 1 })
      return Response.json({ test: saved })
    }
    if (init.method === 'POST') {
      assert.equal(url, path + '/verify')
      assert.deepEqual(JSON.parse(init.body), { version: 2 })
      assert.equal(init.headers.get('Idempotency-Key'), intent)
      return Response.json({ test: verified })
    }
    return Response.json({ state: 'DONE', tests: [verified] })
  })
  assert.deepEqual(await api.editTest(id, key, { ...content, version: 1 }), { test: saved })
  assert.deepEqual(await api.verifyTest(id, key, { ...saved, version: 2 }, intent), { test: verified })
  assert.deepEqual((await api.listTests(id)).tests, [verified])
})

test('verification rejects unrelated, stale or incomplete success responses', async t => {
  const row = { id: key, input: '1', expected_output: '1', visibility: 'PUBLIC', origin: 'GEMINI',
    verified: true, version: 2, verified_by: id, verified_at: '2026-12-25T04:30:00Z', verification_method: 'MANUAL' }
  let response
  t.mock.method(globalThis, 'fetch', async () => Response.json({ test: response }))
  for (const change of [{ id }, { version: 1 }, { verified: false }, { verified_by: null }, { verified_at: 'bad' }]) {
    response = { ...row, ...change }
    await assert.rejects(api.verifyTest(id, key, { version: 1 }, crypto.randomUUID()), { code: 'INVALID_RESPONSE' })
  }
})

test('invalid classroom saves never update the directory with another class or name', async t => {
  let saved = 0
  const off = api.onClassSaved(() => saved++)
  t.after(off)
  let reply
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(reply))
  reply = { ...classroom, id: key }
  await assert.rejects(api.editClass(id, { name: 'Demo' }), { code: 'INVALID_RESPONSE' })
  reply = { ...classroom, name: 'Different' }
  await assert.rejects(api.editClass(id, { name: 'Demo' }), { code: 'INVALID_RESPONSE' })
  await assert.rejects(api.createClass({ name: 'Demo' }, key), { code: 'INVALID_RESPONSE' })
  assert.equal(saved, 0)
  assert.equal(fetch.mock.callCount(), 3)
})

test('validate the original schedule and revision before notifying any classroom', async t => {
  let changes = 0, reply
  const rechecks = []
  t.after(api.onScheduleChange(id, () => rechecks.push(id), 'both'))
  t.after(api.onScheduleChange(key, () => rechecks.push(key), 'both'))
  t.after(api.onScheduleChange(id, () => changes++))
  t.after(api.onScheduleChange(key, () => changes++))
  t.mock.method(globalThis, 'fetch', async () => Response.json(reply))
  const body = { mode: delivery.mode, deadline_at: delivery.deadline_at, revision: 0 }
  for (const bad of [{ class_id: key }, { revision_id: id }, { opens_at: delivery.deadline_at },
    { deadline_at: delivery.opens_at }, { mode: 'MANUAL' }]) {
    reply = { ...delivery, ...bad }
    await assert.rejects(api.createDelivery(delivery, key), { code: 'INVALID_RESPONSE' })
    reply = { ...reply, revision: 1 }
    await assert.rejects(api.changeSchedule(id, body, delivery), { code: 'INVALID_RESPONSE' })
  }
  for (const bad of [{ id: key }, { revision: 0 }, { revision: 2 }]) {
    reply = { ...delivery, revision: 1, ...bad }
    await assert.rejects(api.changeSchedule(id, body, delivery), { code: 'INVALID_RESPONSE' })
  }
  assert.equal(changes, 0)
  assert.deepEqual(rechecks, Array(13).fill(id))
  reply = { ...delivery, opens_at: '2026-01-01T00:00:00.000Z', revision: 1 }
  await api.changeSchedule(id, body, delivery)
  assert.equal(changes, 1)
})

for (const [name, write] of [
  ['createClass', client => client.createClass({ name: 'New class' }, key)],
  ['editClass', client => client.editClass(id, { name: 'New name' })],
  ['createDelivery', client => client.createDelivery(delivery, key)],
  ['changeSchedule', client => client.changeSchedule(id,
    { mode: delivery.mode, deadline_at: delivery.deadline_at, revision: 0 }, delivery)],
]) {
  test('P3-08 ' + name + ' replaces an overlapping GET once for both readers on malformed success', async t => {
    const client = createClient('synthetic')
    const classes = name.endsWith('Class')
    const read = () => classes ? client.listClasses() : client.listDeliveries(id)
    const fresh = classes ? [classroom] : [delivery]
    const late = Promise.withResolvers()
    const reads = []
    let writes = 0
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      if (init.method !== 'GET') {
        writes++
        return Response.json({ unexpected: true })
      }
      reads.push({ url, signal: init.signal })
      if (reads.length === 1) return late.promise
      return Response.json(fresh)
    })
    const duplicate = t.mock.fn()
    t.after(classes ? client.onClassesChange(duplicate) : client.onScheduleChange(id, duplicate, 'both'))
    const first = read(), second = read()
    await assert.rejects(write(client), { code: 'INVALID_RESPONSE' })
    assert.equal(duplicate.mock.callCount(), 0)
    late.resolve(Response.json([]))
    const results = await Promise.all([first, second])
    assert.equal(reads.length, 2)
    assert.equal(reads[0].signal.aborted, true)
    assert.equal(reads[1].url, reads[0].url)
    assert.deepEqual(results, [fresh, fresh])
    assert.equal(writes, 1)
  })
}
