import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'
import { samples, statement } from '../../../contracts/staging-samples.mjs'
import { createWorker } from './worker.mjs'

for (const scenario of [
  'python',
  'cpp',
  'wrong identity',
  'wrong test',
  'wrong count',
  'disabled',
  'timeout',
  'missing secret',
]) {
  test('Frozen Native Judge: ' + scenario, async (t) => {
    const s = setup()
    t.after(s.close)
    const lang = scenario === 'cpp' ? 'cpp' : 'python'
    const rev = revisionFixture(s, { approved: false })
    s.db.prepare("UPDATE languages SET template='',language=? WHERE revision_id=?").run(lang, rev)
    s.db
      .prepare(
        "INSERT INTO tests VALUES (?,?,2,'HIDDEN','private input','private answer','MOCK',1,1)",
      )
      .run(crypto.randomUUID(), rev)
    s.db
      .prepare('UPDATE revisions SET statement=?,approved_at=unixepoch() WHERE id=?')
      .run(statement, rev)
    const c = await s.call('teacher', '/classes', { method: 'POST', body: { name: 'Synthetic' } })
    const delivery = await s.call('teacher', '/deliveries', {
      method: 'POST',
      body: { ...schedule(s, rev, c.body.id), student_codes: ['0001'] },
    })
    const id = delivery.body.id
    const path = '/deliveries/' + id
    const form = new FormData()
    form.set('language', lang)
    form.set('file', new File([samples[lang][0]], lang === 'cpp' ? 'a.cpp' : 'a.py'))
    const receipt = await createWorker().fetch(
      new Request('https://local.example/api/v2' + path + '/submissions', {
        method: 'POST',
        headers: {
          Origin: 'https://local.example',
          Authorization: 'Bearer ' + s.people.alice.token,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: form,
      }),
      { DB: s.DB },
    )
    const accepted = await receipt.json()
    assert.equal(receipt.status, 201)
    assert.equal(s.db.prepare('SELECT count(*) n FROM jobs').get().n, 0)
    const calls = []
    const env = {
      DB: s.DB,
      JUDGE_GRADE_DELIVERY: id,
      JUDGE_DEPLOYMENT_EPOCH: crypto.randomUUID(),
      JUDGE_API_KEY: scenario === 'missing secret' ? undefined : 'fixture',
      JUDGE_PRIVATE: {
        async fetch(url, init) {
          const p = JSON.parse(init.body)
          calls.push({ url, init, p })
          if (scenario === 'disabled')
            return Response.json({ error: 'EXECUTION_DISABLED' }, { status: 503 })
          if (scenario === 'timeout') throw Error('unknown')
          const { source_code, test_cases, language, ...identity } = p
          const data = {
            ...identity,
            passed_tests: 1,
            total_tests: 2,
            passed_weight: '1.00',
            total_weight: '2.00',
            overall_verdict: 'WA',
            compilation_status: 'SUCCESS',
            test_results: test_cases.map((tc, i) => ({
              test_case_id: tc.test_case_id,
              verdict: i ? 'WA' : 'AC',
            })),
          }
          if (scenario === 'wrong identity') data.job_id = crypto.randomUUID()
          if (scenario === 'wrong test') data.test_results.reverse()
          if (scenario === 'wrong count') data.passed_tests = 2
          return Response.json({ success: true, data })
        },
      },
    }
    const worker = createWorker()
    const origin = 'https://local.example'
    const res = await worker.fetch(
      new Request(origin + '/api/v2' + path + '/grade-now', {
        method: 'POST',
        headers: {
          Origin: origin,
          Authorization: 'Bearer ' + s.people.teacher.token,
          'Idempotency-Key': crypto.randomUUID(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          revision: s.db.prepare('SELECT revision FROM deliveries WHERE id=?').get(id).revision,
          confirm_close: true,
        }),
      }),
      env,
    )
    assert.equal(res.status, 202, await res.text())
    await Promise.all([worker.scheduled(null, env), worker.scheduled(null, env)])
    await worker.scheduled(null, env)
    const jobs = s.db.prepare('SELECT * FROM jobs').all()
    assert.equal(jobs.length, 1)
    const [job] = jobs
    assert.equal(job.provider, 'NATIVE')
    assert.equal(calls.length, scenario === 'missing secret' ? 0 : 1)
    if (calls.length) {
      const [{ p, init, url }] = calls
      assert.equal(url, 'http://judge.internal/internal/v1/judge')
      assert.equal(init.headers['X-Internal-API-Key'], 'fixture')
      assert.ok(init.headers['X-Request-ID'])
      assert.equal(p.job_id, job.id)
      assert.equal(p.submission_id, accepted.submission_id)
      assert.equal(p.test_cases[1].input, 'private input')
      assert.equal(p.language, lang)
    }
    if (['python', 'cpp'].includes(scenario)) {
      assert.equal(job.state, 'SUCCEEDED')
      assert.equal(JSON.parse(job.evidence_json).passed_tests, 1)
      assert.doesNotMatch(job.evidence_json, /private|fixture|source_code|test_results/)
    } else assert.equal(job.state, 'BLOCKED')
    assert.equal(s.db.prepare('SELECT count(*) n FROM evaluations').get().n, 0)
  })
}
