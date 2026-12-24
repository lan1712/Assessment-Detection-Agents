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

for (const [language, ext, wrong] of [['cpp', '.cpp', '.py'], ['python', '.py', '.cpp']]) {
  test('AC06 ' + language + ': IDE and file enforce identical locked lines and byte limits', async () => {
    const starter = {
      language, template: 'header\nfirst\nfixed\nsecond\nend',
      editable_lines: [{ from_line: 2, to_line: 2 }, { from_line: 4, to_line: 4 }],
    }
    const file = text => new File([text], 'answer' + ext)
    const valid = 'header\na\nfixed\nb\nend'
    assert.deepEqual(sourceEdits(starter, valid), { 1: 'a', 3: 'b' })
    assert.deepEqual(await readSolution(starter, file(valid.replaceAll('\n', '\r\n'))), sourceEdits(starter, valid))
    for (const invalid of [valid.replace('fixed', 'changed'), valid + '\n', valid.replace('a\nfixed', 'fixed\na')]) {
      assert.throws(() => sourceEdits(starter, invalid))
      await assert.rejects(readSolution(starter, file(invalid)))
    }
    await assert.rejects(readSolution(starter, new File([valid], 'answer' + wrong)), /Choose a/)
    const free = { language, template: '', editable_lines: [] }
    const exact = '\u00e9'.repeat(131072)
    assert.deepEqual(await readSolution(free, file(exact)), sourceEdits(free, exact))
    assert.throws(() => sourceEdits(free, exact + 'x'), /256 KiB/)
    await assert.rejects(readSolution(free, file(exact + 'x')), /256 KiB/)
  })
}
