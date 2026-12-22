import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as classes from '../src/mocks/classes.ts'

const teacher = { role: 'lecturer', username: 'Demo' }
const student = { role: 'student', username: '00123' }
const create = (name = 'Group A') => classes.change([], teacher, { type: 'create', name })

test('only the owner can see, rename or manage a class', () => {
  const rows = create(' Group A ')
  const id = rows[0].id
  const other = { ...teacher, username: 'other' }
  assert.equal(rows[0].name, 'Group A')
  assert.deepEqual(classes.mine(rows, other), [])
  assert.throws(() => create('  '))
  const rename = { type: 'rename', id, name: 'Evening' }
  for (const actor of [student, other]) assert.throws(() => classes.change(rows, actor, rename))
  assert.equal(classes.change(rows, teacher, rename)[0].name, 'Evening')
  assert.equal(rows[0].name, 'Group A')
})

test('rotate codes, join once, preserve zeros and hide roster from student after reload', () => {
  let rows = create()
  const { id } = rows[0]
  const issue = () => classes.change(rows, teacher, { type: 'issue', id })
  rows = issue()
  const old = rows[0].code
  rows = issue()
  const join = code => classes.change(rows, student, { type: 'join', code })
  assert.throws(() => join(old))
  assert.throws(() => join(''))
  rows = join(rows[0].code.toLowerCase())
  assert.throws(() => join(rows[0].code))
  const saved = classes.parseClasses(JSON.stringify(rows))
  assert.deepEqual(classes.mine(saved, student), [{ id, name: 'Group A' }])
  assert.deepEqual(saved[0].members, ['00123'])
  assert.deepEqual(classes.mine(saved, { ...student, username: '123' }), [])
})

test('bulk add is atomic and removal withdraws membership and old join code', () => {
  let rows = create()
  const { id } = rows[0]
  const add = codes => classes.change(rows, teacher, { type: 'add', id, codes })
  rows = add('00123, DemoB\nDemoC')
  assert.throws(() => add('demob, new'))
  assert.throws(() => add('x, X'))
  assert.deepEqual(rows[0].members, ['00123', 'demob', 'democ'])
  rows = classes.change(rows, teacher, { type: 'issue', id })
  const code = rows[0].code
  rows = classes.change(rows, teacher, { type: 'remove', id, member: '00123' })
  assert.deepEqual(classes.mine(rows, student), [])
  assert.throws(() => classes.change(rows, student, { type: 'join', code }))
  assert.throws(() => classes.parseClasses('[{}]'))
})
