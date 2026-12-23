import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MemoryRouter } from 'react-router'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())

test('sign-in restores only destinations belonging to the new role', async () => {
  const { homeFor } = await vite.ssrLoadModule('/src/app/navigation.ts')
  assert.equal(homeFor('student', '/lecturer/assignments/new'), '/student/dashboard')
  assert.equal(homeFor('lecturer', '/student/results'), '/lecturer')
  assert.equal(homeFor('student', '/student/results?page=2#score'), '/student/results?page=2#score')
  assert.equal(homeFor('lecturer', '/lecturer/gradebook?assignment=a'), '/lecturer/gradebook?assignment=a')
  assert.equal(homeFor('student', '//other.invalid/student/results'), '/student/dashboard')
})

test('jobs show explicit mock loading and show recovery without manual retries', async () => {
  const { JobMonitoringPage } = await vite.ssrLoadModule('/src/features/lecturer/jobs/JobMonitoringPage.tsx')
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(JobMonitoringPage)))
  assert.match(html, /Mock data/)
  assert.match(html, /feedback-loading/)
  assert.match(html, /Refresh/)
  assert.match(html, /Sample delivery/)
  const { JobStatusTable } = await vite.ssrLoadModule('/src/features/lecturer/jobs/JobStatusTable.tsx')
  const { listMockJobs } = await vite.ssrLoadModule('/src/features/lecturer/jobs/jobs.mock.api.ts')
  const rows = await listMockJobs({ delayMs: 0 })
  const table = renderToStaticMarkup(createElement(JobStatusTable, { rows }))
  for (const label of ['Failed', 'Blocked', 'Running', 'Auto-retry', 'Queued', 'Succeeded', 'Contact support', 'Language group', 'Next attempt']) {
    assert.ok(table.includes(label), label)
  }
  assert.doesNotMatch(table, /<button|lease_owner|error_code|evidence_json/)
  const { jobPage } = await vite.ssrLoadModule('/src/shared/api/v2/response.ts')
  assert.deepEqual(jobPage({ items: rows }).items, rows)
  const { filterJobs } = await vite.ssrLoadModule('/src/features/lecturer/jobs/jobs.mock.api.ts')
  const retry = filterJobs(rows, { stage: 'SIMILARITY', language: 'python', state: 'AUTO_RETRY' })
  assert.equal(retry.length, 1)
  assert.equal(retry[0].recovery_action, 'AUTO_RETRY')
  assert.ok(filterJobs(rows, { state: 'QUEUED' }).every(job => job.recovery_action === 'NONE'))
  assert.deepEqual(filterJobs(rows, { stage: 'VIVA', language: 'python' }), [])
  assert.deepEqual(filterJobs(rows, {}), rows)
  assert.deepEqual(await listMockJobs({ scenario: 'empty', delayMs: 0 }), [])
  await assert.rejects(listMockJobs({ scenario: 'error', delayMs: 0 }), /jobs/)
})

test('only a 401 for the active token expires the session', async t => {
  const client = await vite.ssrLoadModule('/src/shared/api/client.ts')
  const expire = t.mock.fn()
  const unsubscribe = client.onSessionExpired('current', expire)
  t.after(() => unsubscribe())
  t.mock.method(globalThis, 'fetch', async url => new Response(null, { status: Number(url.slice(1)) }))
  for (const [status, token] of [[401, undefined], [401, 'old'], [403, 'current']]) {
    await assert.rejects(client.apiRequest('/' + status, { token }))
  }
  assert.equal(expire.mock.callCount(), 0)
  await assert.rejects(client.apiRequest('/401', { token: 'current' }))
  assert.equal(expire.mock.callCount(), 1)
  unsubscribe()
  await assert.rejects(client.apiRequest('/401', { token: 'current' }))
  assert.equal(expire.mock.callCount(), 1)
})

test('student assignment choices include later pages in order', async t => {
  const api = await vite.ssrLoadModule('/src/features/student/assignments/assignment.api.ts')
  t.mock.method(globalThis, 'fetch', async url => {
    const page = Number(new URL(url, 'http://local').searchParams.get('page'))
    return Response.json({ success: true, data: [{ id: page }], pagination: { total_pages: 3 } })
  })
  const rows = await api.listAllAssignments('student')
  assert.deepEqual(rows.map(row => row.id), [1, 2, 3])
})

test('mock classrooms separate lecturer management and student join screens', async () => {
  const { default: Classes } = await vite.ssrLoadModule('/src/mocks/ClassWorkspace.tsx')
  const render = role => renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(Classes, { actor: { role, username: 'demo' } })))
  const lecturer = render('lecturer')
  assert.match(lecturer, /Create class/)
  assert.ok(lecturer.includes('/lecturer/deliveries'))
  assert.doesNotMatch(lecturer, /Join class/)
  const student = render('student')
  assert.match(student, /Join class/)
  assert.ok(!student.includes('/lecturer/deliveries'))
  assert.doesNotMatch(student, /Create class/)
})

test('student assignment browser shows progress, deadline and scoped links without exposing other receipts', async () => {
  const { StudentAssignments } = await vite.ssrLoadModule('/src/mocks/StudentAssignments.tsx')
  const props = {
    items: [{ id: 'deliveryA', title: 'Sum', languages: [{ language: 'cpp' }], className: 'Group A', classId: 'A',
      deadline: '2030-01-02T00:00:00Z' }],
    receipts: [{ student: 'another', assignmentId: 'deliveryA', filename: 'private.cpp' }],
    username: 'demo', now: Date.parse('2030-01-01T18:00:00Z'),
  }
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/student/assignments?room=A'] },
    createElement(StudentAssignments, props)))
  assert.match(html, /Group A/)
  assert.match(html, /0 of 1 submitted/)
  assert.match(html, /Due within 24 hours/)
  assert.match(html, /deliveryA\?room=A/)
  assert.doesNotMatch(html, /private.cpp/)
})

