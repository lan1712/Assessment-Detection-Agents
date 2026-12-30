import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'
import { createWorker } from './worker.mjs'

const migration = new URL('./migrations/0004-ide-run-queue.sql', import.meta.url)
const code = { language: 'cpp', mode: 'RUN_CODE', input: 'synthetic', source_code: 'int main() {}' }
const publicTest = { language: 'cpp', mode: 'RUN_TEST', source_code: code.source_code }

async function fixture(t, count, beforeReturn = async () => {}) {
  const s = setup()
  t.after(s.close)
  s.db.exec(readFileSync(migration, 'utf8'))
  const students = Array.from({ length: count }, (_, index) => {
    const id = randomUUID()
    const username = 'qa_limit_' + index
    const studentCode = String(index + 1000)
    const token = randomBytes(32).toString('hex')
    const digest = createHash('sha256').update(token).digest('hex')
    s.db.prepare('INSERT INTO demo_slots(username,role,key_hash) VALUES (?,?,?)').run(username, 'STUDENT', digest)
    s.db.prepare('INSERT INTO demo_users(id,username,display_name,student_code) VALUES (?,?,?,?)')
      .run(id, username, username, studentCode)
    s.db.prepare('INSERT INTO demo_sessions VALUES (?,?,?,?,?)')
      .run(id, digest, randomBytes(32).toString('hex'), 4102444800, 4102444800)
    return { token, studentCode }
  })
  const revision = revisionFixture(s, { approved: false })
  s.db.prepare("UPDATE languages SET template='' WHERE revision_id=?").run(revision)
  s.db.prepare('INSERT INTO tests VALUES (?,?,?,?,?,?,?,?,?)')
    .run(randomUUID(), revision, 2, 'HIDDEN', 'hidden fixture', 'private expected output', 'MOCK', 1, 1)
  s.db.prepare('INSERT INTO tests VALUES (?,?,?,?,?,?,?,?,?)')
    .run(randomUUID(), revision, 3, 'PUBLIC', 'not selected', 'unused', 'MOCK', 1, 0)
  s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
  const { body: classroom } = await s.call('teacher', '/classes', { method: 'POST', body: { name: 'Synthetic limits' } })
  const delivery = await s.call('teacher', '/deliveries', { method: 'POST', body: {
    ...schedule(s, revision, classroom.id), student_codes: students.map(student => student.studentCode),
  } })
  assert.equal(delivery.status, 201)
  const calls = []
  const background = []
  const env = {
    DB: s.DB, IDE_RUN_CONCURRENCY: '1', IDE_RUN_CLASS_ID: classroom.id, IDE_JUDGE_API_KEY: 'mock-candidate',
    JUDGE_API_KEY: 'mock-legacy', JUDGE_QA114_RUN_TEST_KEY: 'mock-scoped',
    QA114_RUN_TEST_SESSION: { delivery_id: randomUUID(), max_runs: 20 },
    JUDGE_PRIVATE: { fetch() { assert.fail('Legacy / QA114 Judge must not be called') } },
    IDE_JUDGE_PRIVATE: { async fetch(url, init) {
      assert.equal(init.method, 'POST')
      const request = JSON.parse(init.body)
      calls.push(request)
      const custom = await beforeReturn(request)
      if (custom instanceof Response) return custom
      const { run_id, mode, test_cases } = request
      return Response.json(mode === 'RUN_CODE' ? { run_id, mode, box_status: 'RELEASED', status: 'DONE', output: 'mock output' } : {
        run_id, mode, box_status: 'RELEASED', status: 'DONE', passed: test_cases.length, total: test_cases.length,
        test_results: test_cases.map(({ test_case_id }) => ({ test_case_id, verdict: 'AC' })),
      })
    } },
  }
  const worker = createWorker()
  async function call(index, { body, runId, key = randomUUID(), assignment = false, deliveryId = delivery.body.id } = {}) {
    const url = 'https://local.example/api/v2/deliveries/' + deliveryId +
      (assignment ? '' : '/runs' + (runId ? '/' + runId : ''))
    const token = index === 'teacher' ? s.people.teacher.token : students[index]?.token
    const response = await worker.fetch(new Request(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: 'https://local.example', ...(token && { Authorization: 'Bearer ' + token }),
        'Content-Type': 'application/json', 'Idempotency-Key': key,
      },
      body: body && JSON.stringify(body),
    }), env, { waitUntil: promise => background.push(promise) })
    return { status: response.status, body: await response.json() }
  }
  const sizes = () => s.db.prepare(`SELECT count(*) total,
    count(CASE WHEN state='PROCESSING' AND ide_started_at IS NULL THEN 1 END) waiting,
    count(CASE WHEN state='PROCESSING' AND ide_started_at IS NOT NULL THEN 1 END) running FROM runs`).get()
  const assertIsolated = () => assert.equal(s.db.prepare(
    "SELECT count(*) n FROM events WHERE action='RUN_TEST_QA114_RESERVED'",
  ).get().n, 0)
  return { s, call, calls, background, sizes, assertIsolated, env,
    scheduled: () => worker.scheduled({}, env) }
}

