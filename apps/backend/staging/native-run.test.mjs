import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createWorker } from './worker.mjs'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'
import { samples, statement } from '../../../contracts/staging-samples.mjs'

async function fixture(t, problemStatement = statement, studentCodes = ['0001', '0002']) {
  const s = setup()
  t.after(s.close)
  const revision = revisionFixture(s, { approved: false })
  s.db.prepare('UPDATE revisions SET statement=? WHERE id=?').run(problemStatement, revision)
  s.db.prepare('INSERT INTO languages VALUES (?,?,?,?,?)').run(revision, 'python', 'SYNTHETIC', '', '[]')
  s.db.prepare("UPDATE languages SET template='' WHERE revision_id=?").run(revision)
  const add = s.db.prepare('INSERT INTO tests VALUES (?,?,?,?,?,?,?,?,?)')
  add.run(crypto.randomUUID(), revision, 2, 'HIDDEN', 'hidden', 'secret', 'MOCK', 1, 1)
  add.run(crypto.randomUUID(), revision, 3, 'PUBLIC', 'unselected', 'unused', 'MOCK', 1, 0)
  add.run(crypto.randomUUID(), revision, 4, 'PUBLIC', '2 3', '5', 'MOCK', 1, 1)
  s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
  const classroom = await s.call('teacher', '/classes', {
    method: 'POST',
    body: { name: 'Synthetic' },
  })
  const delivery = await s.call('teacher', '/deliveries', {
    method: 'POST',
    body: { ...schedule(s, revision, classroom.body.id), student_codes: studentCodes },
  })
  assert.equal(delivery.status, 201)
  const totals = () =>
    s.db
      .prepare(
        'SELECT (SELECT count(*) FROM submissions) AS submissions, (SELECT count(*) FROM jobs) AS jobs',
      )
      .get()
  const before = totals()
  const calls = []

  const worker = createWorker()
  const origin = 'https://local.example'
  const url = origin + '/api/v2/deliveries/' + delivery.body.id + '/runs'
  const headers = {
    Origin: origin,
    Authorization: 'Bearer ' + s.people.alice.token,
    'Content-Type': 'application/json',
    'Idempotency-Key': crypto.randomUUID(),
  }
  return { s, worker, headers, url, calls, before, totals }
}

