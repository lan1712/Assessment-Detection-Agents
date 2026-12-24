import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('')
globalThis.window = dom.window
globalThis.document = dom.window.document
const { statementHtml, statementText, outline } = await import('../src/shared/components/problem-editor/statement.ts')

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
