import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('')
globalThis.window = dom.window
globalThis.document = dom.window.document
const { statementHtml, statementText, outline, vietnameseOutline } = await import('../src/shared/components/problem-editor/statement.ts')

test('the Vietnamese statement template preserves example input and output in the preview', () => {
  const preview = document.createElement('div')
  preview.innerHTML = statementHtml(vietnameseOutline, 'HTML')
  assert.deepEqual([...preview.querySelectorAll('th')].map(cell => cell.textContent), ['Đầu vào', 'Đầu ra'])
  assert.deepEqual([...preview.querySelectorAll('td')].map(cell => cell.textContent), ['2 3', '5'])
  assert.match(outline, /<h2>Description<\/h2>/)
})

test('AC03: Rubric restores the formatted draft and saves current HTML, never stale input', async t => {
  const { tabDraft, blankDraft, draftStatement } = await import('../src/features/lecturer/assignments/v2/tabDraft.ts')
  const { draftDetails } = await import('../src/features/lecturer/assignments/v2/model.ts')
  const values = new Map()
  globalThis.sessionStorage = { setItem: (k,v) => values.set(k,v), getItem: k => values.get(k), removeItem: k => values.delete(k) }
  t.after(() => { delete globalThis.sessionStorage })
  const store = tabDraft('author')
  const form = { ...blankDraft(), title: 'Sum', statement: 'Old text', rubricStep: true,
    richHtml: '<p><strong>New</strong> text</p><pre><code>if x &lt; y:\n    print(x)</code></pre>' }
  assert.ok(store.save(form))
  const restored = store.read()
  assert.equal(restored.rubricStep, true)
  assert.match(restored.richHtml, /<strong>New/)
  const input = draftStatement(restored)
  const details = draftDetails(form.title, input.statement, form.options, input.format)
  assert.equal(details.format, 'HTML')
  assert.equal(details.statement, form.richHtml)
  assert.deepEqual(draftStatement({ ...form, richHtml: undefined }), { statement: 'Old text', format: 'TEXT' })
  for (const richHtml of ['', '<p>&nbsp;&#8203;</p>', '<p>' + 'x'.repeat(20001) + '</p>']) {
    const draft = draftStatement({ ...form, richHtml })
    assert.throws(() => draftDetails(form.title, draft.statement, form.options, draft.format))
  }
})

test('AC03: plain copy separates paragraphs, rows and code without interpreting literal markup', async () => {
  const { plainStatement } = await import('../src/shared/components/problem-editor/statement.ts')
  const html = '<h2>Input</h2><p>a<br>b</p><ul><li>One</li><li>Two</li></ul>' +
    '<table><tbody><tr><th>X</th><th>Y</th></tr><tr><td>1</td><td>2</td></tr></tbody></table>' +
    '<pre><code>if a &lt; b:\n    print(a)</code></pre><script>hidden</script>'
  assert.equal(plainStatement(html), 'Input\na\nb\nOne\nTwo\nX\tY\n1\t2\nif a < b:\n    print(a)')
  assert.equal(plainStatement(statementHtml('a < b\n<strong>x</strong>', 'TEXT')), 'a < b\n<strong>x</strong>')
})

test('AC03: automatic TEXT conversion keeps exponents, indices and separate table paragraphs', async () => {
  const { plainStatement } = await import('../src/shared/components/problem-editor/statement.ts')
  const html = '<p>a<sub>i</sub> ≤ 10<sup>5</sup></p><table><tr><td><p>1</p><p>2</p></td><td>3</td></tr></table>'
  assert.equal(plainStatement(html), 'a_{i} ≤ 10^{5}\n1\n2\t3')
})