for (const lookup of ['python', 'cpp', 'found', 'missing', 'wrong ID', 'closed', 'failed', 'pending']) {
  test('Native RUN_CODE: ' + lookup, async (t) => {
    const { s, worker, headers, url, calls, before, totals } = await fixture(t)
    const language = lookup === 'cpp' ? 'cpp' : 'python'
    const body = JSON.stringify({
      mode: 'RUN_CODE',
      input: '2 3',
      language,
      source_code: samples[language][0],
    })
    let runId
    const env = {
      DB: s.DB,
      JUDGE_API_KEY: 'test-only',
      JUDGE_PRIVATE: {
        async fetch(url, init) {
          calls.push({ url, ...init })
          if (init.method === 'POST') {
            runId = JSON.parse(init.body).run_id
            if (lookup === 'closed')
              return Response.json({ error: 'EXECUTION_DISABLED' }, { status: 503 })
            if (lookup === 'pending')
              return Response.json(
                { run_id: runId, mode: 'RUN_CODE', status: 'PROCESSING' },
                { status: 202 },
              )
            if (['found', 'missing', 'wrong ID'].includes(lookup)) throw new TypeError('Response lost')
            if (lookup === 'failed')
              return Response.json({
                run_id: runId,
                mode: 'RUN_CODE',
                status: 'FAILED',
                error_code: 'TIME_LIMIT',
              })
          }
          if (lookup === 'missing') return new Response(null, { status: 404 })
          return Response.json({
            run_id: lookup === 'wrong ID' ? crypto.randomUUID() : runId,
            mode: 'RUN_CODE',
            status: 'DONE',
            output: 'judge output',
          })
        },
      },
    }
    const post = () => worker.fetch(new Request(url, { method: 'POST', headers, body }), env)
    const [response, concurrent] = await Promise.all([post(), post()])
    assert.equal(concurrent.status, 202)
    assert.deepEqual(await concurrent.json(), { run_id: runId })
    assert.equal(response.status, 202)
    assert.deepEqual(await response.json(), { run_id: runId })
    assert.deepEqual(await (await post()).json(), { run_id: runId })
    const get = () => worker.fetch(new Request(url + '/' + runId, { headers }), env)
    if (lookup === 'pending') {
      assert.deepEqual(await (await get()).json(), { status: 'PROCESSING' })
      s.advance(3)
    }
    const result = await (await get()).json()
    const failure = {
      closed: 'EXECUTION_DISABLED',
      failed: 'TIME_LIMIT',
      missing: 'RUN_OUTCOME_UNKNOWN',
      'wrong ID': 'RUN_OUTCOME_UNKNOWN',
    }[lookup]
    assert.deepEqual(
      result,
      failure ? { status: 'FAILED', error_code: failure } : { status: 'DONE', output: 'judge output' },
    )
    assert.deepEqual(await (await get()).json(), result)
    assert.equal(calls.filter((c) => c.method === 'POST').length, 1)
    assert.equal(calls.length, ['pending', 'found', 'missing', 'wrong ID'].includes(lookup) ? 2 : 1)
    assert.deepEqual(JSON.parse(calls[0].body), { ...JSON.parse(body), run_id: runId })
    for (const call of calls) {
      assert.equal(call.headers['X-Internal-API-Key'], 'test-only')
      assert.equal(call.redirect, 'error')
      assert.equal(
        call.url,
        'http://judge.internal/internal/v1/runs' + (call.method === 'GET' ? '/' + runId : ''),
      )
    }
    assert.equal(new Set(calls.map((c) => c.headers['X-Request-ID'])).size, calls.length)
    const foreign = await worker.fetch(
      new Request(url + '/' + runId, {
        headers: { ...headers, Authorization: 'Bearer ' + s.people.bob.token },
      }),
      env,
    )
    assert.equal(foreign.status, 404)
    if (lookup === 'python') {
      for (let i = 1; i < 6; i++) {
        headers['Idempotency-Key'] = crypto.randomUUID()
        assert.equal((await post()).status, 202)
      }
      headers['Idempotency-Key'] = crypto.randomUUID()
      assert.equal((await post()).status, 429)
      assert.equal(calls.length, 6)
      s.advance(61)
      assert.equal((await post()).status, 202)
    }
    assert.deepEqual(totals(), before)
  })
}

for (const scenario of [
  'cpp',
  'python',
  'lost',
  'wrong order',
  'wrong total',
  'wrong passed',
  'wrong mode',
  'closed',
  'timeout',
]) {
  test('Native RUN_TEST: ' + scenario, async (t) => {
    const { s, worker, headers, url, calls, before, totals } = await fixture(t)
    let payload
    const env = {
      DB: s.DB,
      JUDGE_API_KEY: 'fixture',
      JUDGE_PRIVATE: {
        async fetch(path, init) {
          calls.push(init.method)
          if (init.method === 'POST') {
            payload = JSON.parse(init.body)
            if (scenario === 'lost') throw new TypeError('lost')
            if (scenario === 'closed')
              return Response.json({ error: 'EXECUTION_DISABLED' }, { status: 503 })
          }
          const { run_id, mode, test_cases } = payload
          if (scenario === 'timeout')
            return Response.json({ run_id, mode, status: 'FAILED', error_code: 'TIME_LIMIT' })
          const test_results = test_cases.map(({ test_case_id }, i) => ({
            test_case_id,
            verdict: i ? 'WA' : 'AC',
          }))
          if (scenario === 'wrong order') test_results.reverse()
          return Response.json({
            run_id,
            mode: scenario === 'wrong mode' ? 'RUN_CODE' : mode,
            status: 'DONE',
            passed: scenario === 'wrong passed' ? 2 : 1,
            total: scenario === 'wrong total' ? 3 : 2,
            test_results,
          })
        },
      },
    }
    const language = scenario === 'cpp' ? 'cpp' : 'python'
    const body = { mode: 'RUN_TEST', language, source_code: samples[language][0] }
    const post = (data) =>
      worker.fetch(new Request(url, { method: 'POST', headers, body: JSON.stringify(data) }), env)
    assert.equal((await post({ ...body, test_cases: [] })).status, 400)
    assert.equal((await post({ ...body, input: '1' })).status, 400)
    const response = await post(body)
    assert.equal(response.status, 202)
    const { run_id } = await response.json()
    assert.deepEqual(
      payload.test_cases.map((c) => [c.input, c.expected_output]),
      [
        ['1', '1'],
        ['2 3', '5'],
      ],
    )
    assert.equal(payload.run_id, run_id)
    assert.equal(payload.mode, 'RUN_TEST')
    assert.equal(payload.language, language)
    assert.equal(payload.input, undefined)
    assert.deepEqual(await (await post(body)).json(), { run_id })
    const result = await worker.fetch(new Request(url + '/' + run_id, { headers }), env)
    const error = scenario.startsWith('wrong')
      ? 'RUN_OUTCOME_UNKNOWN'
      : { closed: 'EXECUTION_DISABLED', timeout: 'TIME_LIMIT' }[scenario]
    assert.deepEqual(
      await result.json(),
      error ? { status: 'FAILED', error_code: error } : { status: 'DONE', passed: 1, total: 2 },
    )
    assert.deepEqual(calls, scenario === 'lost' ? ['POST', 'GET'] : ['POST'])
    assert.deepEqual(totals(), before)
  })
}

