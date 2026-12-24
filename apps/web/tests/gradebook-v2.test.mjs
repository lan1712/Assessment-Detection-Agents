import test from 'node:test'
import assert from 'node:assert/strict'
import { canEdit, canGrade, confirmBody, statusLabel, needsPoll } from '../src/features/lecturer/gradebook/grading.ts'

const row = { id:'d', revision:2, status:'OPEN', opens_at:new Date(10).toISOString(), deadline_at:new Date(20).toISOString() }
const preview = { delivery_id:'d', revision:2, received:1, eligible:2, will_close:true }

test('schedule freezes at deadline but a closed delivery can still be graded once', () => {
  assert.ok(canEdit(row, 19))
  assert.ok(!canEdit(row, 20))
  assert.ok(canEdit({...row,status:'SCHEDULED'}, 5))
  assert.ok(!canGrade(row, 1, 5))
  assert.ok(!canGrade(row, 0, 15))
  assert.ok(canGrade({...row,status:'CLOSED'}, 1, 21))
  for (const status of ['GRADING','COMPLETED']) {
    assert.ok(!canGrade({...row,status}, 1, 15))
    assert.ok(!canEdit({...row,status}, 15))
  }
})
test('Grade Now binds explicit closure to current delivery, count and revision', () => {
  assert.deepEqual(confirmBody(row, preview, 1), {revision:2,confirm_close:true})
  for (const change of [{delivery_id:'other'}, {revision:1}, {received:0}, {received:2}, {eligible:0}, {will_close:false}])
    assert.throws(()=>confirmBody(row, {...preview,...change}, 1))
})
test('pending, Viva, deadline and published are distinct; do not poll stable states', () => {
  assert.equal(new Set(['WAITING_DEADLINE','PENDING_REVIEW','MEET_LECTURER','PUBLISHED'].map(s=>statusLabel[s])).size,4)
  const stable = ['PUBLISHED','FAILED','HELD','WAITING_DEADLINE','PENDING_REVIEW','MEET_LECTURER'].map(status => ({status}))
  assert.ok(!needsPoll('GRADING', stable))
  assert.ok(!needsPoll('GRADING', []))
  for (const status of ['SUBMITTED','PROCESSING','WAITING_SIMILARITY','GRADING']) {
    const mixed = [...stable, {status}]
    assert.ok(needsPoll('GRADING', mixed))
    for (const batch of ['BLOCKED','AWAITING_REVIEW','COMPLETED']) assert.ok(!needsPoll(batch, mixed))
  }
})
