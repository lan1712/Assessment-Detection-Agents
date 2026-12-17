import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('lecturer assignment detail presents saved content, hidden cases, rubric, and draft resume action', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { MemoryRouter } = await vite.ssrLoadModule('/tests/fixtures/react-router.ts')
  const { AssignmentDetailContent } = await vite.ssrLoadModule('/src/features/lecturer/assignments/AssignmentDetailPage.tsx')
  const detail = {
    assignment: { id: '11111111-1111-4111-8111-111111111111', title: 'Synthetic task', language: 'cpp', status: 'DRAFT', deadline_at: '2027-01-01T10:00:00.000Z' },
    statement: 'Synthetic statement', template_code: 'int main() {}',
    test_cases: [{ input_text: 'private input', expected_output: 'private output', is_public: false }],
    rubric: [{ criterion_key: 'quality', label: 'Code quality', description: 'Synthetic criterion', max_score: '10.00' }],
  }
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(AssignmentDetailContent, { detail })))

  assert.match(html, /Synthetic statement/)
  assert.match(html, /private input/)
  assert.match(html, /Hidden/)
  assert.match(html, /Code quality/)
  assert.match(html, /Continue editing draft/)
  assert.doesNotMatch(html, /Assessment progress|View gradebook|Similarity &amp; Viva|Job monitoring/)
  const open = { ...detail, assignment: { ...detail.assignment, status: 'OPEN' } }
  const review = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(AssignmentDetailContent, { detail: open, token: 'synthetic' })))
  for (const path of ['gradebook', 'similarity-viva', 'jobs']) {
    assert.ok(review.includes('/lecturer/' + path + '?assignment=' + detail.assignment.id))
  }
  assert.match(review, /Assessment progress/)
  assert.doesNotMatch(review, /Continue editing draft/)
  assert.match(html, /11111111-1111-4111-8111-111111111111\/edit/)
})