test('QA114 RUN_TEST enforces scope, dedicated identity and atomic session limit', async t => {
  const { s, worker, headers, url } = await fixture(t)
  const delivery = s.db.prepare('SELECT id, revision_id, class_id FROM deliveries').get()
  const source = samples.python[1]
  const { hash } = await import('./core.mjs')
  const session = {
    username: 'alice', delivery_id: delivery.id, revision_id: delivery.revision_id,
    source_sha256: await hash(source), expires_at: s.db.prepare('SELECT unixepoch() n').get().n + 300,
    max_runs: 20,
  }
  let calls = 0
  const env = {
    DB: s.DB, QA114_RUN_TEST_SESSION: session, JUDGE_API_KEY: 'general', JUDGE_QA114_RUN_TEST_KEY: 'scoped',
    IDE_JUDGE_API_KEY: 'candidate',
    IDE_JUDGE_PRIVATE: { fetch() { assert.fail('QA114 must use the original Judge') } },
    JUDGE_PRIVATE: { async fetch(_url, init) {
      assert.equal(init.headers['X-Internal-API-Key'], 'scoped')
      calls++
      const { run_id, mode, test_cases } = JSON.parse(init.body)
      return Response.json({ run_id, mode, status: 'DONE', total: test_cases.length, passed: test_cases.length,
        test_results: test_cases.map(({ test_case_id }) => ({ test_case_id, verdict: 'AC' })) })
    } },
  }
  const post = ({ code = source, token = s.people.alice.token, language = 'python', key = crypto.randomUUID() } = {}) =>
    worker.fetch(new Request(url, {
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer ' + token, 'Idempotency-Key': key },
      body: JSON.stringify({ mode: 'RUN_TEST', language, source_code: code }),
    }), env)
  const rejected = async (promise, code) => assert.equal((await (await promise).json()).code, code)
  await rejected(post({ token: s.people.bob.token }), 'RUN_TEST_SCOPE_DENIED')
  await rejected(post({ code: source + '\n' }), 'RUN_TEST_SCOPE_DENIED')
  await rejected(post({ language: 'cpp', code: samples.cpp[0] }), 'RUN_TEST_SCOPE_DENIED')
  session.delivery_id = crypto.randomUUID()
  await rejected(post(), 'RUN_TEST_SCOPE_DENIED')
  session.delivery_id = delivery.id
  env.IDE_RUN_CLASS_ID = delivery.class_id
  session.revision_id = crypto.randomUUID()
  await rejected(post(), 'RUN_TEST_SCOPE_DENIED')
  session.revision_id = delivery.revision_id
  env.JUDGE_QA114_RUN_TEST_KEY = 'general'
  await rejected(post(), 'JUDGE_UNAVAILABLE')
  env.JUDGE_QA114_RUN_TEST_KEY = 'scoped'
  assert.equal(calls, 0)
  for (let batch = 0; batch < 3; batch++) {
    for (let i = 0; i < 6; i++) assert.equal((await post()).status, 202)
    s.advance(61)
  }
  const key = crypto.randomUUID()
  const reserved = await post({ key })
  assert.equal(reserved.status, 202)
  const results = await Promise.all([post({ key }), post(), post()])
  assert.equal(results.filter(r => r.status === 429).length, 1)
  assert.deepEqual(await results[0].json(), await reserved.json())
  assert.equal(calls, 20)
  const use = s.db.prepare("SELECT count(*) n FROM events WHERE action='RUN_TEST_QA114_RESERVED'").get()
  assert.equal(use.n, 20)
  s.advance(117)
  await rejected(post(), 'RUN_TEST_SESSION_EXPIRED')
  assert.equal(calls, 20)
})

