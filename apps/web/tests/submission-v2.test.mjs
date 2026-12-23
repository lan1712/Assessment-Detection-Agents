import test from 'node:test'
import assert from 'node:assert/strict'
import { readSolution, sourceEdits, canSubmit, percentage } from '../src/features/student/submissions/solution.ts'

const config = { language: 'python', template: 'fixed\npass\nend', editable_lines: [{ from_line: 2, to_line: 2 }] }
test('v2 maps CRLF uploads into editable sections without moving locked lines', async () => {
  assert.deepEqual(await readSolution(config, new File(['fixed\r\nok\r\nend'], 'a.py')), {1:'ok'})
  for (const source of ['bad\nok\nend', 'fixed\nok\nmore\nend', 'fixed\nok', 'fixed\n\0\nend'])
    assert.throws(() => sourceEdits(config, source))
  await assert.rejects(readSolution(config, new File([Uint8Array.of(255)], 'a.py')), /UTF-8/)
  await assert.rejects(readSolution(config, new File([config.template], 'a.cpp')), /\.py/)
})
test('v2 free editing still enforces UTF-8 byte size', () => {
  const free = { language:'cpp', template:'', editable_lines:[] }
  assert.deepEqual(sourceEdits(free, 'a\nb'), {0:'a\nb'})
  for (const text of [' ', 'é'.repeat(131073)]) assert.throws(() => sourceEdits(free, text))
})
test('only open window allows submission and empty tests do not imply success', () => {
  const row = {status:'OPEN', opens_at:new Date(10).toISOString(), deadline_at:new Date(20).toISOString()}
  assert.equal(canSubmit(row,10),true)
  assert.equal(canSubmit(row,20),false)
  assert.equal(canSubmit(row,9),false)
  assert.equal(canSubmit({...row,status:'GRADING'},15),false)
  assert.equal(percentage(2,3),'66.67%')
  assert.equal(percentage(0,0),'No public tests available.')
})

test('IDE allows empty drafts but keeps the template shape and final submission checks', async () => {
  const { draftEdits } = await import('../src/features/student/submissions/solution.ts')
  assert.equal(typeof draftEdits, 'function')
  assert.deepEqual(draftEdits(config, 'fixed\n\nend'), {1:''})
  assert.throws(() => draftEdits(config, 'changed\n\nend'), /locked/)
  assert.throws(() => draftEdits(config, 'fixed\nx\ny\nend'))
  const free = { language: 'cpp', template: '', editable_lines: [] }
  assert.deepEqual(draftEdits(free, ''), {0:''})
  assert.throws(() => sourceEdits(free, ''))
})
