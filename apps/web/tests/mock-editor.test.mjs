import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as editor from '../src/mocks/editorModel.ts'

const template = 'def f():\n    pass\n\ndef g():\n    pass\nprint(g())'
const config = { template, language: 'python', editable_lines: [
  { from_line: 2, to_line: 2 }, { from_line: 5, to_line: 5 },
] }

test('opening checks UTF-8 bytes of locked blocks, not replaceable starter text', () => {
  const locked = 'é'.repeat(128 * 1024)
  const large = { ...config, template: locked + '\nTODO' }
  assert.throws(() => editor.configure(large, '2'), /256 KiB/)
  assert.equal(editor.configure(large, '2', true).template, large.template)
  assert.doesNotThrow(() => editor.configure(large, '1'))
  assert.doesNotThrow(() => editor.configure({ ...large, template: locked.slice(1) + 'a\nTODO' }, '2'))
})

test('lecturer ranges are one-based, sorted, bounded and non-overlapping', () => {
  assert.deepEqual(editor.parseRanges(template, '5, 2'), config.editable_lines)
  assert.deepEqual(editor.parseRanges(template, '2-3,4'), [{ from_line: 2, to_line: 4 }])
  for (const invalid of ['', '0', '7', '3-2', '2-4, 4', '1.2', 'x', '2,'])
    assert.throws(() => editor.parseRanges(template, invalid))
  assert.deepEqual(editor.parseRanges('', ''), [])
})

test('student can expand two editable sections while preserving every locked block', () => {
  const blocks = editor.sections(config)
  assert.deepEqual(blocks.map(b => b.editable), [false,true,false,true,false])
  const source = editor.assemble(blocks, { 0: 'override', 1: '    x = 1\n    return x', 3: '    return f()' })
  assert.equal(source, 'def f():\n    x = 1\n    return x\n\ndef g():\n    return f()\nprint(g())')
  assert.equal(editor.sourceError(config, source.replaceAll('\n','\r\n') + '\r\n'), '')
  for (const invalid of [source.slice(1), source.replace('def g','def h'), source + '\n# extra', source.replace('\n\n','\n')])
    assert.match(editor.sourceError(config, invalid), /locked/i)
})

test('no template enables free code, missing or invalid permissions do not unlock a template', () => {
  const free = { ...config, template: '', editable_lines: [] }
  assert.deepEqual(editor.sections(free), [{ editable: true, text: '' }])
  assert.equal(editor.sourceError(free, 'print(0)'), '')
  assert.ok(editor.sourceError(free, '  '))
  assert.ok(editor.sourceError(free, 'é'.repeat(131073)))
  for (const editable_lines of [[], [{ from_line: 0, to_line: 2 }], [{ from_line: 2, to_line: 99 }]])
    assert.ok(editor.sourceError({ ...config, editable_lines }, template))
})

test('C++ empty placeholders and trailing newlines preserve locked suffix', () => {
  const cpp = { language: 'cpp', template: 'int main(){\n\n}\n', editable_lines: [{ from_line: 2, to_line: 2 }] }
  assert.equal(editor.sourceError(cpp, 'int main(){\n  return 0;\n}'), '')
  assert.ok(editor.sourceError(cpp, 'int main(){\n  return 0;\n} //changed'))
  assert.ok(editor.sourceError(cpp, 'int main(){\n}'))
})

test('highlighting keeps exact source text including angle brackets, comments and strings', () => {
  for (const [lang, code] of [['cpp', 'int i = 3; // <b>'], ['python', 'return "<p>" # x']]) {
    const tokens = editor.tokens(code, lang)
    assert.equal(tokens.map(t => t.text).join(''), code)
    assert.ok(tokens.some(t => t.kind === 'keyword'))
    assert.ok(tokens.some(t => t.kind === 'comment'))
  }
})

test('starter permissions survive draft reload and incomplete input never opens locked lines', async () => {
  const { parseDemo, draftConfigs } = await import('../src/mocks/languages.ts')
  const draft = { id: 'demo', owner: 'teacher', title: 'Test', statement: 'Test', format: 'TEXT',
    languages: [config], rangeInputs: { cpp: '', python: '2,5' } }
  const reload = parseDemo(JSON.stringify({ items: [], receipts: [], drafts: [draft] })).drafts[0]
  assert.deepEqual(editor.configure(draftConfigs(reload)[0], reload.rangeInputs.python), config)
  assert.deepEqual(editor.configure(config, '2-', true).editable_lines, [])
  assert.throws(() => editor.configure(config, '2-'))
  assert.throws(() => parseDemo(JSON.stringify({ items: [], receipts: [], drafts: [{ ...draft, rangeInputs: {} }] })))
})

test('large pastes stay plain without thousands of highlighted nodes', () => {
  const large = 'return 123;\n'.repeat(3500)
  const result = editor.tokens(large, 'cpp')
  assert.equal(result.length, 1)
  assert.equal(result[0].text, large)
})

test('upload cannot replace a locked middle line with a partial match or omit the first region', () => {
  const example = { language: 'python', template: 'x\nprint(x)\ny\nprint(y)', editable_lines: [
    { from_line: 1, to_line: 1 }, { from_line: 3, to_line: 3 },
  ] }
  assert.ok(editor.sourceError(example, 'print(x)\ny\nprint(y)'))
  assert.ok(editor.sourceError(example, 'x\n# print(x)\ny\nprint(y)'))
  assert.equal(editor.sourceError(example, 'x = 2\nprint(x)\ny = 3\nprint(y)'), '')
})
