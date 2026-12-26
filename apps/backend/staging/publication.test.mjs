import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, gradedFixture, revisionFixture, schedule } from './v14-test-support.mjs'
import { hash } from './core.mjs'
import { samples, statement } from '../../../contracts/staging-samples.mjs'
import worker from './worker.mjs'
import { tick } from './grading.mjs'

const keep = { decision: 'KEEP', revision: 0, viva_confirmed: false }
test('scheduled simulation creates a low-risk evaluation with the evaluation run column present', async t => {
  const s = setup()
  t.after(s.close)
  s.db.exec('ALTER TABLE evaluations ADD COLUMN evaluation_run_id TEXT')
  const revision = revisionFixture(s, { approved: false })
  s.db.prepare('UPDATE revisions SET statement=? WHERE id=?').run(statement, revision)
  s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
  const classroom = await s.call('teacher', '/classes', { method: 'POST', body: { name: 'Scheduled QA' } })
  const delivery = await s.call('teacher', '/deliveries', {
    method: 'POST',
    body: schedule(s, revision, classroom.body.id, { student_codes: ['0001', '0002'], mode: 'AUTO' }),
  })
  assert.equal(delivery.status, 201)
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  for (const [i, student] of ['alice', 'bob'].entries()) {
    const source = samples.cpp[i], digest = await hash(source)
    s.db.prepare('INSERT INTO submissions VALUES (?,?,?,?,?,?,?,unixepoch())')
      .run(ids[i], delivery.body.id, s.people[student].id, revision, 'cpp', source, digest)
  }
  s.db.prepare("INSERT INTO batches VALUES (?,?,'GRADE_NOW',unixepoch(),?,2)")
    .run(crypto.randomUUID(), delivery.body.id, 'b'.repeat(64))
  await tick(s.DB)
  const row = s.db.prepare('SELECT risk,ready,evaluation_run_id FROM evaluations WHERE submission_id=?').get(ids[0])
  assert.equal(row?.risk, 'low')
  assert.equal(row.ready, 1)
  assert.equal(row.evaluation_run_id, null)
})
async function fixture(t, options) {
  const s = setup()
  t.after(s.close)
  const f = await gradedFixture(s, options)
  const base = '/api/v2/deliveries/' + f.delivery
  async function call(actor, path, body, key = crypto.randomUUID()) {
    const headers = { Authorization: 'Bearer ' + s.people[actor].token, Origin: 'https://local.example' }
    const req = new Request('https://local.example' + base + path, body ? {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    } : { headers })
    const res = await worker.fetch(req, { DB: s.DB })
    assert.equal(res.headers.get('Cache-Control'), 'no-store')
    return { status: res.status, data: await res.json() }
  }
  const path = '/submissions/' + f.submission
  return {
    ...s, ...f, run: () => tick(s.DB),
    read: (actor = 'alice') => call(actor, '/result/me'),
    review: (body, actor = 'teacher', key) => call(actor, path + '/review', body, key),
    hold: (hold, revision) => call('teacher', path + '/hold', { hold, revision }),
    count: () => s.db.prepare('SELECT count(*) n FROM decisions WHERE submission_id=?').get(f.submission).n,
  }
}

