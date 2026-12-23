import { test } from 'node:test'
import assert from 'node:assert/strict'
import { optionsFor, checkFile, accept, filterAssignments } from '../src/mocks/languages.ts'

const templates = { cpp: '// example', python: '# example' }
const both = optionsFor(['cpp','python'], templates)
const assignment = { id: 'shared', title: 'Tính tổng', format: "TEXT", languages: both, statement: 'Sum', owner: 'demo' }

test('mock templates stay separate and only enabled languages are offered', () => {
  assert.deepEqual(optionsFor(['python'], templates), [{language:'python', template:'# example',editable_lines:[]}])
  assert.equal(both[0].template, '// example')
  assert.throws(() => optionsFor([], templates))
  assert.throws(() => optionsFor(['cpp','cpp'], templates))
  assert.throws(() => optionsFor(['java'], templates))
})
test('dual assignment matches either language once and supports accent-free search', () => {
  for (const lang of ['all','cpp','python']) assert.deepEqual(filterAssignments([assignment], 'tinh', lang), [assignment])
  assert.deepEqual(filterAssignments([{...assignment, languages:both.slice(0,1)}], '', 'python'), [])
})
test('rejects wrong extension, empty, oversize and unavailable language', () => {
  for (const [name,size] of [['a.cpp',1],['x.py',0],['x.py',262145]]) assert.ok(checkFile('python',{name,size}))
  assert.equal(checkFile('python',{name:'a.py',size:262144}), '')
  assert.throws(()=>accept({...assignment,languages:both.slice(0,1)}, [], 'A','python',{name:'a.py',size:4}))
})
test('one mock receipt per student per assignment, no source retained', () => {
  const cpp = {name:'first.cpp',size:10,source:'private'}
  const py = {name:'second.py',size:10}
  const first = accept(assignment, [], 'A','cpp',cpp)
  assert.equal(JSON.stringify(first).includes('private'),false)
  assert.throws(()=>accept(assignment,[first],'A','python',py))
  assert.equal(accept(assignment,[first],'B','python',py).language,'python')
  assert.equal(accept({...assignment,id:'other'},[first],'A','python',py).language,'python')
})

test('invalid tab data is rejected before rendering', async () => {
  const { parseDemo } = await import('../src/mocks/languages.ts')
  const data = { items:[assignment], receipts:[] }
  assert.deepEqual(parseDemo(JSON.stringify(data)), data)
  for (const invalid of [{}, {...data, receipts:[null]}, {...data, items:[{...assignment,languages:[]}]}]) {
    assert.throws(() => parseDemo(JSON.stringify(invalid)))
  }
})

test('legacy tab content migrates without losing drafts, receipts or escaping rules', async () => {
  const {parseDemo}=await import('../src/mocks/languages.ts')
  const old = { id:'old', owner:'demo', title:'Demo', statement:'<b>sample</b>', options:[{language:'cpp',template_code:'// code'}] }
  const receipt = {assignmentId:'old', student:'A',language:'cpp',filename:'a.cpp'}
  const demo = parseDemo(JSON.stringify({ items:[old], receipts:[receipt], drafts:[{...old,format:'html'}] }))
  assert.equal(demo.items[0].format,'TEXT')
  assert.equal(demo.drafts[0].format,'HTML')
  assert.deepEqual(demo.items[0].languages,[{language:'cpp',template:'// code',editable_lines:[]}])
  assert.ok(!('options' in demo.items[0]))
  assert.deepEqual(demo.receipts,[receipt])
  assert.deepEqual(parseDemo(JSON.stringify(demo)),demo)
})
test('preserve line ranges, reject malformed or ambiguous new data', async () => {
  const {parseDemo}=await import('../src/mocks/languages.ts')
  const read = fields=>parseDemo(JSON.stringify({items:[{...assignment,...fields}],receipts:[]}))
  const ranges=[{from_line:1,to_line:1}]
  const config={...both[0],editable_lines:ranges}
  assert.deepEqual(read({languages:[config]}).items[0].languages,[config])
  assert.deepEqual(optionsFor(['cpp'],templates,[config]),[config])
  for(const bad of [null,{},[{from_line:2,to_line:1}],[{from_line:0,to_line:1}]]) {
    assert.throws(()=>read({languages:[{...config,editable_lines:bad}]}))
  }
  assert.throws(()=>read({options:[]}))
  assert.throws(()=>read({format:'raw'}))
})

test('public job messages never echo internal errors and cover every public code', async () => {
  const { jobMessage } = await import('../src/shared/api/v2/jobMessages.ts')
  for (const code of ['JUDGE_UNAVAILABLE','STATIC_UNAVAILABLE','SIMILARITY_UNAVAILABLE','AI_LIMIT_REACHED',
    'PROCESSING_INTERRUPTED','STORAGE_UNAVAILABLE','AI_ACCESS_UNVERIFIED','AI_RESULT_UNCONFIRMED',
    'INPUT_REVIEW_REQUIRED','EVIDENCE_INVALID','PROCESSING_ERROR']) assert.ok(jobMessage(code))
  assert.equal(jobMessage('internal details'), jobMessage('PROCESSING_ERROR'))
  assert.equal(jobMessage('__proto__'), jobMessage('PROCESSING_ERROR'))
})

test('disabled starter ranges survive saving a draft without publishing inactive languages', async () => {
  const { draftConfigs, parseDemo } = await import('../src/mocks/languages.ts')
  const cpp = {...both[0],editable_lines:[{from_line:1,to_line:1}]}
  const draft = parseDemo(JSON.stringify({items:[],receipts:[],drafts:[{...assignment,languages:[both[1]],inactive:[cpp]}]})).drafts[0]
  assert.deepEqual(optionsFor(['cpp'], templates, draftConfigs(draft)),[cpp])
  assert.deepEqual(optionsFor(['python'], templates, draftConfigs(draft)),[both[1]])
})
