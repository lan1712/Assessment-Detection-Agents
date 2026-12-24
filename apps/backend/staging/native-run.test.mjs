import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorker } from './worker.mjs'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'
import { samples, statement } from '../../../contracts/staging-samples.mjs'

for (const lookup of ['python', 'cpp', 'found', 'missing', 'wrong ID', 'closed', 'failed', 'pending']) {
  test('Native RUN_CODE: ' + lookup, async (t) => {
    const s = setup()
    t.after(s.close)
    const revision = revisionFixture(s, { approved: false })
    s.db.prepare('UPDATE revisions SET statement=? WHERE id=?').run(statement, revision)
    s.db
      .prepare('INSERT INTO languages VALUES (?,?,?,?,?)')
      .run(revision, 'python', 'SYNTHETIC', '', '[]')
    s.db.prepare("UPDATE languages SET template='' WHERE revision_id=?").run(revision)
    s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
    const classroom = await s.call('teacher', '/classes', {
      method: 'POST',
      body: { name: 'Synthetic' },
    })
    const delivery = await s.call('teacher', '/deliveries', {
      method: 'POST',
      body: { ...schedule(s, revision, classroom.body.id), student_codes: ['0001', '0002'] },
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