test('AC03: restored rich draft is cleaned before editing, separate from the original TEXT', async t => {
  const { tabDraft, blankDraft } = await import('../src/features/lecturer/assignments/v2/tabDraft.ts')
  const values = new Map()
  globalThis.sessionStorage = { setItem: (k,v) => values.set(k,v), getItem: k => values.get(k), removeItem: k => values.delete(k) }
  t.after(() => { delete globalThis.sessionStorage })
  const draft = tabDraft('teacher')
  const form = { ...blankDraft(), statement: '<strong>literal</strong>', richHtml: '<p onclick="bad()">OK</p>' }
  assert.ok(draft.save(form))
  assert.equal(draft.read().richHtml, '<p>OK</p>')
  assert.equal(draft.read().statement, form.statement)
  assert.equal(tabDraft('other').read(), null)
  assert.equal(draft.save({ ...form, richHtml: 42 }), false)
  delete form.richHtml
  assert.ok(draft.save(form))
  assert.equal(draft.read().richHtml, undefined)
})

test('legacy statements are text even when they look like markup', () => {
  const result = statementHtml('a < b && c > d\n<strong>x</strong>')
  assert.match(result, /a &lt; b &amp;&amp; c &gt; d/)
  assert.match(result, /<br>/)
  assert.ok(!result.includes('<strong>'))
})

test('tables, lists, code and Vietnamese survive draft / preview round trips', () => {
  const content = '<h2>Tổng</h2><ol><li><strong>Input</strong></li></ol>' +
    '<figure class="table"><table><tbody><tr><td colspan="2">2 3</td></tr></tbody></table></figure>' +
    '<pre><code class="language-cpp">#include &lt;iostream&gt;\nif (a &lt; b &amp;&amp; c &gt; d)</code></pre>'
  assert.equal(statementHtml(statementHtml(content, 'HTML'), 'HTML'), content)
  assert.ok(statementText(content).includes('#include <iostream>'))
  assert.ok(statementHtml(outline, 'HTML').includes('<table>'))
})

test('only supported formatting survives untrusted HTML in tab storage', () => {
  const result = statementHtml('<script>bad()</script><img src=x onerror=bad()><iframe src=x></iframe>' +
    '<svg onload=bad()></svg><a href="javascript:bad()">read</a>' +
    '<p id="x" data-secret="hidden" class="logout-button" style="display:none" onclick="bad()">OK</p>', 'HTML')
  assert.equal(result, 'read<p>OK</p>')
  assert.equal(statementText('<p>&nbsp;<br></p><script>not empty</script>'), '')
  assert.ok(!statementHtml('<p>test</p>', 'unknown').includes('<p>test</p>'))
})


test('AC03: a saved HTML table and literal comparisons survive repeated rendering without active attributes', () => {
  const raw = '<table><tbody><tr><td onmouseover="void 0">Input</td><td>Output</td></tr></tbody></table>' +
    '<p><a href="javascript:void(0)">Compare</a></p><pre><code>a &lt; b &amp;&amp; b &gt; 0</code></pre>'
  const saved = statementHtml(raw, 'HTML')
  const restored = statementHtml(JSON.parse(JSON.stringify({ saved })).saved, 'HTML')
  assert.equal(restored, saved)
  const root = document.createElement('div')
  root.innerHTML = restored
  assert.equal(root.querySelector('code').textContent, 'a < b && b > 0')
  assert.deepEqual([...root.querySelectorAll('td')].map(cell => cell.textContent), ['Input', 'Output'])
  assert.equal(root.querySelector('a, [href], [onmouseover]'), null)
})

test('draft retains both templates while open assignment only has selected options', async () => {
  const { parseDemo, optionsFor } = await import('../src/mocks/languages.ts')
  const templates = { cpp: '// draft only', python: '# starter' }
  const item = { id: '1', title: 'T', owner: 'mock', statement: outline, format: 'HTML', languages: optionsFor(['python'], templates) }
  const data = { items: [item], receipts: [], drafts: [{ ...item, templates }] }
  assert.equal(parseDemo(JSON.stringify(data)).drafts[0].templates.cpp, templates.cpp)
  assert.ok(!JSON.stringify(data.items).includes('draft only'))
  assert.throws(() => parseDemo(JSON.stringify({ ...data, drafts: [{ ...item, templates: {} }] })))
})
