import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let vite, client
before(async () => {
  vite = await createServer({
    configFile: false, envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  client = (await vite.ssrLoadModule('/src/shared/api/v2/client.ts')).createV2Client
})
after(() => vite.close())

const room = { id: crypto.randomUUID(), name: 'Class A' }
const other = crypto.randomUUID()
const key = crypto.randomUUID()

function intercept(t) {
  const calls = []
  t.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(init.cache, 'no-store')
    const { promise, resolve, reject } = Promise.withResolvers()
    calls.push({ url, init, reply: (body, status = 200) => resolve(Response.json(body, { status })) })
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    return promise
  })
  return calls
}

test('one GET for two readers, independent abort, no completed response reuse', async t => {
  const calls = intercept(t)
  const api = client('one')
  const first = new AbortController()
  const a = api.listClasses(first.signal)
  const b = api.listClasses()
  assert.equal(calls.length, 1)
  first.abort()
  await assert.rejects(a, { name: 'AbortError' })
  assert.equal(calls[0].init.signal.aborted, false)
  calls[0].reply([room])
  assert.deepEqual(await b, [room])
  const refresh = api.listClasses()
  assert.equal(calls.length, 2)
  calls[1].reply([])
  assert.deepEqual(await refresh, [])
})

test('last reader leaving cancels transport and cannot remove a replacement read', async t => {
  const calls = intercept(t)
  const api = client('one')
  const first = new AbortController()
  const last = new AbortController()
  const pending = [first, last].map(c => assert.rejects(api.listMembers(room.id, c.signal), { name: 'AbortError' }))
  first.abort()
  assert.equal(calls[0].init.signal.aborted, false)
  last.abort()
  assert.equal(calls[0].init.signal.aborted, true)
  const next = api.listMembers(room.id)
  await Promise.all(pending)
  const same = api.listMembers(room.id)
  assert.equal(calls.length, 2)
  calls[1].reply([])
  assert.deepEqual(await Promise.all([next, same]), [[], []])
})

test('scope by client, room and full query, release shared failures on retry', async t => {
  const calls = intercept(t)
  const api = client('one')
  const read = (api, id = room.id, cursor = 'case') => api.listJobs(id, { cursor, limit: 8 })
  const first = read(api)
  const second = read(api)
  const related = [read(client('one')), read(client('two')), read(api, other), read(api, room.id, 'CASE')]
  assert.equal(calls.length, 5)
  calls[0].reply({ code: 'BUSY' }, 503)
  for (const call of calls.slice(1)) call.reply({ items: [] })
  await Promise.all([first, second].map(p => assert.rejects(p, { status: 503 })))
  await Promise.all(related)
  const retry = read(api)
  assert.equal(calls.length, 6)
  calls[5].reply({ items: [] })
  assert.deepEqual(await retry, { items: [] })
})

test('a successful write supersedes only affected in-flight reads', async t => {
  const calls = intercept(t)
  const api = client('one')
  const before = api.listClasses()
  const unrelated = api.listRevisions()
  const update = api.editClass(room.id, { name: room.name })
  calls[2].reply(room)
  await update
  assert.equal(calls[0].init.signal.aborted, true)
  assert.equal(calls[1].init.signal.aborted, false)
  const after = api.listClasses()
  assert.equal(calls.length, 4)
  calls[1].reply([])
  calls[3].reply([room])
  assert.deepEqual(await Promise.all([before, after, unrelated]), [[room], [room], []])
})

test('ending a session cancels every current reader without affecting a new client', async t => {
  const calls = intercept(t)
  const api = client('one')
  const pending = [api.listClasses(), api.listRevisions()]
  const otherSession = client('two').listClasses()
  assert.equal(typeof api.cancelReads, 'function')
  api.cancelReads()
  await Promise.all(pending.map(p => assert.rejects(p, { name: 'AbortError' })))
  assert.deepEqual(calls.map(c => c.init.signal.aborted), [true, true, false])
  calls[2].reply([])
  assert.deepEqual(await otherSession, [])
})

