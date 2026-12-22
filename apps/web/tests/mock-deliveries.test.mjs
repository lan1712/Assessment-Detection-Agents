import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as d from '../src/mocks/deliveries.ts'

const now = Date.parse('2026-12-21T10:00:00Z')
const rooms = ['A', 'B'].map(id => ({ id, name: id, owner: 'teacher', members: ['001'] }))
const item = { id: 'sum', owner: 'teacher', title: 'Sum' }
const context = { rooms, items: [item], rows: [], owner: 'teacher' }
const one = { class_id: 'A', revision_id: 'sum', mode: 'AUTO', opens_at: new Date(now).toISOString(),
  deadline_at: new Date(now + 60000).toISOString() }
const two = { ...one, mode: 'MANUAL', class_id: 'B', deadline_at: new Date(now + 120000).toISOString() }

test('one assignment in two classes has distinct delivery IDs, modes and deadlines', () => {
  const { rows } = d.assign(context, [one, two], now)
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].id, rows[1].id)
  assert.deepEqual(rows.map(row => d.phase(row, now + 60000)), ['Closed','Open'])
  assert.equal(d.phase(rows[1], now + 120000), 'Closed')
  assert.equal(d.phase(rows[0], now - 1), 'Scheduled')
  assert.deepEqual(d.parseSchedule(JSON.stringify(rows)), rows)
  assert.throws(() => d.parseSchedule('[{}]'))
})

test('invalid or duplicate deliveries fail per class without duplicating successful ones', () => {
  const result = d.assign(context, [one, one, { ...two, deadline_at: one.opens_at }], now)
  assert.equal(result.rows.length, 1)
  assert.equal(result.errors.length, 2)
  for (const bad of [{ ...one, opens_at: 'bad' }, { ...one, mode: 'invalid' }, { ...one, class_id: 'C' }])
    assert.equal(d.assign(context, [bad], now).rows.length, 0)
  assert.equal(d.assign({ ...context, owner: 'other' }, [one], now).rows.length, 0)
  assert.equal(d.assign({ ...context, items: [{ ...item, owner: 'other' }] }, [one], now).rows.length, 0)
})

test('schedule edits enforce ownership, deadline and revision; only one class changes', () => {
  const { rows } = d.assign(context, [one, two], now)
  const edit = { id: rows[0].id, revision: rows[0].revision, mode: 'MANUAL', deadline_at: two.deadline_at }
  const update = d.reschedule({ ...context, rows }, edit, now)
  assert.equal(update[0].revision, rows[0].revision + 1)
  assert.equal(update[0].mode, 'MANUAL')
  assert.deepEqual(update[1], rows[1])
  assert.throws(() => d.reschedule({ ...context, rows: update }, edit, now))
  assert.throws(() => d.reschedule({ ...context, rows, owner: 'other' }, edit, now))
  assert.throws(() => d.reschedule({ ...context, rows }, edit, now + 60000))
  assert.throws(() => d.reschedule({ ...context, rows }, { ...edit, deadline_at: one.opens_at }, now))
})

test('members see only their deliveries; no standalone bypass or early submission', () => {
  const { rows } = d.assign(context, [one, two], now)
  const data = { ...context, rows }
  assert.deepEqual(d.studentItems(data, 'outsider', now), [])
  assert.deepEqual(d.studentItems(data, '001', now - 1), [])
  const items = d.studentItems(data, '001', now + 60000)
  assert.deepEqual(items.map(i => i.id), rows.map(r => r.id))
  assert.equal(items[0].closed, true)
  assert.equal(items[1].closed, false)
  assert.deepEqual(d.studentItems({ ...data, rooms: [] }, '001', now), [])
  assert.deepEqual(d.studentItems({ ...context, items: [{ ...item, classOnly: true }] }, '001', now), [])
})
