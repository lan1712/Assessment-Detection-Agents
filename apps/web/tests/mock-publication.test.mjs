import test from 'node:test'
import assert from 'node:assert/strict'
import { change, resultFor, worker } from '../src/mocks/publication.ts'
import { runDue, updateReceipt } from '../src/mocks/publicationStore.ts'

const due = '2030-01-01T00:00:00Z'
const assess = scenario => change(undefined, { type: 'ASSESS', scenario, score: 8.25 })
const keep = { type: 'KEEP', feedback: 'Good' }
const adjust = { type: 'ADJUST', score: 0, reason: 'private', feedback: 'See notes' }
const revoke = { type: 'REVOKE', reason: 'private' }

test('deadline does not reveal a score until Worker commits; invalid saved grades fail closed', () => {
  const low = assess('low')
  assert.deepEqual(resultFor(low, due, Date.parse(due)), { status: 'GRADING' })
  assert.deepEqual(resultFor({ ...low, method: 'KEEP', score: 11 }, due), { status: 'FAILED' })
  assert.deepEqual(resultFor({ ...low, scenario: 'medium', method: 'AUTO', score: 9 }, due), { status: 'FAILED' })
})

test('only an eligible low result is published at the deadline; revoke prevents replay', () => {
  const low = assess('low')
  assert.equal(resultFor(low, due).status, 'WAITING_DEADLINE')
  assert.equal(worker(low, due, Date.parse(due)-1), low)
  assert.equal(worker(low, undefined, Date.now()), low)
  const auto = worker(low, due, Date.parse(due))
  assert.equal(auto.method, 'AUTO')
  assert.equal(resultFor(auto, due).final_score, 8.25)
  assert.equal(worker(auto, due, Date.parse(due)), auto)
  const revoked = change(auto, revoke)
  assert.deepEqual(resultFor(revoked, due), { status: 'PENDING_REVIEW' })
  assert.equal(worker(revoked, due, Date.parse(due)), revoked)
  assert.throws(() => change(revoked, { type: 'HOLD' }))
  assert.equal(change(revoked, keep).method, 'KEEP')
})

test('hold blocks manual and automatic decisions and release does not bypass Viva', () => {
  for (const scenario of ['low', 'medium', 'high', 'NO_PEER']) {
    const held = change(assess(scenario), { type: 'HOLD' })
    assert.deepEqual(resultFor(held, due), { status: 'HELD' })
    assert.equal(worker(held, due, Date.parse(due)), held)
    assert.throws(() => change(held, keep))
    const released = change(held, { type: 'RELEASE' })
    if (scenario !== 'low') assert.equal(worker(released, due, Date.parse(due)), released)
    if (scenario === 'high') {
      assert.equal(resultFor(released, due).status, 'MEET_LECTURER')
      assert.throws(() => change(released, keep))
      const published = change(released, { ...keep, viva: true })
      assert.throws(() => change(published, adjust))
      assert.throws(() => change(change(published, revoke), keep))
    } else assert.equal(change(released, keep).method, 'KEEP')
  }
})

test('validate reasons, scores and action order; strip stale scores and private notes', () => {
  const medium = assess('medium')
  assert.throws(() => change(undefined, keep))
  assert.throws(() => change(medium, revoke))
  assert.throws(() => change(medium, { ...adjust, reason: ' ' }))
  for (const score of [-1, 10.01, 1.234, NaN]) assert.throws(() => change(medium, { ...adjust, score }))
  const published = change(medium, keep)
  assert.throws(() => change(published, keep))
  assert.throws(() => change(published, { ...revoke, reason: '' }))
  const updated = change(published, adjust)
  const result = resultFor(updated, due)
  assert.equal(result.final_score, 0)
  assert.equal(result.teacher_feedback, 'See notes')
  assert.doesNotMatch(JSON.stringify(result), /private|risk|scenario/)
  assert.deepEqual(resultFor(change(updated, revoke), due), { status: 'PENDING_REVIEW' })
})

test('worker commits once for eligible owned receipts only, including MANUAL deliveries', () => {
  const data = { items: [{ id: 'a', owner: '', title: 'Sum' }],
    rooms: [{ id: 'r', owner: 'teacher', name: 'Lab', members: ['s'] }],
    rows: [{ id: 'd', class_id: 'r', revision_id: 'a', deadline_at: due, mode: 'MANUAL' }] }
  const receipt = { assignmentId: 'd', student: 's', language: 'cpp', assessment: assess('low') }
  const tick = (owner, time) => runDue(data, [receipt], owner, time)
  const time = Date.parse(due)
  assert.equal(tick('other', time), 0)
  assert.equal(tick('teacher', time - 1), 0)
  assert.equal(tick('teacher', time), 1)
  assert.equal(receipt.assessment.method, 'AUTO')
  assert.equal(tick('teacher', time), 0)
})

test('writes reject stale versions, other lecturers and wrong delivery', () => {
  const data = { items: [{ id: 'a', owner: 'teacher', title: 'Lab' }], rooms: [], rows: [] }
  const receipt = { assignmentId: 'a', student: '001', language: 'cpp' }
  const save = (owner, id) => updateReceipt(data, [receipt], owner, id, '001', 0, { type: 'ASSESS', scenario: 'medium', score: 8 })
  assert.throws(() => save('other', 'a'))
  assert.throws(() => save('teacher', 'b'))
  save('teacher', 'a')
  assert.throws(() => save('teacher', 'a'), /changed/)
})