test('AC11 low waits for server deadline, revoke hides score until owner republishes', async t => {
  const s = await fixture(t)
  s.db.exec('ALTER TABLE decisions ADD COLUMN evaluation_run_id TEXT')
  assert.equal((await s.review({ ...keep, decision: 'AUTO' })).status, 400)
  assert.equal((await s.review(keep, 'alice')).status, 403)
  assert.equal((await s.review(keep, 'otherTeacher')).status, 404)
  await s.run()
  assert.deepEqual((await s.read()).data, { status: 'WAITING_DEADLINE' })
  s.advance(3600)
  assert.deepEqual((await s.read()).data, { status: 'GRADING' })
  await Promise.all([s.run(), s.run()])
  assert.equal(s.count(), 1)
  assert.equal((await s.read()).data.final_score, 8.25)
  assert.equal((await s.review({ decision: 'REVOKE', revision: 1, private_reason: 'private' })).status, 200)
  await s.run()
  const login = await worker.fetch(new Request('https://local.example/api/v1/auth/login', {
    method: 'POST', headers: { Origin: 'https://local.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: s.people.alice.password }),
  }), { DB: s.DB })
  assert.equal(login.status, 200)
  s.people.alice.token = (await login.json()).data.access_token
  for (let i = 0; i < 2; i++) assert.deepEqual((await s.read()).data, { status: 'PENDING_REVIEW' })
  assert.equal((await s.review({ ...keep, decision: 'ADJUST', revision: 2, final_score: 7, private_reason: 'private' })).status, 200)
  assert.deepEqual((await s.read()).data, { status: 'PUBLISHED', final_score: 7, ai_feedback: 'Synthetic AI feedback' })
  assert.equal((await s.read('bob')).data.final_score, 8.25)
  assert.equal((await s.read('outsider')).status, 404)
})

for (const options of [{ risk: 'medium' }, { peer: false }]) {
  test('AC11 manual only ' + (options.risk ?? 'NO_PEER'), async t => {
    const s = await fixture(t, options)
    s.advance(3600)
    await s.run()
    assert.equal(s.count(), 0)
    const key = crypto.randomUUID()
    const results = await Promise.all([s.review(keep, 'teacher', key), s.review(keep)])
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
    assert.equal((await s.review(keep, 'teacher', key)).status, 409)
    assert.equal(s.count(), 1)
    assert.equal(s.db.prepare('SELECT count(*) n FROM events WHERE resource_id=?').get(s.submission).n, 1)
  })
}

test('AC11 high needs confirmed Viva with valid lines even after release', async t => {
  const s = await fixture(t, { risk: 'high' })
  s.advance(3600)
  await s.run()
  assert.equal(s.count(), 0)
  assert.equal((await s.hold(true, 0)).status, 200)
  assert.equal((await s.hold(false, 1)).status, 200)
  s.db.prepare(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,result_hash)
    VALUES (?,?,1,'VIVA',?,'SUCCEEDED',unixepoch(),3,?)`).run(crypto.randomUUID(), 'VIVA:' + s.submission, s.submission, 'a'.repeat(64))
  const confirmed = { ...keep, revision: 2, viva_confirmed: true }
  for (const i of [1, 2]) s.db.prepare("INSERT INTO viva VALUES (?,?,'Q','A','[{}]')").run(s.submission, i)
  assert.equal((await s.review(confirmed)).status, 409)
  s.db.prepare('UPDATE viva SET evidence_lines=?').run('[{"from_line":1,"to_line":1}]')
  assert.equal((await s.review({ ...keep, revision: 2 })).data.code, 'INCOMPLETE_EVIDENCE')
  assert.equal((await s.review(confirmed)).status, 200)
  s.db.prepare(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts)
    VALUES (?,?,2,'VIVA',?,'QUEUED',unixepoch(),3)`).run(crypto.randomUUID(), 'VIVA:' + s.submission, s.submission)
  assert.equal((await s.review({ ...confirmed, revision: 3, decision: 'ADJUST', final_score: 6, private_reason: 'retry' })).status, 409)
  assert.equal(s.count(), 1)
})

for (const [stage, code] of [['JUDGE','JUDGE_UNAVAILABLE'], ['ASSESS','INVALID_EVIDENCE']]) {
  test('AC11 rejects stale ready flag after ' + code, async t => {
    const s = await fixture(t)
    s.db.prepare(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,error_code)
      VALUES (?,?,2,?,?,'FAILED',unixepoch(),3,?)`).run(crypto.randomUUID(), stage + ':' + s.submission, stage, s.submission, code)
    s.advance(3600)
    await s.run()
    assert.equal(s.count(), 0)
    assert.equal((await s.review(keep)).status, 409)
    assert.equal(s.count(), 0)
  })
}

test('AC11 hold commits between review read and batch, then Worker runs', async t => {
  const s = await fixture(t)
  s.advance(3600)
  const batch = s.DB.batch
  s.DB.batch = async ops => {
    s.DB.batch = batch
    assert.equal((await s.hold(true, 0)).status, 200)
    await s.run()
    return batch(ops)
  }
  assert.equal((await s.review(keep)).status, 409)
  assert.equal(s.count(), 0)
  assert.deepEqual((await s.read()).data, { status: 'HELD' })
  assert.equal((await s.review({ ...keep, revision: 1 })).data.code, 'HELD')
})

test('AC11 Worker commits first, stale hold cannot leave a receipt or event', async t => {
  const s = await fixture(t)
  s.advance(3600)
  const batch = s.DB.batch
  s.DB.batch = async ops => {
    s.DB.batch = batch
    await s.run()
    return batch(ops)
  }
  assert.equal((await s.hold(true, 0)).status, 409)
  assert.equal(s.count(), 1)
  assert.equal(s.db.prepare('SELECT held FROM evaluations WHERE submission_id=?').get(s.submission).held, 0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action LIKE '%/hold'").get().n, 0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM requests WHERE method_path LIKE '%/hold'").get().n, 0)
})

test('AC11 last batch write fails and rolls back both decision and history', async t => {
  const s = await fixture(t, { risk: 'medium' })
  s.db.exec(`CREATE TRIGGER reject_receipt BEFORE INSERT ON requests
    BEGIN SELECT RAISE(ABORT,'STALE_TEST'); END`)
  assert.equal((await s.review(keep)).status, 409)
  assert.equal(s.count(), 0)
  assert.equal(s.db.prepare('SELECT count(*) n FROM events WHERE resource_id=?').get(s.submission).n, 0)
  assert.deepEqual((await s.read()).data, { status: 'PENDING_REVIEW' })
})

test('AC11 missing hash between evidence check and commit blocks manual and AUTO', async t => {
  const s = await fixture(t)
  const batch = s.DB.batch
  s.DB.batch = async ops => {
    s.DB.batch = batch
    s.db.prepare("UPDATE jobs SET result_hash=NULL WHERE submission_id=? AND stage='STATIC'").run(s.submission)
    return batch(ops)
  }
  assert.equal((await s.review(keep)).status, 409)
  s.advance(3600)
  await s.run()
  assert.equal(s.count(), 0)
})