for (const deferred of [false, true]) test('IDE queue runs two students in order and deduplicates clicks (' +
  (deferred ? 'async Judge' : 'sync Judge') + ')', async t => {
  const { s, worker, headers, url, before, totals } = await fixture(t, 'New synthetic IDE exercise')
  s.db.exec(readFileSync(new URL('./migrations/0004-ide-run-queue.sql', import.meta.url), 'utf8'))
  const delivery = s.db.prepare('SELECT class_id FROM deliveries').get()
  const calls = []
  const lookups = []
  let completeFirst
  let entered
  const started = new Promise(resolve => { entered = resolve })
  const env = {
    DB: s.DB, IDE_RUN_CLASS_ID: delivery.class_id, IDE_RUN_CONCURRENCY: deferred ? undefined : 'invalid',
    JUDGE_API_KEY: 'legacy', JUDGE_QA114_RUN_TEST_KEY: 'qa114', IDE_JUDGE_API_KEY: 'candidate',
    JUDGE_PRIVATE: { fetch() { assert.fail('Legacy Judge must not be called by the IDE queue') } },
    IDE_JUDGE_PRIVATE: { async fetch(_url, init) {
      assert.equal(init.headers['X-Internal-API-Key'], 'candidate')
      if (init.method === 'GET') {
        lookups.push(_url.split('/').at(-1))
        return Response.json({ run_id: lookups.at(-1), mode: 'RUN_CODE', status: 'DONE', output: 'alice\n',
          box_status: 'RELEASED' })
      }
      calls.push(JSON.parse(init.body))
      const { run_id, mode, test_cases } = calls.at(-1)
      if (mode === 'RUN_CODE') {
        entered()
        await new Promise(resolve => { completeFirst = resolve })
        if (deferred) return Response.json({ run_id, mode, status: 'PROCESSING', box_status: 'BUSY' }, { status: 202 })
        return Response.json({ run_id, mode, status: 'DONE', output: 'alice\n', box_status: 'RELEASED' })
      }
      assert.deepEqual(test_cases.map(test => test.input), ['1', '2 3'])
      return Response.json({ run_id, mode, status: 'DONE', passed: 2, total: 2, box_status: 'RELEASED',
        test_results: test_cases.map(({ test_case_id }) => ({ test_case_id, verdict: 'AC' })) })
    } },
  }
  const work = []
  const call = (actor, suffix = '', body, key = crypto.randomUUID()) => worker.fetch(
    new Request(url + suffix, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, Authorization: 'Bearer ' + s.people[actor].token, 'Idempotency-Key': key },
      body: body && JSON.stringify(body),
    }), env, { waitUntil: promise => work.push(promise) },
  )
  const code = { language: 'python', mode: 'RUN_CODE', input: 'custom\ninput', source_code: 'print("alice")' }
  const tests = { language: 'python', mode: 'RUN_TEST', source_code: 'print("bob")' }
  const key = crypto.randomUUID()
  const duplicateKey = crypto.randomUUID()
  const [first, duplicate, replay] = await Promise.all([
    call('alice', '', code, key), call('alice', '', code, duplicateKey), call('alice', '', code, key),
  ])
  assert.deepEqual([first.status, duplicate.status, replay.status], [202, 202, 202])
  const alice = (await first.json()).run_id
  assert.deepEqual(await duplicate.json(), { run_id: alice })
  assert.deepEqual(await replay.json(), { run_id: alice })
  assert.equal((await call('alice', '', tests)).status, 409)
  assert.equal((await call('outsider', '', code)).status, 404)
  const [second, concurrentAlice] = await Promise.all([
    call('bob', '', tests), call('alice', '', code, crypto.randomUUID()),
  ])
  assert.equal(second.status, 202)
  assert.deepEqual(await concurrentAlice.json(), { run_id: alice })
  const bob = (await second.json()).run_id
  assert.equal((await call('bob', '/' + alice)).status, 404)
  assert.deepEqual(await (await call('alice', '/' + alice)).json(), { status: 'QUEUED' })
  await started
  try {
    assert.deepEqual(await (await call('alice', '/' + alice)).json(), { status: 'PROCESSING' })
    assert.deepEqual(await (await call('bob', '/' + bob)).json(), { status: 'QUEUED' })
    await work.at(-1)
    assert.equal(calls.length, 1)
  } finally {
    completeFirst()
  }
  await Promise.all(work)
  if (deferred) {
    s.advance(3)
    assert.deepEqual(await (await call('alice', '/' + alice)).json(), { status: 'PROCESSING' })
    await Promise.all(work)
  } else {
    assert.deepEqual(await (await call('bob', '/' + bob)).json(), { status: 'QUEUED' })
    await Promise.all(work)
  }
  assert.deepEqual(await (await call('alice', '/' + alice)).json(), { status: 'DONE', output: 'alice\n' })
  assert.deepEqual(await (await call('bob', '/' + bob)).json(), { status: 'DONE', passed: 2, total: 2 })
  assert.deepEqual(await (await call('alice', '', code, duplicateKey)).json(), { run_id: alice })
  assert.deepEqual(calls.map(run => run.run_id), [alice, bob])
  assert.deepEqual(lookups, deferred ? [alice] : [])
  assert.equal(calls[0].input, 'custom\ninput')
  assert.equal(s.db.prepare('SELECT count(*) n FROM runs').get().n, 2)
  assert.equal(s.db.prepare('SELECT count(*) n FROM runs WHERE source_code IS NOT NULL').get().n, 0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action='RUN_TEST_QA114_RESERVED'").get().n, 0)
  assert.deepEqual(totals(), before)
})