test('20 waiting + 1 running across both modes, then an overflow request can be retried', async t => {
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  const f = await fixture(t, 22, async request => {
    if (request.input === 'hold') {
      entered.resolve()
      await release.promise
    }
  })
  const first = await f.call(0, { body: { ...code, input: 'hold' } })
  assert.equal(first.status, 202)
  assert.equal((await f.call(0, { runId: first.body.run_id })).body.status, 'QUEUED')
  await entered.promise
  const requests = Array.from({ length: 21 }, (_, index) => ({
    index: index + 1, body: index % 2 ? code : publicTest, key: randomUUID(),
  }))
  let overflow
  let admitted
  try {
    const results = await Promise.all(requests.map(async req => ({ req, result: await f.call(req.index, req) })))
    admitted = results.filter(x => x.result.status === 202)
    const rejected = results.filter(x => x.result.status === 429)
    assert.equal(admitted.length, 20)
    assert.equal(rejected.length, 1)
    assert.equal(rejected[0].result.body.code, 'IDE_QUEUE_FULL')
    overflow = rejected[0].req
    assert.deepEqual({ ...f.sizes() }, { total: 21, waiting: 20, running: 1 })
    assert.equal(f.calls.length, 1)
  } finally {
    release.resolve()
    await Promise.all(f.background)
  }
  await f.call(admitted[0].req.index, { runId: admitted[0].result.body.run_id })
  await Promise.all(f.background)
  assert.equal(f.sizes().waiting, 19)
  const retry = await f.call(overflow.index, overflow)
  assert.equal(retry.status, 202)
  assert.equal(f.sizes().waiting, 20)
  assert.equal(f.sizes().total, 22)
  f.assertIsolated()
})

test('6 new runs per rolling minute total across both modes with a 59s/60s boundary', async t => {
  const f = await fixture(t, 2)
  const origin = f.s.db.prepare('SELECT unixepoch() now').get().now
  const runs = []
  for (let index = 0; index < 6; index++) {
    const request = { body: index % 2 ? publicTest : code, key: randomUUID() }
    const result = await f.call(0, request)
    assert.equal(result.status, 202)
    runs.push({ request, runId: result.body.run_id })
    await f.call(0, { runId: result.body.run_id })
    await Promise.all(f.background)
    assert.equal((await f.call(0, { runId: result.body.run_id })).body.status, 'DONE')
  }
  for (const body of [code, publicTest]) {
    const denied = await f.call(0, { body })
    assert.equal(denied.status, 429)
    assert.equal(denied.body.code, 'LIMIT_REACHED')
  }
  assert.equal(f.sizes().total, 6)
  assert.equal(f.calls.length, 6)
  assert.deepEqual((await f.call(0, runs[0].request)).body, { run_id: runs[0].runId })
  assert.equal((await f.call(1, { body: code })).status, 202)
  f.s.advance(59)
  assert.equal(f.s.db.prepare('SELECT unixepoch() now').get().now, origin + 59)
  const blocked = await f.call(0, { body: publicTest })
  assert.equal(blocked.status, 429)
  assert.equal(blocked.body.code, 'LIMIT_REACHED')
  f.s.advance(1)
  assert.equal((await f.call(0, { body: publicTest })).status, 202)
  assert.equal(f.sizes().total, 8)
  f.assertIsolated()
})

test('close while queued rejects the run without a Judge POST, and rejects fresh runs after the deadline', async t => {
  const f = await fixture(t, 1)
  f.s.db.prepare('UPDATE deliveries SET deadline_at=unixepoch()+5,revision=revision+1').run()
  const accepted = await f.call(0, { body: code })
  assert.equal(accepted.status, 202)
  f.s.advance(5)
  const now = f.s.db.prepare('SELECT unixepoch() now').get().now
  t.mock.method(Date, 'now', () => now * 1000)
  assert.equal((await f.call(0, { body: code })).body.code, 'WINDOW_CLOSED')
  assert.equal((await f.call(0, { runId: accepted.body.run_id })).body.status, 'QUEUED')
  await Promise.all(f.background)
  assert.deepEqual((await f.call(0, { runId: accepted.body.run_id })).body, { status: 'FAILED', error_code: 'WINDOW_CLOSED' })
  assert.equal(f.calls.length, 0)
  assert.equal(f.sizes().running, 0)
  f.assertIsolated()
})

test('Cron dispatches an unpolled run and prunes expired queue entries without sending them', async t => {
  const f = await fixture(t, 2)
  const first = await f.call(0, { body: code })
  assert.equal(first.status, 202)
  await f.scheduled()
  assert.deepEqual((await f.call(0, { runId: first.body.run_id })).body, { status: 'DONE', output: 'mock output' })
  const second = await f.call(1, { body: publicTest })
  assert.equal(second.status, 202)
  f.s.advance(901)
  await f.scheduled()
  assert.equal((await f.call(1, { runId: second.body.run_id })).status, 404)
  assert.deepEqual(f.calls.map(call => call.run_id), [first.body.run_id])
  assert.equal(f.sizes().waiting, 0)
  f.assertIsolated()
})

test('recipient cannot be removed while a queued run references it', async t => {
  const f = await fixture(t, 1)
  assert.equal((await f.call(0, { body: code })).status, 202)
  assert.throws(() => f.s.db.exec('DELETE FROM recipients'), /FOREIGN KEY/)
  assert.equal(f.calls.length, 0)
})

test('queue receipt and assignment flag agree with the documented responses', async t => {
  const f = await fixture(t, 1)
  const spec = JSON.parse(readFileSync(new URL('../../../docs/v1.4/review05/OpenAPI-v1.4.json', import.meta.url)))
  const getSchema = id => Object.values(spec.paths).map(path => path.get).find(op => op?.operationId === id)
    .responses['200'].content['application/json'].schema
  const assignment = await f.call(0, { assignment: true })
  assert.equal(assignment.body.ide_queue, true)
  assert.equal(getSchema('openAssignment').properties.ide_queue.type, typeof assignment.body.ide_queue)
  const accepted = await f.call(0, { body: code })
  const receipt = await f.call(0, { runId: accepted.body.run_id })
  assert.equal(receipt.body.status, 'QUEUED')
  assert.ok(getSchema('runStatus').oneOf.some(branch => branch.properties.status.enum.includes(receipt.body.status)))
  await Promise.all(f.background)
})
