import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as store from '../src/mocks/sharedStore.ts'
import { change } from '../src/mocks/classes.ts'

function storage() {
  const map = new Map()
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) }
}
test('tabs merge legacy classes without restoring revoked codes or sharing authentication', async () => {
  const shared = storage()
  const first = storage(), second = storage()
  const row = { id: 'A', owner: 'demo', name: 'A', members: [], code: 'ABC' }
  first.setItem(store.roomsKey, JSON.stringify([row]))
  first.setItem('codentity.auth.tab', 'private')
  second.setItem(store.roomsKey, JSON.stringify([row, { ...row, id: 'B', code: 'DEF' }]))
  store.migrateRooms(shared, first)
  assert.equal(shared.getItem('codentity.auth.tab'), null)
  shared.setItem(store.roomsKey, JSON.stringify([{ ...row, code: 'NEW' }]))
  store.migrateRooms(shared, second)
  assert.deepEqual(JSON.parse(shared.getItem(store.roomsKey)).map(r => r.code), ['NEW','DEF'])
  assert.equal(first.getItem(store.roomsKey), null)
  for (const username of ['one','two']) {
    store.updateRooms(shared, rows => change(rows, { role: 'student', username }, { type: 'join', code: 'NEW' }))
  }
  assert.deepEqual(JSON.parse(shared.getItem(store.roomsKey))[0].members, ['one', 'two'])
})

test('assignment migration keeps drafts private and shared receipts unique', () => {
  const local = storage(), tab = storage()
  const item = { id: 'a', owner: 'demo', title: 'A', statement: 'S', format: 'TEXT',
    languages: [{ language: 'cpp', template: '', editable_lines: [] }] }
  const receipt = { student: 'x', assignmentId: 'a', language: 'cpp', filename: 'x.cpp' }
  tab.setItem(store.demoKey, JSON.stringify({ items: [item], drafts: [item], receipts: [receipt] }))
  store.migrateDemo(local, tab)
  store.migrateDemo(local, tab)
  assert.deepEqual(JSON.parse(local.getItem(store.demoKey)), { items: [item], receipts: [receipt] })
  assert.deepEqual(JSON.parse(tab.getItem(store.demoKey)).drafts, [item])
})
