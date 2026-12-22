import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())

test('compact table retains column headers and labels including actions', async () => {
  const { DataTable } = await vite.ssrLoadModule('/src/shared/components/DataTable.tsx')
  const html = renderToStaticMarkup(h(DataTable, { rows: ['Demo'], getRowKey: row => row, columns: [
    { key: 'name', label: 'Assignment', render: row => row },
    { key: 'action', label: '', render: () => 'Review' },
  ] }))
  assert.match(html, /scope="col"/)
  assert.match(html, /class="cell-label"[^>]*>Assignment/)
  assert.match(html, /class="cell-label"[^>]*>Action/)
  assert.equal(html.match(/Review/g).length, 1)
})

test('display scores retain hundredths and do not round invalid values', async () => {
  const { formatScore, formatDateTime } = await vite.ssrLoadModule('/src/shared/display.ts')
  assert.deepEqual(['0', '8.5', '9.25', '10.00', null, '', '10.01', '7.999'].map(formatScore),
    ['0.00', '8.50', '9.25', '10.00', '—', '—', '—', '—'])
  assert.equal(formatDateTime(new Date(2026, 1, 3, 7, 5)), '03/02/2026 07:05')
  assert.equal(formatDateTime(new Date(2026, 1, 3, 7, 5, 8), true), '03/02/2026 07:05:08')
  assert.equal(formatDateTime('invalid'), 'Unavailable')
})

test('loading placeholder is hidden from assistive technology and errors remain alerts', async () => {
  const { FeedbackState } = await vite.ssrLoadModule('/src/shared/components/FeedbackState.tsx')
  const render = kind => renderToStaticMarkup(h(FeedbackState, { kind, title: 'Assignments', message: 'Status' }))
  assert.match(render('loading'), /class="loading-lines" aria-hidden="true"/)
  assert.doesNotMatch(render('loading'), /aria-busy="true"/)
  assert.match(render('error'), /role="alert"/)
  assert.doesNotMatch(render('empty'), /loading-lines/)
})
