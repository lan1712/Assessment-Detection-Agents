import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { createServer } from 'vite'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => vite.close())
const load = path => vite.ssrLoadModule('/src/' + path)
const { getMySubmission, submitSolution } = await load('features/student/submissions/submission.api.ts')

test('assignment wizard accepts 30 test cases and rejects the 31st before any write', async t => {
  const api = await load('features/lecturer/assignments/assignment.api.ts')
  const cases = Array.from({ length: 30 }, () => ({ input_text: '', expected_output: 'x', is_public: true }))
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data: { test_cases: cases } }))
  await api.replaceTestCases('synthetic', 'a', cases)
  await assert.rejects(api.replaceTestCases('synthetic', 'a', [...cases, cases[0]]), /30/)
  assert.equal(calls.mock.callCount(), 1)
})

test('resuming an oversized saved draft cannot skip the test case limit', async () => {
  const { assignmentDraftResumeStep } = await load('features/lecturer/assignments/assignmentWizardProgress.ts')
  assert.equal(assignmentDraftResumeStep(30, 1), 3)
  assert.equal(assignmentDraftResumeStep(31, 1), 1)
})

test('student overview ranks future open deadlines without pretending to know submission status', async () => {
  const api = await load('features/student/assignments/assignmentPresentation.ts')
  const rows = ['2026-12-15', null, '2026-12-10', '2026-12-18', '2026-12-14'].map((deadline_at, i) =>
    ({ id: String(i), deadline_at, status: i === 4 ? 'COMPLETED' : 'OPEN' }))
  assert.deepEqual(api.upcomingAssignments(rows, Date.parse('2026-12-12')).map(row => row.id), ['0', '3'])
  assert.equal(rows[1].deadline_at, null)
})

test('navigation includes student overview and unique targets for each role', async () => {
  const { studentNavigation, lecturerNavigation } = await load('app/navigation.ts')
  for (const groups of [studentNavigation, lecturerNavigation]) {
    const paths = groups.flatMap(group => group.items.map(item => item.to))
    assert.equal(new Set(paths).size, paths.length)
    if (groups === studentNavigation) assert.ok(paths.includes('/student/dashboard'))
  }
})

test('workspace errors give both roles a safe route home, without rendering protected content', async () => {
  const shell = await load('layouts/AppShell.tsx')
  for (const role of ['student', 'lecturer']) for (const code of [403, 404]) {
    const html = renderToStaticMarkup(h(MemoryRouter, null, h(shell.WorkspaceError, { role, code })))
    assert.ok(html.includes(String(code)))
    assert.ok(html.includes(role === 'student' ? '/student/dashboard' : '/lecturer'))
  }
})

test('join code provides a keyboard-accessible copy action and manual fallback', async () => {
  const wizard = await load('features/lecturer/assignments/CreateAssignmentPage.tsx')
  const html = renderToStaticMarkup(h(wizard.JoinCode, { code: 'DEMO-18' }))
  assert.match(html, /DEMO-18/)
  assert.match(html, /<button[^>]*>Copy code/)
  assert.match(html, /aria-live="polite"/)
})

test('protected content renders only for a signed-in user of the requested role', async () => {
  const { AuthContext } = await load('features/auth/AuthProvider.tsx')
  const { AuthGuard } = await load('shared/guards/AuthGuard.tsx')
  const { RoleGuard } = await load('shared/guards/RoleGuard.tsx')
  for (const role of ['student', 'lecturer']) {
    for (const user of [null, { role: 'student' }, { role: 'lecturer' }]) {
      const html = renderToStaticMarkup(h(MemoryRouter, null,
        h(AuthContext.Provider, { value: { user } },
          h(AuthGuard, null, h(RoleGuard, { role }, 'private content')))))
      assert.equal(html.includes('private content'), user?.role === role)
    }
  }
})

test('submit sends one multipart file and returns the receipt', async t => {
  const file = new File(['# synthetic'], 'sample.py')
  const receipt = { id: 'receipt', original_filename: file.name }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/v1/assignments/a%2Fb/submissions')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.get('Authorization'), 'Bearer synthetic')
    assert.equal(options.headers.has('Content-Type'), false)
    assert.deepEqual([...options.body.keys()], ['file'])
    assert.equal(options.body.get('file').name, file.name)
    assert.equal(await options.body.get('file').text(), '# synthetic')
    return Response.json({ success: true, data: receipt }, { status: 201 })
  })
  assert.deepEqual(await submitSolution('synthetic', 'a/b', file), receipt)
})

test('only SUBMISSION_NOT_FOUND is an empty submission', async t => {
  let code = 'SUBMISSION_NOT_FOUND'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/v1/assignments/a/submissions/me')
    assert.equal(options.headers.get('Authorization'), 'Bearer synthetic')
    return Response.json({ success: false, error: { code } }, { status: 404 })
  })
  assert.equal(await getMySubmission('synthetic', 'a'), null)
  code = 'ASSIGNMENT_NOT_FOUND'
  await assert.rejects(getMySubmission('synthetic', 'a'), { code })
})

test('student results hide unpublished feedback and diagnostics', async t => {
  const { PublishedResultPanel } = await load('features/student/results/components/PublishedResultPanel.tsx')
  const data = {
    processing_status: 'PENDING_REVIEW', submission: { id: 's', assignment_id: 'a' },
    result: null, raw_log: 'private-log', jobs: [{ id: 'private-job' }],
    evaluation: { final_score: '8.76', feedback_for_student: 'private-note' },
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data }))
  const render = async () => renderToStaticMarkup(h(PublishedResultPanel, {
    assignment: { title: 'Synthetic' }, submission: await getMySubmission('synthetic', 'a'),
    rubric: [], rubricError: null,
  }))
  const pending = await render()
  assert.match(pending, /No published result yet/)
  assert.doesNotMatch(pending, /private-|8\.76/)
  data.processing_status = 'PUBLISHED'
  data.result = { final_score: '9.25', feedback_for_student: 'Released feedback', criterion_scores: null, published_at: '2026-12-10T00:00:00Z' }
  const published = await render()
  assert.match(published, /Released feedback/)
  assert.match(published, /9\.25/)
  assert.doesNotMatch(published, /private-|8\.76/)
})

test('mock Lecturer publication updates the matching gradebook row and locks edits', async () => {
  const { getMockGradebook } = await load('features/lecturer/gradebook/gradebook.mock.api.ts')
  const review = await load('features/lecturer/submissions/submissionReview.mock.api.ts')
  const options = { delayMs: 0 }
  const before = await getMockGradebook(options)
  const { id } = before.find(row => row.publication !== 'Published')
  const input = { final_score: '0', note: 'Synthetic review', similarity_reviewed: true }
  await review.saveMockReview(id, input, options)
  await review.publishMockReview(id, options)
  const rows = await getMockGradebook(options)
  const target = rows.find(row => row.id === id)
  assert.equal(target.finalScore, '0.00')
  assert.equal(target.publication, 'Published')
  assert.deepEqual(rows.filter(row => row.id !== id), before.filter(row => row.id !== id))
  await assert.rejects(review.saveMockReview(id, input, options), /already published/)
})
