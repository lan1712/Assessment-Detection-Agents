import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import worker from './worker.mjs'
import { setup, gradedFixture } from './v14-test-support.mjs'

test('a revoked synthetic score can be regraded once per revision and stays unpublished', async (t) => {
  const s = setup({ entrypoint: worker })
  t.after(s.close)
  const f = await gradedFixture(s, { simulatorSamples: true })
  const delivery = '/deliveries/' + f.delivery
  const path = delivery + '/submissions/' + f.submission
  const teacher = (route, body, key) => s.call('teacher', path + route, { method: 'POST', body, key })
  assert.equal((await teacher('/review', { decision: 'KEEP', revision: 0, viva_confirmed: false })).status, 200)
  assert.equal((await teacher('/review', { decision: 'REVOKE', revision: 1, private_reason: 'Synthetic QA' })).status, 200)
  const key = randomUUID()
  const [accepted, stale] = await Promise.all([
    teacher('/regrade', { revision: 2 }, key),
    teacher('/regrade', { revision: 2 }),
  ])
  assert.deepEqual([accepted.status, stale.status].sort(), [200, 409])
  const current = s.db.prepare('SELECT revision,ready,evidence_hash FROM evaluations WHERE submission_id=?').get(f.submission)
  assert.equal(current.revision, 3)
  assert.equal(current.ready, 1)
  assert.notEqual(current.evidence_hash, 'd'.repeat(64))
  assert.equal(s.db.prepare('SELECT count(*) n FROM jobs WHERE submission_id=? AND generation=2').get(f.submission).n, 3)
  if (accepted.status === 200) assert.deepEqual((await teacher('/regrade', { revision: 2 }, key)).body, accepted.body)
  assert.equal((await teacher('/review', { decision: 'KEEP', revision: 2, viva_confirmed: false })).status, 409)
  s.advance(7200)
  await worker.scheduled(null, { DB: s.DB })
  assert.deepEqual((await s.call('alice', delivery + '/result/me')).body, { status: 'PENDING_REVIEW' })
  assert.equal(s.db.prepare('SELECT count(*) n FROM decisions WHERE submission_id=?').get(f.submission).n, 2)
  assert.equal((await teacher('/review', { decision: 'KEEP', revision: 3, viva_confirmed: false })).status, 200)
})

test('regrade stays disabled until the isolated database receives its migration', async (t) => {
  const s = setup({ entrypoint: worker, regradeMigration: false })
  t.after(s.close)
  const f = await gradedFixture(s, { simulatorSamples: true })
  const delivery = '/deliveries/' + f.delivery
  const path = delivery + '/submissions/' + f.submission
  const teacher = (route, body) => s.call('teacher', path + route, { method: 'POST', body })
  assert.equal((await teacher('/review', { decision: 'KEEP', revision: 0, viva_confirmed: false })).status, 200)
  assert.equal((await teacher('/review', { decision: 'REVOKE', revision: 1, private_reason: 'Synthetic QA' })).status, 200)
  const gradebook = await s.call('teacher', delivery + '/gradebook')
  assert.equal(gradebook.body.find(row => row.submission_id === f.submission).can_regrade, false)
  const disabled = await teacher('/regrade', { revision: 2 })
  assert.equal(disabled.status, 409)
  assert.equal(disabled.body.code, 'REGRADE_UNAVAILABLE')
  assert.deepEqual((await s.call('alice', delivery + '/result/me')).body, { status: 'PENDING_REVIEW' })
})