test('IDE uses the four Judge box states independently for two slots and three students', async t => {
  const { s, worker, headers, url } = await fixture(t, 'Two-slot IDE exercise', ['0001', '0002', '0003'])
  s.db.exec(readFileSync(new URL('./migrations/0004-ide-run-queue.sql', import.meta.url), 'utf8'))
  const classId = s.db.prepare('SELECT class_id FROM deliveries').get().class_id
  const posts = [], lookups = [], fences = [], work = []
  const posted = new Map()
  const replies = new Map()
  const env = {
    DB: s.DB, IDE_RUN_CLASS_ID: classId, IDE_RUN_CONCURRENCY: '2', IDE_JUDGE_API_KEY: 'candidate',
    JUDGE_API_KEY: 'legacy', JUDGE_QA114_RUN_TEST_KEY: 'qa114',
    JUDGE_PRIVATE: { fetch() { assert.fail('Candidate touched the original Judge') } },
    IDE_JUDGE_PRIVATE: { async fetch(path, init) {
      assert.equal(init.headers['X-Internal-API-Key'], 'candidate')
      if (path.endsWith('/fence')) {
        fences.push(path.split('/').at(-2))
        return Response.json({ error: 'unavailable' }, { status: 503 })
      }
      if (init.method === 'GET') {
        const runId = path.split('/').at(-1)
        lookups.push(runId)
        return replies.get(runId)?.() ?? new Response(null, { status: 404 })
      }
      const run = JSON.parse(init.body)
      posts.push(run.run_id)
      posted.set(run.run_id, run)
      if (run.input === 'third') {
        return Response.json({ run_id: run.run_id, mode: run.mode, status: 'DONE', output: 'third output',
          box_status: 'RELEASED' })
      }
      return Response.json({ run_id: run.run_id, mode: run.mode, status: 'PROCESSING', box_status: 'BUSY' }, { status: 202 })
    } },
  }
  const call = async (actor, body, runId) => {
    const response = await worker.fetch(new Request(url + (runId ? '/' + runId : ''), {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, Authorization: 'Bearer ' + s.people[actor].token, 'Idempotency-Key': crypto.randomUUID() },
      body: body && JSON.stringify(body),
    }), env, { waitUntil: promise => work.push(promise) })
    return { status: response.status, body: await response.json() }
  }
  const status = async (actor, runId) => (await call(actor, undefined, runId)).body
  const flush = async () => { await Promise.all(work.splice(0)) }
  const first = { language: 'cpp', mode: 'RUN_CODE', input: 'first', source_code: 'int main() {}' }
  const second = { language: 'python', mode: 'RUN_TEST', source_code: 'print(5)' }
  const third = { ...first, input: 'third' }
  const requested = await Promise.all([call('alice', first), call('bob', second)])
  assert.deepEqual(requested.map(r => r.status), [202, 202])
  const [a, b] = requested.map(r => r.body.run_id)
  const queued = await call('outsider', third)
  assert.equal(queued.status, 202)
  const c = queued.body.run_id
  assert.equal((await status('outsider', c)).status, 'QUEUED')
  await flush()
  assert.deepEqual(new Set(posts), new Set([a, b]))
  assert.equal(posts.length, 2)
  assert.equal(posted.get(a).language, 'cpp')
  assert.equal(posted.get(b).language, 'python')
  assert.equal((await status('alice', a)).status, 'PROCESSING')
  assert.equal((await status('bob', b)).status, 'PROCESSING')

  const { test_cases } = posted.get(b)
  const done = { run_id: b, mode: 'RUN_TEST', status: 'DONE',
    passed: test_cases.length, total: test_cases.length,
    test_results: test_cases.map(({ test_case_id }) => ({ test_case_id, verdict: 'AC' })) }
  replies.set(b, () => Response.json({ ...done, box_status: 'BUSY' }))
  replies.set(a, () => Response.json({ run_id: a, mode: 'RUN_CODE', status: 'PROCESSING', box_status: 'BUSY' }))
  s.advance(59)
  assert.deepEqual(await status('alice', a), { status: 'PROCESSING' })
  await flush()
  assert.deepEqual(new Set(lookups), new Set([a, b]))
  assert.equal(lookups.length, 2)
  assert.deepEqual(fences, [])
  const unknown = { status: 'FAILED', error_code: 'RUN_OUTCOME_UNKNOWN' }
  s.advance(1)
  // The GET lease from second 59 is still held. The receipt deadline is independent.
  assert.deepEqual(await status('alice', a), unknown)
  s.advance(1)
  assert.deepEqual(await status('alice', a), unknown)
  assert.deepEqual(await status('bob', b), { status: 'DONE', passed: 2, total: 2 })
  assert.equal((await status('outsider', c)).status, 'QUEUED')
  await flush()
  assert.equal(posts.length, 2)
  assert.equal((await call('alice', first)).body.code, 'IDE_RUN_ACTIVE')

  const lease = s.db.prepare('SELECT ide_released_at FROM runs WHERE id=?')
  for (const reply of [
    () => Response.json({ ...done, box_status: 'QUARANTINED' }),
    () => Response.json({ ...done, box_status: 'UNKNOWN' }),
    () => Response.json(done),
    () => Response.json({ ...done, status: 'RELEASED' }),
    () => Response.json({ ...done, box_status: 'RELEASED', run_id: c }),
    () => Response.json({ ...done, box_status: 'RELEASED', mode: 'RUN_CODE' }),
    () => Response.json({ ...done, box_status: 'RELEASED' }, { status: 503 }),
    () => Response.json({ ...done, box_status: 'RELEASED' }, { status: 202 }),
    () => Response.json({ ...done, box_status: 'RELEASED', status: 'PROCESSING' }),
  ]) {
    replies.set(b, reply)
    s.advance(12)
    assert.equal((await status('outsider', c)).status, 'QUEUED')
    await flush()
    assert.equal(lease.get(b).ide_released_at, null)
    assert.equal(posts.length, 2)
  }
  replies.set(b, () => Response.json({ run_id: b, mode: 'RUN_TEST', box_status: 'RELEASED' }))
  s.advance(12)
  await status('outsider', c)
  await flush()
  assert.deepEqual(await status('bob', b), { status: 'DONE', passed: 2, total: 2 })
  assert.deepEqual(await status('outsider', c), { status: 'DONE', output: 'third output' })
  assert.equal(posts.at(-1), c)
  assert.equal(posts.length, 3)
  assert.equal(lease.get(a).ide_released_at, null)

  // The ordinary expiry cleanup must leave an unreleased claim in D1.
  s.db.prepare('UPDATE runs SET expires_at=unixepoch() WHERE id=?').run(a)
  await worker.scheduled({}, env)
  assert.equal(lease.get(a).ide_released_at, null)
  s.advance(12)
  replies.set(a, () => Response.json({ run_id: a, mode: 'RUN_CODE', status: 'DONE', output: 'late', box_status: 'RELEASED' }))
  await worker.scheduled({}, env)
  const settled = s.db.prepare('SELECT state,output,ide_released_at FROM runs WHERE id=?').get(a)
  assert.equal(settled.state, 'FAILED')
  assert.equal(settled.output, null)
  assert.notEqual(settled.ide_released_at, null)
  assert.equal(posts.length, 3)
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action='RUN_TEST_QA114_RESERVED'").get().n, 0)
})