for (const [name, write] of Object.entries({
  createClass: api => api.createClass({ name: room.name }, key),
  editClass: api => api.editClass(room.id, { name: room.name }),
  editMembers: api => api.editMembers(room.id, { action: 'ADD', student_codes: ['001'] }, key),
  issueJoinCode: api => api.issueJoinCode(room.id, key),
  joinClass: api => api.joinClass({ join_code: 'sample' }, key),
  createRevision: api => api.createRevision({}, key),
  approveTests: api => api.approveTests(other, { test_ids: [] }, key),
  createDelivery: api => api.createDelivery({ class_id: room.id, revision_id: other }, key),
  changeSchedule: api => api.changeSchedule(other, {
    revision: 1, deadline_at: '2099-02-01T00:00:00Z', mode: 'AUTO',
  }, {
    id: other, class_id: room.id, revision_id: key, revision: 1, status: 'OPEN',
    opens_at: '2026-01-01T00:00:00Z', deadline_at: '2099-01-01T00:00:00Z', mode: 'MANUAL',
  }),
  gradeNow: api => api.gradeNow(other, { revision: 1, confirm_close: true }, key),
  hold: api => api.hold(room.id, other, { revision: 1, hold: true }, key),
})) {
  test(name + ' prevents overlapping writes and releases the lock after failure', async t => {
    const calls = intercept(t)
    const api = client('one')
    const first = write(api)
    const overlap = write(client('one'))
    assert.equal(calls.length, 1)
    await assert.rejects(overlap, { code: 'WRITE_IN_PROGRESS' })
    calls[0].reply({ code: 'CONFLICT' }, 409)
    await assert.rejects(first, { code: 'CONFLICT' })
    const retry = write(api)
    assert.equal(calls.length, 2)
    calls[1].reply({ code: 'CONFLICT' }, 409)
    await assert.rejects(retry, { code: 'CONFLICT' })
  })
}

const testCase = { id: key, input: '2', expected_output: '4', visibility: 'PUBLIC', origin: 'GEMINI', version: 2 }
for (const [name, send, response] of [
  ['create', api => api.createManualTest(other, testCase, key), { id: key, verified: false }],
  ['generate', api => api.generateTests(other, { count: 2 }, key), { task_id: key }],
  ['edit', api => api.editTest(other, key, { ...testCase, version: 1 }), { test: { ...testCase, verified: false } }],
  ['verify', api => api.verifyTest(other, key, { version: 1 }, key), {
    test: { ...testCase, verified: true, verified_by: other, verified_at: '2026-12-25T04:30:00Z', verification_method: 'MANUAL' },
  }],
]) {
  test(name + ' invalidates a pending test list only for the affected revision', async t => {
    const calls = intercept(t)
    const api = client('one')
    const pending = [api.listTests(other), api.listTests(room.id)]
    const write = send(api)
    calls[2].reply(response)
    await write
    assert.equal(calls[0].init.signal.aborted, true)
    assert.equal(calls[1].init.signal.aborted, false)
    const second = api.listTests(other)
    assert.equal(calls.length, 4)
    calls[1].reply({ state: 'DONE', tests: [] })
    calls[3].reply({ state: 'DONE', tests: [] })
    await Promise.all([...pending, second])
  })
}

test('a grade action refreshes the mounted schedule for its class even after navigating away from the form', async t => {
  const calls = intercept(t)
  const api = client('one')
  const write = api.gradeNow(other, { revision: 1, confirm_close: true }, key, room.id)
  assert.equal(typeof api.onScheduleChange, 'function')
  const update = t.mock.fn()
  const stop = api.onScheduleChange(room.id, update)
  const unrelated = api.onScheduleChange(other, () => assert.fail())
  const batch = { delivery_id: other, batch_id: key, accepted_count: 2, closed_at: '2026-12-27T08:00:00Z' }
  calls[0].reply(batch)
  await write
  assert.equal(update.mock.callCount(), 1)
  assert.deepEqual(JSON.parse(calls[0].init.body), { revision: 1, confirm_close: true })
  stop()
  const again = api.gradeNow(other, { revision: 1, confirm_close: true }, key, room.id)
  calls[1].reply(batch)
  await again
  unrelated()
  assert.equal(update.mock.callCount(), 1)
})
