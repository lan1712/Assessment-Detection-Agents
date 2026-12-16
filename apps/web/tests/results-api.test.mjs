import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())
const load = path => vite.ssrLoadModule('/src/' + path)
const token = 'synthetic'
const base = '/api/v1/assignments/a/submissions/s'
const ok = data => Response.json({ success: true, data })

test('logout includes the browser request header', async t => {
  const { logoutWithApi } = await load('features/auth/auth.api.ts')
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.headers.get('X-Auth-Request'), '1')
    return ok({ logged_out: true })
  })
  await logoutWithApi(token)
})

test('rubric without exact correctness key is rejected before sending', async t => {
  const { replaceRubric } = await load('features/lecturer/assignments/assignment.api.ts')
  const send = t.mock.method(globalThis, 'fetch', async () => ok({ criteria: [] }))
  await assert.rejects(replaceRubric(token, 'a', [{ criterion_key: 'Correctness', max_score: '10' }]), /correctness/)
  assert.equal(send.mock.callCount(), 0)
})

test('student projection drops premature results and diagnostics', async t => {
  const { getMySubmission } = await load('features/student/submissions/submission.api.ts')
  t.mock.method(globalThis, 'fetch', async () => ok({
    processing_status: 'PENDING_REVIEW', submission: { id: 's' },
    result: { final_score: '8.50' }, jobs: ['private'], sandbox: { verdict: 'AC' },
  }))
  const view = await getMySubmission(token, 'a')
  assert.equal(view.result, null)
  assert.equal(view.sandbox, null)
  assert.equal('jobs' in view, false)
})

test('gradebook uses all pages and maps pending and missing scores separately', async t => {
  const { gradebook } = await load('features/lecturer/gradebook/gradebook.api.ts')
  let page = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.get('Authorization'), 'Bearer synthetic')
    assert.equal(url, '/api/v1/assignments/a/gradebook?page=' + (++page) + '&limit=100')
    return Response.json({ success: true, pagination: { total_pages: 2 }, data: [{
      submission: { id: 's' + page, assignment_id: 'a' }, display_name: 'Synthetic', student_code: 'SV',
      provenance: page === 1 ? { source_mode: 'MOCK' } : null,
      risk_level: page === 1 ? 'high' : null, sandbox: null, ai_score: page === 1 ? '0.00' : null,
      final_score: null, publication_status: page === 1 ? 'PENDING_REVIEW' : 'UNPUBLISHED',
    }] })
  })
  const rows = await gradebook(token, 'a', 'Example')
  assert.equal(rows[0].mockEvidence, true)
  assert.equal(rows[1].mockEvidence, false)
  assert.deepEqual(rows.map(r => [r.id,r.risk,r.aiScore,r.publication]), [
    ['s1','High','0.00','Pending review'], ['s2','None',null,'Unpublished'],
  ])
})

test('source and detail use assignment and submission scope and never fall back on denial', async t => {
  const { getSource } = await load('shared/api/source.ts')
  const { getReview } = await load('features/lecturer/submissions/review.api.ts')
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === base + '/source') return ok({ submission_id: 's', source_code: '# synthetic' })
    assert.equal(url, base)
    return Response.json({ success: false }, { status: 403 })
  })
  assert.equal((await getSource(token, 'a', 's')).source_code, '# synthetic')
  await assert.rejects(getReview(token, 'a', 's'), { status: 403 })
})

test('publish requires Viva, sends only decision-specific fields and surfaces conflicts', async t => {
  const { publishReview } = await load('features/lecturer/submissions/review.api.ts')
  const seen = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, base + '/review')
    assert.equal(options.method, 'POST')
    seen.push(JSON.parse(options.body))
    return Response.json({ success: false, error: { code: 'REVIEW_CONFLICT' } }, { status: 409 })
  })
  const input = { evaluation_id: 'e', decision: 'KEEP', viva_confirmed: true }
  const send = changes => publishReview(token, 'a', 's', { ...input, ...changes })
  await assert.rejects(send({ viva_confirmed: false }), /Viva/)
  await assert.rejects(send({ decision: 'ADJUST', final_score: '11', reason: 'Synthetic' }), /score/)
  await assert.rejects(send({ decision: 'ADJUST', final_score: '0', reason: '  ' }), /reason/)
  await assert.rejects(send({ reason: 'ignored', final_score: '1' }), { status: 409 })
  const adjust = { decision: 'ADJUST', final_score: '0', reason: 'Synthetic' }
  await assert.rejects(send(adjust), { status: 409 })
  assert.deepEqual(seen, [input, { ...input, ...adjust }])
})

test('review evidence renders only plain text and rejects unsafe report links', async () => {
  const { Evidence } = await load('features/lecturer/submissions/Evidence.tsx')
  const html = renderToStaticMarkup(h(Evidence, {
    similarity: { risk_level: 'high', max_similarity: '90.00', report_url: 'javascript:alert(1)',
      matched_lines: [{ from_line: 2, to_line: 2 }] },
    source: { original_filename: 'test.py', language: 'python', source_code: '# synthetic\n<b>test</b>' },
  }))
  assert.match(html, /is-matched/)
  assert.match(html, /90.00%/)
  assert.match(html, /&lt;b&gt;/)
  assert.doesNotMatch(html, /javascript:/)
})