for (const lostAck of [false, true]) test('IDE fence blocks a delayed POST' +
  (lostAck ? ' and recovers from a lost acknowledgement' : ''), async t => {
  const { s, worker, headers, url } = await fixture(t, 'IDE fence exercise', ['0001', '0002', '0003'])
  s.db.exec(readFileSync(new URL('./migrations/0004-ide-run-queue.sql', import.meta.url), 'utf8'))
  const classId = s.db.prepare('SELECT class_id FROM deliveries').get().class_id
  const executionRequests = [], executed = [], fences = [], work = []
  const ledger = new Map()
  let delayedPost, finishSecond = false
  const boxReply = (runId, entry) => Response.json({
    run_id: runId, mode: entry.mode, box_status: entry.boxStatus, ...entry.result,
  })
  function acceptExecution(run) {
    if (ledger.has(run.run_id)) return Response.json({ error_code: 'RUN_ID_FENCED' }, { status: 409 })
    executed.push(run.run_id)
    const entry = run.mode === 'RUN_TEST'
      ? { mode: run.mode, boxStatus: 'BUSY', result: { status: 'PROCESSING' }, cases: run.test_cases }
      : { mode: run.mode, boxStatus: 'RELEASED', result: { status: 'DONE', output: 'third finished' } }
    ledger.set(run.run_id, entry)
    return boxReply(run.run_id, entry)
  }
  const env = {
    DB: s.DB, IDE_RUN_CLASS_ID: classId, IDE_RUN_CONCURRENCY: '2', IDE_JUDGE_API_KEY: 'candidate',
    JUDGE_API_KEY: 'legacy', JUDGE_QA114_RUN_TEST_KEY: 'qa114',
    JUDGE_PRIVATE: { fetch() { assert.fail('Candidate touched the original Judge') } },
    IDE_JUDGE_PRIVATE: { async fetch(path, init) {
      assert.equal(init.headers['X-Internal-API-Key'], 'candidate')
      if (init.method === 'GET') {
        const runId = path.split('/').at(-1)
        const entry = ledger.get(runId)
        if (!entry || (lostAck && entry.fenced)) return Response.json({}, { status: 404 })
        if (entry.cases && finishSecond) {
          return boxReply(runId, { ...entry, boxStatus: 'RELEASED', result: {
            status: 'DONE', passed: entry.cases.length, total: entry.cases.length,
            test_results: entry.cases.map(({ test_case_id }) => ({ test_case_id, verdict: 'AC' })),
          } })
        }
        return boxReply(runId, entry)
      }
      assert.equal(init.method, 'POST')
      assert.equal(init.headers['Content-Type'], 'application/json')
      const body = JSON.parse(init.body)
      if (path.endsWith('/fence')) {
        const runId = path.split('/').at(-2)
        fences.push({ runId, body })
        const entry = ledger.get(runId)
        if (entry && entry.mode !== body.mode) return Response.json({}, { status: 409 })
        if (!entry) ledger.set(runId, { mode: body.mode, boxStatus: 'RELEASED', fenced: true })
        if (lostAck && fences.length === 1) throw new TypeError('Fence response lost after saving the lock')
        return boxReply(runId, ledger.get(runId))
      }
      executionRequests.push(body.run_id)
      if (body.input === 'delay') {
        delayedPost = body
        throw new TypeError('Execution POST delayed before delivery to Judge')
      }
      return acceptExecution(body)
    } },
  }
  const call = async (actor, body, runId) => {
    const response = await worker.fetch(new Request(url + (runId ? '/' + runId : ''), {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, Authorization: 'Bearer ' + s.people[actor].token, 'Idempotency-Key': crypto.randomUUID() },
      body: body && JSON.stringify(body),
    }), env, { waitUntil: promise => work.push(promise) })
    return { status: response.status, body: await response.json() }
  }
  const status = async (actor, runId) => (await call(actor, undefined, runId)).body
  const flush = async () => { await Promise.all(work.splice(0)) }
  const source = { language: 'cpp', source_code: 'int main() {}' }
  const requested = await Promise.all([
    call('alice', { ...source, mode: 'RUN_CODE', input: 'delay' }),
    call('bob', { language: 'python', source_code: 'print(5)', mode: 'RUN_TEST' }),
  ])
  requested.push(await call('outsider', { ...source, mode: 'RUN_CODE', input: 'third' }))
  assert.deepEqual(requested.map(r => r.status), [202, 202, 202])
  const [a, b, c] = requested.map(r => r.body.run_id)
  assert.equal((await status('outsider', c)).status, 'QUEUED')
  await flush()
  assert.equal(delayedPost.run_id, a)
  assert.deepEqual(executed, [b])
  assert.equal(executionRequests.length, 2)

  s.advance(8)
  await status('outsider', c)
  await flush()
  s.advance(11)
  assert.equal((await status('alice', a)).status, 'PROCESSING')
  await flush()
  assert.deepEqual(fences, [])
  s.advance(1)
  await status('outsider', c)
  await flush()
  const fence = { runId: a, body: { mode: 'RUN_CODE' } }
  assert.deepEqual(fences, [fence])
  assert.equal(ledger.get(a).fenced, true)
  assert.equal(acceptExecution(delayedPost).status, 409)
  assert.ok(!executed.includes(a))
  const unknown = { status: 'FAILED', error_code: 'RUN_OUTCOME_UNKNOWN' }
  assert.deepEqual(await status('alice', a), { status: 'PROCESSING' })
  if (lostAck) {
    assert.equal((await status('outsider', c)).status, 'QUEUED')
    await flush()
    assert.deepEqual(executed, [b])
    s.advance(12)
    await status('outsider', c)
    await flush()
    assert.deepEqual(fences, [fence, fence])
  }
  assert.deepEqual(await status('outsider', c), { status: 'DONE', output: 'third finished' })
  assert.deepEqual(executed, [b, c])
  assert.equal(executionRequests.filter(id => id === a).length, 1)
  assert.equal(executionRequests.filter(id => id === c).length, 1)
  s.advance(lostAck ? 27 : 39)
  assert.deepEqual(await status('alice', a), { status: 'PROCESSING' })
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action='RUN_FAILED:RUN_OUTCOME_UNKNOWN'").get().n, 0)
  s.advance(1)
  assert.deepEqual(await status('alice', a), unknown)
  // A background lookup alone must also expire a busy run without releasing it.
  s.advance(12)
  await worker.scheduled({}, env)
  const reservation = s.db.prepare('SELECT state,ide_released_at FROM runs WHERE id=?').get(b)
  assert.equal(reservation.state, 'FAILED')
  assert.equal(reservation.ide_released_at, null)
  finishSecond = true
  s.advance(12)
  await status('bob', b)
  await flush()
  assert.deepEqual(await status('bob', b), unknown)
  assert.deepEqual(await status('alice', a), unknown)
  assert.equal(s.db.prepare('SELECT count(*) n FROM runs WHERE ide_started_at IS NOT NULL AND ide_released_at IS NULL')
    .get().n, 0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action='RUN_TEST_QA114_RESERVED'").get().n, 0)
})
