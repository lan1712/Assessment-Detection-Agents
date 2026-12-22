import test from 'node:test'
import assert from 'node:assert/strict'
import { lecturerRows, filterGrades, exampleGrades } from '../src/mocks/gradebook.ts'

test('only owned deliveries and own standalone assignments expose submission metadata', () => {
  const rooms = ['one', 'two', 'other'].map(id => ({ id, name: 'Lab', owner: id === 'other' ? 'b' : 'a', members: ['001'] }))
  const items = [{ id: 'sum', owner: '', title: 'Sum' }, { id: 'mine', owner: 'a', title: 'Mine' },
    { id: 'theirs', owner: 'b', title: 'Theirs' }]
  const rows = rooms.map(room => ({ id: room.id, class_id: room.id, revision_id: 'sum' }))
  rows.push({ id: 'wrong', class_id: 'one', revision_id: 'theirs' })
  const receipts = ['sum', 'mine', 'theirs', 'one', 'two', 'other', 'wrong'].map(assignmentId =>
    ({ assignmentId, student: '001', language: 'cpp', final_score: 10 }))
  receipts.push({ assignmentId: 'one', student: 'removed', language: 'python' })
  const empty = lecturerRows({ rooms, items, rows }, [], 'a')
  assert.deepEqual(empty.contexts.map(c => c.delivery).sort(), ['mine', 'one', 'two'])
  assert.deepEqual(empty.rows, [])
  const result = lecturerRows({ rooms, items, rows }, receipts, 'a').rows
  assert.deepEqual(result.map(row => row.delivery).sort(), ['mine', 'one', 'two'])
  assert.ok(result.every(row => row.status === 'SUBMITTED' && !('final_score' in row)))
  assert.equal(filterGrades(result, new URLSearchParams('room=one&assignment=sum')).visible.length, 1)
  assert.equal(filterGrades(result, new URLSearchParams('room=other')).visible.length, 0)
})

test('waiting, held and grading stay out of manual review; no peer is not low risk', () => {
  const query = new URLSearchParams('queue=manual')
  const { visible, counts } = filterGrades(exampleGrades, query)
  assert.deepEqual(visible.map(row => row.status).sort(), ['MEET_LECTURER', 'PENDING_REVIEW', 'PENDING_REVIEW'])
  assert.equal(counts.manual, 3)
  assert.equal(counts.waiting, 1)
  assert.equal(counts.held, 1)
  query.set('risk', 'NO_PEER')
  const peers = filterGrades(exampleGrades, query)
  assert.equal(peers.visible.length, 1)
  assert.equal(peers.visible[0].risk, null)
  assert.equal(peers.counts.waiting, 0)
  query.set('risk', 'low')
  assert.equal(filterGrades(exampleGrades, query).visible.length, 0)
})

test('search and language apply before counts, unknown queue falls back to all', () => {
  const rows = exampleGrades.slice(0, 2).map((r, i) => ({ ...r, title: 'Đồ thị', language: i ? 'cpp' : 'python' }))
  const result = filterGrades(rows, new URLSearchParams('q=do+thi&language=cpp&queue=invalid'))
  assert.deepEqual(result.visible, [rows[1]])
  assert.equal(result.counts.all, 1)
})