test('editor exposes only editable regions as inputs and renders code as text', async () => {
  const { SourceEditor } = await vite.ssrLoadModule('/src/mocks/SourceEditor.tsx')
  const config = { language: 'cpp', template: '#include <iostream>\nint main(){\n  return 0;\n}',
    editable_lines: [{ from_line: 3, to_line: 3 }] }
  const render = option => renderToStaticMarkup(createElement(SourceEditor, { config: option, edits: {}, onEdit: () => {} }))
  const html = render(config)
  assert.equal(html.match(/<textarea/g)?.length, 1)
  assert.match(html, /&lt;iostream&gt;/)
  assert.match(html, /return 0;/)
  assert.match(html, /Locked/)
  assert.doesNotMatch(html, /<textarea[^>]*>[^<]*main/)
  assert.doesNotMatch(render({ ...config, editable_lines: [] }), /<textarea/)
  assert.match(render({ ...config, template: '', editable_lines: [] }), /<textarea/)
})

test('high-risk Mock review shows two lecturer-only walkthroughs and gates publication', async () => {
  const { PublicationDialog } = await vite.ssrLoadModule('/src/mocks/PublicationDialog.tsx')
  const { presentation, ownResults } = await vite.ssrLoadModule('/src/mocks/studentResults.ts')
  const assessment = { scenario: 'high', proposed: 9, revision: 1, held: false }
  const render = (language, scenario = 'high') => renderToStaticMarkup(createElement(PublicationDialog,
    { row: { language, assessment: { ...assessment, scenario }, status: 'MEET_LECTURER' } }))
  for (const language of ['python', 'cpp']) {
    const html = render(language)
    assert.match(html, /not the submitted code/)
    assert.equal(html.match(/Expected answer/g)?.length, 2)
    assert.match(html, /Line 2/)
    assert.match(html, /Line 3/)
    assert.match(html, language === 'python' ? /print\(total\)/ : /std::cout/)
    assert.match(html, /required[^>]*name="viva"/)
    assert.match(html, /type="submit"[^>]*disabled/)
  }
  for (const scenario of ['medium', 'low', 'NO_PEER']) {
    assert.doesNotMatch(render('cpp', scenario), /Expected answer|name="viva"|type="submit"[^>]*disabled/)
  }
  const [row] = ownResults([{ id: 'a' }], [{ assignmentId: 'a', student: 's', assessment }], 's')
  assert.deepEqual(row.result, { status: 'MEET_LECTURER' })
  assert.equal(presentation[row.result.status][2], 'Gặp giảng viên để vấn đáp')
})

test('Mock gradebook pairs identify synthetic peers and highlight both sides only for scored scenarios', async () => {
  const { PublicationDialog } = await vite.ssrLoadModule('/src/mocks/PublicationDialog.tsx')
  function review(scenario, language) {
    const row = { language, status: 'PENDING_REVIEW', student_code: 'demo01', assessment: { scenario, proposed: 8, revision: 1 } }
    return renderToStaticMarkup(createElement(PublicationDialog, { row }))
  }
  for (const [risk, percent] of [['high', 87], ['medium', 43], ['low', 12]]) {
    for (const lang of ['cpp', 'python']) {
      const html = review(risk, lang)
      assert.ok(html.includes(percent + '%'), risk)
      assert.ok(html.includes('REF-' + lang.toUpperCase()))
      assert.match(html, /demo01/)
      assert.match(html, /not the submitted code/)
      assert.equal(html.match(/<figure/g)?.length, 2)
      assert.ok(html.match(/<mark/g)?.length >= 2)
    }
  }
  assert.doesNotMatch(review('NO_PEER', 'cpp'), /REF-|%|<mark/)
})

test('Similarity & Viva pairs preserve separate line numbers, reject invalid evidence and skip missing reports', async () => {
  const { submissionReviewFixtures, similarityFixtures } = await vite.ssrLoadModule('/src/mocks/fixtures/submissionReviews.ts')
  const { ReportPair } = await vite.ssrLoadModule('/src/mocks/PairComparison.tsx')
  const id = 'submission-synthetic-02'
  const detail = submissionReviewFixtures[id]
  const report = similarityFixtures[id]
  const show = (data, source = detail) => renderToStaticMarkup(createElement(ReportPair, { detail: source, report: data }))
  const html = show(report)
  assert.match(html, /Synthetic Student 02/)
  assert.match(html, /Synthetic reference B/)
  assert.match(html, /Lines 5–8, 12–14/)
  assert.match(html, /Lines 6–9, 13–15/)
  assert.equal(html.match(/<mark/g)?.length, 14)
  assert.equal(html.match(/<mark><small[^>]*>\d+<\/small>int main/g)?.length, 2)
  for (const bad of [{ similarity_percent: 101 }, { matched_ranges: [{start_line: 0, end_line: 8}] },
    { matched_ranges: [{ start_line: 2, end_line: 99 }] }]) {
    assert.doesNotMatch(show({ ...report, ...bad }), /<mark|%/)
  }
  assert.equal(show(null), '')
  assert.equal(show(report, submissionReviewFixtures['submission-synthetic-01']), '')
  assert.equal(show(similarityFixtures['submission-synthetic-04'], submissionReviewFixtures['submission-synthetic-04']), '')
})
