import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as list from '../src/mocks/studentList.ts'
import { studentItems } from '../src/mocks/deliveries.ts'

const now = Date.parse('2026-12-21T10:00Z')
const problem = { id: 'sum', title: 'Tính tổng', owner: 'demo', languages: [{ language: 'cpp' }] }
const rooms = ['A', 'B'].map(id => ({ id, name: 'Đại số', owner: 'demo', members: ['001'] }))
const rows = rooms.map(room => ({ id: 'delivery-' + room.id, revision_id: 'sum', class_id: room.id,
  opens_at: new Date(now - 60000).toISOString(), deadline_at: new Date(now + 60000).toISOString() }))
const items = studentItems({ items: [problem], rooms, rows }, '001', now)
const receipts = [{ student: '001', assignmentId: 'delivery-A' }, { student: '002', assignmentId: 'delivery-B' }]
const view = (filters = {}, data = items) => list.studentList(data, receipts, '001', filters)

test('same title and class names keep distinct delivery progress for the signed-in student', () => {
  const result = view()
  assert.equal(result.groups.length, 2)
  assert.deepEqual(result.groups.map(g => g.id), ['B','A'])
  assert.deepEqual(result.groups.map(g => g.submitted), [0,1])
  assert.equal(result.submitted, 1)
  assert.equal(result.total, 2)
  assert.equal(result.groups[0].rows[0].status, 'todo')
})

test('combine accent-insensitive class or title search, language, class and status without changing totals', () => {
  const result = view({ q: ' DAI SO ', language: 'cpp', room: 'B', status: 'todo' })
  assert.equal(result.visible, 1)
  assert.equal(result.groups[0].rows[0].id, 'delivery-B')
  assert.equal(result.total, 2)
  assert.equal(view({ q: 'tinh tong', status: 'submitted' }).visible, 1)
  assert.equal(view({ language: 'python' }).visible, 0)
  assert.equal(view({ room: 'A', status: 'todo' }).visible, 0)
})

test('closed submissions keep their receipt; only missing submissions are overdue', () => {
  const closed = studentItems({ items: [problem], rooms, rows }, '001', now + 60000)
  assert.equal(view({ status: 'missed' }, closed).visible, 1)
  assert.equal(view({ status: 'submitted' }, closed).visible, 1)
  assert.equal(view({ status: 'todo' }, closed).visible, 0)
})

test('nearest pending deadline first, no deadline is not overdue, empty list is valid', () => {
  const result = view({}, [problem, ...items, { ...items[1], id: 'urgent', deadline: new Date(now + 5000).toISOString() }])
  assert.equal(result.groups[0].rows[0].id, 'urgent')
  assert.equal(result.groups.at(-1).name, 'General assignments')
  assert.equal(result.groups.at(-1).rows[0].status, 'todo')
  assert.equal(view({}, []).total, 0)
})
