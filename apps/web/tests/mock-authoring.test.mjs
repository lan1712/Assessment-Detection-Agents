import { test } from 'node:test'
import assert from 'node:assert/strict'
import { studentItems } from '../src/mocks/deliveries.ts'
import { parseDemo } from '../src/mocks/languages.ts'

const item = { id:'x', owner:'t', title:'Sum', statement:'Sum two integers', format:'TEXT',
  languages:[{ language:'python', template:'', editable_lines:[] }] }
const criterion = { key:'logic', description:'Correct output', points:'9.99' }
const rubric = [criterion, { key:'style', description:'Clear names', points:'0.01' }]
const sample = { id:'1', input:'1 2', expected_output:'3', visibility:'PUBLIC', verified:true, selected:true }
const secret = { ...sample, id:'2', input:'private', visibility:'HIDDEN' }
const grading = { rubric, tests:[sample, secret] }
const now = Date.parse('2026-12-21T10:00Z')

test('changing the problem invalidates prior verification without losing test content', async () => {
  const { resetVerification } = await import('../src/mocks/authoring.ts')
  assert.deepEqual(resetVerification(grading.tests), grading.tests.map(t => ({ ...t, verified:false, selected:false })))
  assert.ok(sample.verified)
})

test('student projection whitelists only public I/O for direct and class delivery', () => {
  const rooms = [{ id:'r', owner:'t', members:['s'], name:'Class' }]
  const delivery = { id:'d', class_id:'r', revision_id:'x', opens_at:new Date(now).toISOString(), deadline_at:new Date(now+60000).toISOString() }
  for (const rows of [[], [delivery]]) {
    const [view] = studentItems({ items:[{ ...item, grading }], rows, rooms }, 's', now)
    assert.deepEqual(view.public_tests, [{ input:'1 2', expected_output:'3' }])
    assert.ok(!('grading' in view))
    assert.ok(!JSON.stringify(view).includes('private'))
  }
})

test('drafts retain incomplete grading, but malformed data and unverified approvals are rejected', () => {
  const draft = { ...item, authoring:{ rubric:[], tests:[{ ...sample, verified:false, selected:false }] } }
  assert.deepEqual(parseDemo(JSON.stringify({ items:[{ ...item, grading }], drafts:[draft], receipts:[] })).drafts,[draft])
  assert.throws(() => parseDemo(JSON.stringify({ items:[], drafts:[{...draft,authoring:{}}], receipts:[] })))
  for (const change of [{verified:false},{selected:false},{visibility:'unknown'}]) {
    assert.throws(() => parseDemo(JSON.stringify({ items:[{ ...item, grading:{rubric, tests:[{...sample,...change}]} }], receipts:[] })))
  }
})

test('rubric requires unique trimmed keys, descriptions and positive hundredths totaling ten', async () => {
  const { rubricError, totalPoints } = await import('../src/mocks/authoring.ts')
  assert.equal(totalPoints(rubric), 1000)
  assert.equal(rubricError(rubric), '')
  for (const change of [{points:'0'}, {points:'9.991'}, {points:'9.98'}, {points:'1e1'}, {key:' style '}, {description:' '}]) {
    assert.ok(rubricError([{...criterion,...change},rubric[1]]))
  }
})

test('generated drafts require lecturer verification; changed test data revokes selection', async () => {
  const { generateTests, approve, editTest } = await import('../src/mocks/authoring.ts')
  const generated = generateTests([])
  assert.deepEqual(generated.map(t => t.visibility), ['PUBLIC','HIDDEN'])
  assert.ok(generated.every(t => !t.selected && !t.verified))
  assert.ok(generateTests(generated).every(t => !generated.some(old => old.input === t.input)))
  assert.throws(() => approve({rubric,tests:generated}))
  assert.throws(() => approve({rubric,tests:[{...sample,verified:false}]}))
  assert.throws(() => approve({rubric:[],tests:[sample]}))
  assert.deepEqual(approve({rubric, tests:[...generated,secret]}).tests,[secret])
  for (const change of [{input:'0'}, {expected_output:'4'}, {visibility:'HIDDEN'}]) {
    const updated = editTest(sample, change)
    assert.ok(!updated.verified && !updated.selected)
  }
})
