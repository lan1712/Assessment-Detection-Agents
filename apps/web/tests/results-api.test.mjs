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

test('mock results match the signed-in student and visible delivery, never infer a grade from time', async () => {
  const { ownResults } = await load('mocks/studentResults.ts')
  const items = ['a', 'b', 'c'].map(id => ({ id, title: 'Sum', className: id, closed: true, deadline: '2020-01-01' }))
  const receipts = ['a', 'b', 'hidden'].map(assignmentId => ({ assignmentId, student: '001', language: 'cpp', final_score: 9 }))
  receipts.push({ assignmentId: 'c', student: '002', language: 'python' })
  const rows = ownResults(items, receipts, '001')
  assert.deepEqual(rows.map(r => [r.id, r.className, r.result]), [
    ['b', 'b', { status: 'SUBMITTED' }], ['a', 'a', { status: 'SUBMITTED' }],
  ])
  assert.deepEqual(ownResults(items, receipts, '003'), [])
  const twins = items.slice(0, 2).map(item => ({ ...item, className: 'Lab', classId: 'room-00000' + item.id }))
  assert.deepEqual(ownResults(twins, receipts, '001').map(row => row.className), ['Lab · 00000b', 'Lab · 00000a'])
  twins[1].classId = twins[0].classId
  assert.deepEqual(ownResults(twins, receipts, '001').map(row => row.className), ['Lab', 'Lab'])
})

test('mock results render only public feedback and remove scores after revocation', async () => {
  const { ResultSummary } = await load('mocks/StudentResults.tsx')
  const render = status => renderToStaticMarkup(h(ResultSummary, { result: {
    status, final_score: 8.25, ai_feedback: 'Public feedback', teacher_feedback: 'Well done',
    private_reason: 'secret', risk: 'hidden-risk',
  } }))
  const visible = render('PUBLISHED')
  assert.match(visible, /8.25/)
  assert.match(visible, /Public feedback/)
  assert.match(visible, /Well done/)
  assert.doesNotMatch(visible, /secret|hidden-risk/)
  for (const status of ['SUBMITTED', 'PROCESSING', 'GRADING', 'WAITING_SIMILARITY', 'WAITING_DEADLINE',
    'PENDING_REVIEW', 'HELD', 'MEET_LECTURER', 'FAILED', 'REVOKED', 'UNKNOWN'])
    assert.doesNotMatch(render(status), /8.25|Public feedback|Well done|secret|hidden-risk/)
  assert.match(render('WAITING_DEADLINE'), /Waiting for deadline/)
  assert.match(render('PENDING_REVIEW'), /Pending review/)
})

test('student breakdown shows only published test totals and valid rubric bars', async () => {
  const { PublishedResultPanel } = await load('features/student/results/components/PublishedResultPanel.tsx')
  const render = (processing_status, criterion_scores) => renderToStaticMarkup(h(PublishedResultPanel, {
    assignment: { title: 'Practice' }, rubric: [{ criterion_key: 'k', label: 'Logic', max_score: '5' }],
    submission: { processing_status, sandbox: { passed_count: 2, total_count: 3, verdict: 'WA' },
      result: { final_score: '8.75', feedback_for_student: 'Feedback sample', criterion_scores } },
  }))
  const criteria = [{ criterion_key: 'k', score: '4' }]
  assert.doesNotMatch(render('PENDING_REVIEW', criteria), /8\.75|Feedback sample|2\/3|progress/)
  const published = render('PUBLISHED', criteria)
  assert.match(published, /2\/3 passed/)
  assert.match(published, /<progress/)
  assert.doesNotMatch(render('PUBLISHED', null), /<progress/)
  assert.doesNotMatch(render('PUBLISHED', [{ criterion_key: 'k', score: '6' }]), /<progress/)
})

test('student overview separates unknown submissions, closed work and private scores', async () => {
  const { overview, actionFor, resultGroup } = await load('features/student/studentOverview.ts')
  const now = Date.parse('2027-01-01T00:00:00Z')
  const row = (id, deadline, status) => ({
    assignment: { id, status: 'OPEN', deadline_at: deadline },
    submission: status ? { processing_status: status, result: { final_score: '8', published_at: deadline } } : null,
  })
  const rows = [row('late', '2026-12-01'), row('later', '2027-01-03'), row('soon', '2027-01-01T01:00:00Z'),
    { ...row('unknown', null), submissionError: 'Unavailable' }, row('pending', null, 'PENDING_REVIEW'),
    row('old', '2026-12-01', 'PUBLISHED'), row('new', '2026-12-31', 'PUBLISHED'), row('failed', null, 'PROCESSING_ERROR')]
  const data = overview(rows, now)
  assert.deepEqual(data.todo.map(r => r.assignment.id), ['soon', 'later'])
  assert.deepEqual(data.recent.map(r => r.assignment.id), ['new', 'old'])
  assert.equal(data.processing.length, 1)
  assert.equal(data.unavailable.length, 1)
  assert.equal(data.issues.length, 1)
  assert.deepEqual(rows.map(r => actionFor(r, now)), ['View assignment', 'Submit', 'Submit', 'Retry', 'Track progress', 'View result', 'View result', 'View status'])
  assert.equal(resultGroup(rows[4]), 'Pending review')
  assert.equal(actionFor(rows[2], Date.parse(rows[2].assignment.deadline_at)), 'View assignment')
})

test('student status reads keep order and use at most three concurrent requests', async () => {
  const { loadStudentResultRows } = await load('features/student/results/studentResultsPresentation.ts')
  let active = 0, peak = 0
  const assignments = Array.from({ length: 11 }, (_, id) => ({ id: String(id) }))
  const rows = await loadStudentResultRows(assignments, async () => {
    peak = Math.max(peak, ++active)
    await new Promise(resolve => setTimeout(resolve, 2))
    active--
    return null
  })
  assert.equal(peak, 3)
  assert.deepEqual(rows.map(row => row.assignment), assignments)
})

test('monitoring separates blocked submissions from pending and never infers a running job', async () => {
  const { monitorState, monitorRows } = await load('features/lecturer/jobs/monitoring.ts')
  const rows = [
    { learner: 'Demo A', publication: 'Unpublished' },
    { learner: 'Demo B', publication: 'Unpublished', blocked: true },
    { learner: 'Demo C', publication: 'Pending review' },
    { learner: 'Demo D', publication: 'Published' },
    { learner: 'Demo E', publication: 'Unpublished', risk: 'Scan failed' },
  ]
  assert.deepEqual(rows.map(monitorState), ['Unpublished', 'Blocked', 'Pending review', 'Published', 'Blocked'])
  assert.deepEqual(monitorRows(rows, ' DEMO b ', 'Blocked'), [rows[1]])
  assert.deepEqual(monitorRows(rows, '', 'Unpublished'), [rows[0]])
  assert.deepEqual(monitorRows(rows, '', 'All'), rows)
})

test('timeline distinguishes generation, absent batch job, blockers and confirmed publication', async () => {
  const { timeline } = await load('features/lecturer/jobs/monitoring.ts')
  const detail = { jobs: [{ stage: 'JUDGE', state: 'FAILED', generation: 1 }, { stage: 'JUDGE', state: 'RUNNING', generation: 2 },
    { stage: 'STATIC', state: 'RETRY_WAIT', generation: 1 }], evaluation: null, similarity: null }
  const stages = timeline(detail, true)
  assert.equal(stages.length, 7)
  assert.equal(stages[1].status, 'Running')
  assert.equal(stages[2].status, 'Waiting for retry')
  assert.match(stages[3].description, /deadline/)
  assert.equal(stages[6].status, 'Not published')
  const blocked = timeline({ ...detail, assessment_blocker: { code: 'SCAN_FAILED' } }, false)
  assert.equal(blocked[3].status, 'Failed')
  assert.equal(blocked[4].status, 'Blocked')
  const failed = timeline({ ...detail, assessment_blocker: { code: 'ASSESS_FAILED' },
    jobs: [{ stage: 'ASSESS', state: 'FAILED', generation: 1 }] }, false)
  assert.equal(failed[4].status, 'Failed')
  assert.match(failed[4].description, /ASSESS_FAILED/)
  assert.equal(timeline({ ...detail, jobs: [] }, false)[3].status, 'No result')
  const published = timeline({ ...detail, jobs: [], evaluation: { publication_status: 'PUBLISHED' } }, false)
  assert.equal(published[6].status, 'Published')
  assert.equal(published[1].status, 'No result')
})

test('lecturer overview selects one non-draft and orders upcoming open deadlines', async () => {
  const { upcoming, selectedAssignment } = await load('features/lecturer/dashboard/overview.ts')
  const now = Date.parse('2027-01-01T00:00:00Z')
  const items = ['DRAFT', 'OPEN', 'OPEN', 'GRADING', 'OPEN', 'OPEN'].map((status, i) => ({
    status, id: String(i), deadline_at: ['2027-01-02', '2027-01-04', '2027-01-02', '2027-01-03', null, '2026-12-31'][i],
  }))
  assert.deepEqual(upcoming(items, now).map(item => item.id), ['2', '1'])
  assert.equal(selectedAssignment(items, null).id, '3')
  assert.equal(selectedAssignment(items, '2').id, '2')
  assert.equal(selectedAssignment([items[0]], '0'), undefined)
  assert.equal(selectedAssignment(items, 'missing'), undefined)
})

test('dashboard totals include published high risk but only unresolved submissions require action', async () => {
  const { reviewOverview } = await load('features/lecturer/dashboard/overview.ts')
  const rows = [
    { id: 'a', publication: 'Pending review', risk: 'Low' },
    { id: 'b', publication: 'Published', risk: 'High' },
    { id: 'c', publication: 'Pending review', risk: 'High' },
    { id: 'd', publication: 'Unpublished', blocked: true },
    { id: 'e', publication: 'Unpublished', risk: 'No result' },
  ]
  const overview = reviewOverview(rows)
  assert.equal(overview.total, 5)
  assert.equal(overview.high, 2)
  assert.equal(overview.review, 2)
  assert.equal(overview.published, 1)
  assert.deepEqual(overview.actions.map(row => row.id), ['c', 'a', 'd'])
  assert.deepEqual(reviewOverview([]).actions, [])
})

test('student progress explains each snapshot without inventing intermediate jobs or exposing results', async () => {
  const { SubmissionProgress } = await load('features/student/submissions/SubmissionProgress.tsx')
  const { PublishedResultPanel } = await load('features/student/results/components/PublishedResultPanel.tsx')
  const render = (status, deadline = '2099-01-01T00:00:00Z') => renderToStaticMarkup(h(SubmissionProgress, { status, deadline }))
  for (const [status, message] of Object.entries({
    ACCEPTED: /saved/, JUDGING: /test cases/, WAITING_EVIDENCE: /deadline/,
    ASSESSING: /rubric/, PENDING_REVIEW: /lecturer/, PUBLISHED: /published/, PROCESSING_ERROR: /contact/i,
  })) {
    const html = render(status)
    assert.match(html, message)
    assert.doesNotMatch(html, /PENDING_DISPATCH|STATIC|Viva|risk level|generation/)
    if (status !== 'PUBLISHED') {
      const result = renderToStaticMarkup(h(PublishedResultPanel, { assignment: { title: 'Demo' },
        submission: { processing_status: status, result: { final_score: '9.87', feedback_for_student: 'Private', criterion_scores: null } } }))
      assert.doesNotMatch(result, /9.87|Private/)
    }
  }
  assert.doesNotMatch(render('WAITING_EVIDENCE', '2020-01-01T00:00:00Z'), /before the deadline/)
  assert.doesNotMatch(render('PROCESSING_ERROR'), /aria-current/)
})

test('lecturer evidence separates returned data from jobs, retries and batch timing', async () => {
  const { evidenceSummary } = await load('features/lecturer/submissions/evidenceSummary.ts')
  const detail = { sandbox: { verdict: 'WA', passed_count: 1, total_count: 3 }, similarity: null,
    jobs: [{ stage: 'STATIC', generation: 2, state: 'PENDING_DISPATCH' }, { stage: 'STATIC', generation: 1, state: 'FAILED' }] }
  const before = evidenceSummary(detail, true)
  assert.match(before.judge, /WA.*1\/3/)
  assert.match(before.staticAnalysis, /dispatch/i)
  assert.match(before.similarity, /deadline/)
  assert.doesNotMatch(before.message, /failed/i)
  const ready = evidenceSummary({ ...detail, jobs: [], code_metrics: { parse_status: 'PARTIAL', loc: 0 },
    similarity: { risk_level: 'low', max_similarity: '0.00', matched_lines: [] } }, false)
  assert.match(ready.staticAnalysis, /Partial.*0 lines/)
  assert.match(ready.similarity, /No matches/)
  assert.doesNotMatch(ready.message, /approved|published|in progress/i)
  assert.match(evidenceSummary({ ...detail, jobs: [{ stage: 'ASSESS', state: 'FAILED', generation: 1 }] }, false).message, /failed/i)
  assert.match(evidenceSummary({ ...detail, assessment_blocker: { code: 'SCAN_TIMEOUT' } }, true).message, /SCAN_TIMEOUT/)
})

test('assignment progress counts confirmed evidence, not pending jobs or missing scores', async () => {
  const { summarize, countdown } = await load('features/lecturer/assignments/assignmentProgress.ts')
  const pending = { publication: 'Unpublished', risk: 'No result', aiScore: null }
  const summary = summarize([
    pending, { ...pending, blocked: true, risk: 'Scan failed' },
    { ...pending, risk: 'Low', aiScore: '0.00', publication: 'Published' },
    { ...pending, risk: 'High', aiScore: '8.50', publication: 'Pending review' },
  ])
  assert.deepEqual(summary, { total: 4, scanned: 2, assessed: 2, review: 1, waiting: 1, published: 1, blocked: 1 })
  assert.equal(summarize([]).total, 0)
  const end = '2027-01-02T10:00:00Z'
  assert.equal(countdown(end, Date.parse(end) - 90060000), '1d 1h 1m left')
  assert.equal(countdown(end, Date.parse(end) - 1), 'Less than a minute left')
  assert.equal(countdown(end, Date.parse(end)), 'Deadline reached')
  assert.equal(countdown(null, 0), 'No deadline set')
  assert.equal(countdown('invalid', 0), 'Deadline unavailable')
})

test('assignment browser lists available work and searches Vietnamese titles without accents', async () => {
  const { AssignmentBrowser, searchAssignments } = await load('features/lecturer/gradebook/AssignmentBrowser.tsx')
  const items = [
    { id: 'a', title: 'Đồ thị', language: 'cpp', status: 'OPEN', deadline_at: null },
    { id: 'b', title: 'Loops', language: 'python', status: 'CLOSED', deadline_at: null },
  ]
  assert.deepEqual(searchAssignments(items, '  DO THI '), [items[0]])
  assert.deepEqual(searchAssignments(items, 'missing'), [])
  assert.equal(searchAssignments(items, ' ').length, 2)
  const render = props => renderToStaticMarkup(h(AssignmentBrowser, { items, ...props }))
  assert.match(render({}), /Search assignments.*Đồ thị.*C\+\+.*Open.*Loops.*Python.*Closed/)
  assert.match(render({ selected: items[1] }), /All assignments/)
  assert.match(render({ items: [] }), /No assignments/)
})

test('Similarity & Viva is lecturer-only and counts all results separately from filters', async () => {
  const { lecturerNavigation, studentNavigation } = await load('app/navigation.ts')
  const links = groups => groups.flatMap(group => group.items).filter(item => item.to === '/lecturer/similarity-viva')
  assert.equal(links(lecturerNavigation)[0]?.label, 'Similarity & Viva')
  assert.equal(links(studentNavigation).length, 0)
  const { riskCounts, filterSubmissions } = await load('features/lecturer/gradebook/submissionFilters.ts')
  const rows = ['High', 'Low', 'No result', 'Medium', 'Unknown', 'Scan failed', 'High'].map((risk, i) =>
    ({ risk, learner: 'Demo ' + i, assignmentTitle: 'Loops', publication: i ? 'Unpublished' : 'Published' }))
  assert.deepEqual(riskCounts(rows), { High: 2, Low: 1, Medium: 1, other: 3 })
  assert.deepEqual(filterSubmissions(rows, ' DEMO ', 'High', 'Unpublished'), [rows[6]])
  assert.deepEqual(filterSubmissions(rows, '', 'No result', 'ALL'), [rows[2]])
  assert.deepEqual(filterSubmissions(rows, '', 'Scan failed', 'ALL'), [rows[5]])
})

test('Viva remains visible before assessment and hides expected answers until expanded', async () => {
  const { VivaQuestions } = await load('features/lecturer/submissions/components/VivaQuestions.tsx')
  const render = props => renderToStaticMarkup(h(VivaQuestions, props))
  const waiting = render({ questions: [], emptyMessage: 'Waiting for AI assessment.' })
  assert.match(waiting, /Viva questions/)
  assert.match(waiting, /Waiting for AI assessment/)
  assert.doesNotMatch(waiting, /synthetic|<details/)
  const html = render({ source: 'one\ntwo\n', questions: [{ question: 'Why?', expected_answer: 'Example',
    evidence_lines: [{ from_line: 1, to_line: 2 }, { from_line: 0, to_line: 3 }] }] })
  assert.match(html, /<details><summary>.*Expected answer.*Example/i)
  assert.match(html, /1–2/)
  assert.doesNotMatch(html, /0–3/)
})

test('tab restoration checks the cookie identity, isolates mock mode and forgets logout', async t => {
  const { rememberTab, restoreTab, forgetTab } = await load('features/auth/tabSession.ts')
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })
  const data = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key),
  } })
  const user = { id: 'u', role: 'lecturer', username: 'demo', displayName: 'Demo' }
  const request = t.mock.method(globalThis, 'fetch', async () => ok({ access_token: 'fresh', user: { ...user, display_name: 'Updated' } }))
  assert.equal(await restoreTab('api'), null)
  rememberTab('mock', user)
  assert.deepEqual((await restoreTab('mock')).user, user)
  assert.equal(await restoreTab('api'), null)
  assert.equal(request.mock.callCount(), 0)
  rememberTab('api', user)
  assert.deepEqual(JSON.parse([...data.values()][0]), { mode: 'api', id: 'u', role: 'lecturer' })
  const session = await restoreTab('api')
  assert.equal(session.accessToken, 'fresh')
  assert.equal(session.user.displayName, 'Updated')
  rememberTab('api', { ...user, role: 'student' })
  await assert.rejects(restoreTab('api'), /Account changed/)
  forgetTab()
  assert.equal(await restoreTab('api'), null)
  assert.equal(request.mock.callCount(), 2)
  Object.defineProperty(globalThis, 'sessionStorage', { get() { throw new Error('blocked') } })
  rememberTab('api', user)
  assert.equal(await restoreTab('api'), null)
  forgetTab()
})

test('one cookie refresh handles concurrent reads without changing the session key', async t => {
  const client = await load('shared/api/client.ts')
  const { refreshSession } = await load('features/auth/auth.api.ts')
  const user = { id: 'u', role: 'student', username: 'demo' }
  const expire = t.mock.fn()
  t.after(client.onSessionExpired('old', expire, () => refreshSession(user)))
  let refreshes = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/v1/auth/refresh') {
      refreshes++
      assert.equal(options.headers.get('X-Auth-Request'), '1')
      assert.equal(options.headers.has('Authorization'), false)
      assert.equal(options.method, 'POST')
      assert.equal(options.body, undefined)
      return ok({ access_token: 'new', expires_in: 3600, user })
    }
    return options.headers.get('Authorization') === 'Bearer new' ? ok('done') : new Response(null, { status: 401 })
  })
  const read = () => client.apiRequest('/read', { token: 'old' })
  await Promise.all([read(), read(), read()])
  assert.equal((await read()).data, 'done')
  assert.equal(refreshes, 1)
  assert.equal(expire.mock.callCount(), 0)
})

test('a rejected mutation is not replayed and a renewed session remains usable', async t => {
  const client = await load('shared/api/client.ts')
  const expire = t.mock.fn()
  t.after(client.onSessionExpired('old', expire, async () => ({ accessToken: 'new' })))
  const calls = t.mock.method(globalThis, 'fetch', async (_, options) =>
    options.headers.get('Authorization') === 'Bearer new' ? ok('ready') : new Response(null, { status: 401 }))
  await assert.rejects(client.apiRequest('/submit', { token: 'old', method: 'POST' }), { status: 401, code: 'SESSION_RENEWED' })
  assert.equal(calls.mock.callCount(), 1)
  assert.equal(expire.mock.callCount(), 0)
  assert.equal((await client.apiRequest('/read', { token: 'old' })).data, 'ready')
})

test('dashboard includes late pages and drafts in workspace counts', async t => {
  const api = await load('features/lecturer/assignments/assignment.api.ts')
  t.mock.method(globalThis, 'fetch', async url => {
    const first = url.includes('page=1&')
    const data = first ? Array.from({ length: 100 }, (_, i) => ({ id: String(i), status: 'OPEN' })) : [{ id: 'd', status: 'DRAFT' }]
    return Response.json({ success: true, data, pagination: { total_pages: 2, total: 101 } })
  })
  const result = await api.listAllAssignments(token)
  assert.equal(result.assignments.length, 101)
  assert.equal(result.total, 101)
  assert.equal(result.assignments[100].status, 'DRAFT')
})

test('a temporary renewal outage preserves the session and does not start an upload', async t => {
  const client = await load('shared/api/client.ts')
  const { ApiError } = await load('shared/api/errors.ts')
  const expire = t.mock.fn()
  let attempts = 0
  t.after(client.onSessionExpired('initial', expire, async () => {
    if (!attempts++) throw new ApiError('Unavailable', 503)
    return { accessToken: 'renewed' }
  }, Date.now()))
  const send = t.mock.method(globalThis, 'fetch', async () => ok('sent'))
  const submit = () => client.apiRequest('/submit', { token: 'initial', method: 'POST' })
  await assert.rejects(submit(), { code: 'REFRESH_UNAVAILABLE', status: 0 })
  assert.equal(send.mock.callCount(), 0)
  assert.equal(expire.mock.callCount(), 0)
  await submit()
  assert.equal(send.mock.callCount(), 1)
})

test('a different user or role cannot replace the signed-in profile on renewal', async t => {
  const { refreshSession } = await load('features/auth/auth.api.ts')
  const user = { id: 'u', username: 'demo', role: 'student' }
  let next
  t.mock.method(globalThis, 'fetch', async () => ok({ access_token: 'changed', user: next }))
  for (next of [{ ...user, id: 'other' }, { ...user, role: 'lecturer' }]) {
    await assert.rejects(refreshSession(user), /Account changed/)
  }
})

test('logout waits for a pending renewal and prevents its read from continuing', async t => {
  const client = await load('shared/api/client.ts')
  const { logoutWithApi } = await load('features/auth/auth.api.ts')
  const pending = Promise.withResolvers()
  t.after(client.onSessionExpired('initial', () => {}, () => pending.promise, Date.now()))
  const calls = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/v1/auth/logout')
    assert.equal(options.headers.get('Authorization'), 'Bearer latest')
    return ok({ logged_out: true })
  })
  const read = client.apiRequest('/read', { token: 'initial' })
  const exit = logoutWithApi('initial')
  pending.resolve({ accessToken: 'latest' })
  await assert.rejects(read, { name: 'AbortError' })
  await exit
  assert.equal(calls.mock.callCount(), 1)
})

test('expired refresh ends the session and never recursively retries', async t => {
  const client = await load('shared/api/client.ts')
  const { refreshSession } = await load('features/auth/auth.api.ts')
  const expire = t.mock.fn()
  t.after(client.onSessionExpired('expired', expire, () => refreshSession({ id: 'u', role: 'student' })))
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  await assert.rejects(client.apiRequest('/read', { token: 'expired' }), { status: 401 })
  assert.equal(calls.mock.callCount(), 2)
  assert.equal(expire.mock.callCount(), 1)
})

test('if a results page disappears, the last available page is loaded', async t => {
  const { loadResultsPage } = await load('features/student/results/studentResultsPresentation.ts')
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/submissions/me')) return ok({ processing_status: 'ACCEPTED', submission: { id: 's', assignment_id: 'a' } })
    return Response.json({ success: true, data: url.includes('page=1&') ? [{ id: 'a' }] : [],
      pagination: { total: 1, total_pages: 1 } })
  })
  const result = await loadResultsPage(token, 2, new AbortController().signal)
  assert.equal(result.page, 1)
  assert.equal(result.rows.length, 1)
  assert.equal(calls.mock.callCount(), 3)
})

test('result page only loads submission status for the requested page and defers rubrics', async t => {
  const api = await load('features/student/results/studentResultsPresentation.ts')
  const urls = []
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url)
    if (url.includes('?page=')) return Response.json({ success: true, data: [{ id: 'a' }], pagination: { total: 9, total_pages: 2 } })
    return ok({ submission: { id: 's', assignment_id: 'a' }, processing_status: 'PUBLISHED', result: { criterion_scores: [{ criterion_key: 'c' }] } })
  })
  const page = await api.loadResultsPage(token, 2, new AbortController().signal)
  assert.equal(page.rows.length, 1)
  assert.deepEqual(urls, ['/api/v1/assignments?page=2&limit=8', '/api/v1/assignments/a/submissions/me'])
})

test('status GETs propagate the cancellation signal, including paged gradebook', async t => {
  const { getMySubmission } = await load('features/student/submissions/submission.api.ts')
  const { getReview } = await load('features/lecturer/submissions/review.api.ts')
  const { gradebook } = await load('features/lecturer/gradebook/gradebook.api.ts')
  const controller = new AbortController()
  const { signal } = controller
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options.signal)
    assert.ok(!options.method || options.method === 'GET')
    if (url.includes('gradebook')) return Response.json({ success: true, data: [], pagination: { total_pages: 2 } })
    return ok({ submission: { id: 's', assignment_id: 'a' }, processing_status: 'JUDGING' })
  })
  await getMySubmission(token, 'a', signal)
  await getReview(token, 'a', 's', signal)
  await gradebook(token, 'a', 'Demo', signal)
  assert.equal(calls.length, 4)
  assert.ok(calls.every(value => !value.aborted))
  controller.abort()
  assert.ok(calls.every(value => value.aborted))
})

test('GET failures carry Retry-After to the polling scheduler', async t => {
  const { getReview } = await load('features/lecturer/submissions/review.api.ts')
  t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 429, headers: { 'Retry-After': '45' } }))
  await assert.rejects(getReview(token, 'a', 's'), { status: 429, retryAfterMs: 45000 })
})

test('leaving results cancels the assignment list before another page is requested', async t => {
  const { listAllAssignments } = await load('features/student/assignments/assignment.api.ts')
  const controller = new AbortController()
  const send = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort()
    return Response.json({ success: true, data: [], pagination: { total_pages: 2 } })
  })
  await assert.rejects(listAllAssignments(token, controller.signal), { name: 'AbortError' })
  assert.equal(send.mock.callCount(), 1)
})

test('a missing or mismatched refresh cannot clear an existing submission receipt', async t => {
  const { refreshKnownSubmission } = await load('features/student/submissions/submission.api.ts')
  let response
  t.mock.method(globalThis, 'fetch', async () => response)
  for (response of [
    Response.json({ error: { code: 'SUBMISSION_NOT_FOUND' } }, { status: 404 }),
    ok({ submission: { id: 's', assignment_id: 'wrong' } }),
    ok({ submission: { id: 'wrong', assignment_id: 'a' } }),
  ]) await assert.rejects(refreshKnownSubmission(token, 'a', 's', new AbortController().signal), /could not be confirmed/)
})

test('manual-only mode never starts automatically, including after tab resume', async t => {
  const { startPolling } = await load('shared/polling.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = new EventTarget()
  const network = Object.assign(new EventTarget(), { navigator: { onLine: true } })
  const seen = []
  const loop = startPolling(null, async () => 'manual', value => seen.push(value), () => {}, page, network)
  t.after(() => loop.stop())
  page.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(60000)
  await new Promise(setImmediate)
  assert.deepEqual(seen, [])
  loop.refresh()
  await new Promise(setImmediate)
  t.mock.timers.tick(60000)
  await new Promise(setImmediate)
  assert.deepEqual(seen, ['manual'])
})

test('polling policy distinguishes active, waiting, manual and terminal states', async () => {
  const student = await load('features/student/submissions/submissionPresentation.ts')
  const lecturer = await load('features/lecturer/lecturerPresentation.ts')
  for (const s of ['ACCEPTED', 'JUDGING', 'ASSESSING']) assert.equal(student.submissionDelay(s), 5000)
  for (const s of ['WAITING_EVIDENCE', 'PENDING_REVIEW']) assert.equal(student.submissionDelay(s), 30000)
  for (const s of ['PROCESSING_ERROR', 'PUBLISHED', undefined]) assert.equal(student.submissionDelay(s), null)
  const detail = { jobs: [], evaluation: null }
  assert.equal(lecturer.reviewDelay(detail), 30000)
  assert.equal(lecturer.reviewDelay({ ...detail, jobs: [{ state: 'RUNNING' }] }), 5000)
  assert.equal(lecturer.reviewDelay({ ...detail, jobs: [{ state: 'RETRY_WAIT' }] }), 30000)
  const failed = { stage: 'JUDGE', state: 'FAILED', generation: 1 }
  const success = { stage: 'JUDGE', state: 'SUCCEEDED', generation: 2 }
  assert.equal(lecturer.reviewDelay({ ...detail, jobs: [success, failed] }), 30000)
  assert.equal(lecturer.reviewDelay({ ...detail, jobs: [failed, success] }), 30000)
  assert.equal(lecturer.reviewDelay({ ...detail, jobs: [failed] }), null)
  assert.equal(lecturer.reviewDelay({ ...detail, assessment_blocker: { code: 'FAILED' } }), null)
  assert.equal(lecturer.reviewDelay({ ...detail, evaluation: { publication_status: 'PUBLISHED' } }), null)
  assert.equal(lecturer.gradebookDelay('GRADING', [{ publication: 'Unpublished' }]), 5000)
  assert.equal(lecturer.gradebookDelay('GRADING', [{ publication: 'Pending review' }]), 30000)
  assert.equal(lecturer.gradebookDelay('CLOSED', [{ publication: 'Published' }]), null)
  assert.equal(lecturer.gradebookDelay('OPEN', []), 30000)
})

test('polling serializes manual and scheduled reads, pauses and discards stale responses', async t => {
  const { startPolling } = await load('shared/polling.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = new EventTarget()
  const network = new EventTarget()
  network.navigator = { onLine: true }
  const requests = [], received = []
  const loop = startPolling(5000, signal => new Promise(resolve => requests.push({ resolve, signal })),
    value => received.push(value), () => {}, page, network)
  t.after(() => loop.stop())
  t.mock.timers.tick(4999)
  assert.equal(requests.length, 0)
  t.mock.timers.tick(1)
  loop.refresh()
  t.mock.timers.tick(6000)
  assert.equal(requests.length, 1)
  page.hidden = true
  page.dispatchEvent(new Event('visibilitychange'))
  assert.equal(requests[0].signal.aborted, true)
  requests[0].resolve('stale')
  await new Promise(setImmediate)
  network.navigator.onLine = false
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(60000)
  assert.equal(requests.length, 1)
  network.navigator.onLine = true
  network.dispatchEvent(new Event('online'))
  assert.equal(requests.length, 2)
  requests[1].resolve('new')
  await new Promise(setImmediate)
  assert.deepEqual(received, ['new'])
  loop.stop()
  t.mock.timers.tick(30000)
  assert.equal(requests.length, 2)
})

test('three failures pause automatic reads, respect server delay and allow manual recovery', async t => {
  const { startPolling } = await load('shared/polling.ts')
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const network = Object.assign(new EventTarget(), { navigator: { onLine: true } })
  let calls = 0, value
  const loop = startPolling(5000, async () => {
    if (++calls <= 3) throw Object.assign(new Error(), { retryAfterMs: 12000 })
    return 'recovered'
  }, next => { value = next }, () => {}, new EventTarget(), network)
  t.after(() => loop.stop())
  for (const ms of [5000, 11999, 1, 12000, 60000]) {
    t.mock.timers.tick(ms)
    await new Promise(setImmediate)
    if (ms === 11999) assert.equal(calls, 1)
  }
  assert.equal(calls, 3)
  loop.refresh()
  await new Promise(setImmediate)
  assert.equal(value, 'recovered')
})

test('reconnect cannot report current evidence before a successful refresh', async t => {
  const { startPolling } = await load('shared/polling.ts')
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const network = Object.assign(new EventTarget(), { navigator: { onLine: true } })
  const states = []
  let calls = 0
  const loop = startPolling(5000, async () => {
    if (++calls === 1) throw Object.assign(new Error(), { status: 429, retryAfterMs: 10000 })
    return 'updated'
  }, () => {}, state => states.push(state), new EventTarget(), network)
  t.after(() => loop.stop())
  loop.refresh()
  await new Promise(setImmediate)
  network.navigator.onLine = false
  network.dispatchEvent(new Event('offline'))
  network.navigator.onLine = true
  network.dispatchEvent(new Event('online'))
  assert.equal(states.at(-1), 'stale')
  t.mock.timers.tick(10000)
  await new Promise(setImmediate)
  assert.equal(states.at(-1), 'idle')
})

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

test('student status rejects a receipt for another assignment even on retry', async t => {
  const { checkedSubmission } = await load('features/student/submissions/submission.api.ts')
  t.mock.method(globalThis, 'fetch', async () => ok({
    processing_status: 'PUBLISHED', submission: { id: 's', assignment_id: 'b' }, result: { final_score: '7' },
  }))
  await assert.rejects(checkedSubmission(token, 'a', new AbortController().signal), /could not be confirmed/)
})

test('student projection drops premature results and diagnostics', async t => {
  const { getMySubmission } = await load('features/student/submissions/submission.api.ts')
  t.mock.method(globalThis, 'fetch', async () => ok({
    processing_status: 'PENDING_REVIEW', submission: { id: 's', assignment_id: 'a' },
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
    ['s1','High','0.00','Pending review'], ['s2','No result',null,'Unpublished'],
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

const span = (from_line, to_line = from_line) => ({ from_line, to_line })
const source = { source_code: '# one\r\n# two\r\n', original_filename: 'test.py', language: 'python' }
const scan = { risk_level: 'high', max_similarity: '85.00', matched_lines: [span(1, 2)] }
const questions = Array.from({ length: 4 }, (_, i) => ({
  question: 'Why ' + i + '?', expected_answer: 'Example', evidence_lines: [span(2)],
}))

test('invalid UTF-8 never reaches multipart upload', async t => {
  const { submitSolution } = await load('features/student/submissions/submission.api.ts')
  const send = t.mock.method(globalThis, 'fetch', async () => ok({}))
  await assert.rejects(submitSolution(token, 'a', new File([Uint8Array.of(0xc3, 0x28)], 'bad.py')), /UTF-8/)
  assert.equal(send.mock.callCount(), 0)
})

test('distinguishes scan states, never treats missing evidence as a clean scan', async () => {
  const { Evidence } = await load('features/lecturer/submissions/Evidence.tsx')
  const job = (state, generation) => ({ stage: 'SIMILARITY', state, generation })
  const view = (similarity, jobs = []) => renderToStaticMarkup(h(Evidence, { similarity, jobs, source }))
  assert.match(view(null), /No result/)
  assert.match(view(null, [job('PENDING_DISPATCH', 1)]), /Not scanned/)
  assert.match(view(null, [job('FAILED', 1)]), /Scan failed/)
  assert.match(view(null, [job('RUNNING', 2), job('FAILED', 1)]), /Scanning/)
  assert.match(view({ ...scan, risk_level: 'other' }), /Unknown/)
  assert.match(view({ risk_level: 'low', max_similarity: '0.00', matched_lines: [] }), /No matches/)
  assert.doesNotMatch(view({ ...scan, risk_level: 'low' }), /No matches/)
})

test('unapproved reports stay inert and invalid ranges are not clipped into matches', async () => {
  const { Evidence } = await load('features/lecturer/submissions/Evidence.tsx')
  for (const report_url of ['http://example.invalid/a', 'https://example.invalid/a', 'javascript:void(0)']) {
    const html = renderToStaticMarkup(h(Evidence, { source, similarity: { ...scan, report_url, matched_lines: [span(1, 3)] } }))
    assert.doesNotMatch(html, /href=|is-matched|example.invalid/)
    assert.match(html, /Report unavailable/)
  }
})

test('batch-level scan failures reach both gradebook and detail without per-submission jobs', async t => {
  const { gradebook } = await load('features/lecturer/gradebook/gradebook.api.ts')
  const { Evidence } = await load('features/lecturer/submissions/Evidence.tsx')
  const codes = ['SCAN_FAILED', 'SCAN_TIMEOUT', 'SCAN_POST_UNKNOWN', 'SCAN_POLL_FAILED', 'SCAN_REJECTED', 'INVALID_SCAN']
  const data = [...codes, 'WORKER_ERROR', null].map((code, i) => ({
    submission: { assignment_id: 'a', id: String(i) }, assessment_blocker: code && { code },
    risk_level: code ? null : 'unexpected',
  }))
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data, pagination: { total_pages: 1 } }))
  assert.deepEqual((await gradebook(token, 'a', 'A')).map(row => row.risk),
    [...codes.map(() => 'Scan failed'), 'No result', 'Unknown'])
  for (const blocker of codes) {
    assert.match(renderToStaticMarkup(h(Evidence, { source, similarity: null, jobs: [], blocker })), /Scan failed/)
  }
})

test('shared viewer rejects out-of-file mock ranges instead of clipping', async () => {
  const { MatchedCodeViewer } = await load('features/lecturer/submissions/components/MatchedCodeViewer.tsx')
  const html = renderToStaticMarkup(h(MatchedCodeViewer, {
    detail: { source: 'one\ntwo\n', language: 'cpp', filename: 'demo.cpp' },
    ranges: [{ start_line: 1, end_line: 3, reason: 'Out of file' }],
  }))
  assert.doesNotMatch(html, /is-matched|Out of file/)
})

test('lecturer score confirmation stays visible without an assessment or a usable score', async () => {
  const { PublishForm } = await load('features/lecturer/submissions/PublishForm.tsx')
  const render = (evaluation, blocker = null) => renderToStaticMarkup(h(PublishForm, {
    evaluation, blocker, source, similarity: { risk_level: 'low', max_similarity: '0.00', matched_lines: [] }, refreshState: 'idle',
  }))
  const pending = { evaluation_id: 'e', publication_status: 'PENDING_REVIEW', viva_questions: [] }
  for (const html of [render(null), render(null, { code: 'NO_EVIDENCE' }), render({ ...pending, publication_status: 'UNPUBLISHED' }),
    ...[null, undefined, '', ' ', '11', 'NaN'].map(ai_score => render({ ...pending, ai_score }))]) {
    assert.match(html, /Review and publish/)
    assert.match(html, /<button[^>]*disabled[^>]*>Publish score/)
    assert.doesNotMatch(html, /<select|<textarea/)
  }
  assert.match(render(null, { code: 'NO_EVIDENCE' }), /NO_EVIDENCE/)
  assert.match(render({ ...pending, ai_score: '0.00' }), /Keep AI score \(0.00\)/)
  const published = render({ ...pending, publication_status: 'PUBLISHED', final_score: '7.50' })
  assert.match(published, /Review and publish/)
  assert.match(published, /Final score 7.50/)
  assert.doesNotMatch(published, /<button|<select/)
})

test('publication is unavailable without complete, source-bound high-risk evidence', async () => {
  const { PublishForm } = await load('features/lecturer/submissions/PublishForm.tsx')
  const view = (viva_questions, similarity = scan, file = source, blocker = null) =>
    renderToStaticMarkup(h(PublishForm, { source: file, similarity, blocker, refreshState: 'idle',
      evaluation: { evaluation_id: 'e', ai_score: '8', publication_status: 'PENDING_REVIEW', viva_questions } }))
  const valid = questions.slice(0, 2)
  const stale = renderToStaticMarkup(h(PublishForm, { source, similarity: scan, refreshState: 'paused',
    evaluation: { evaluation_id: 'e', ai_score: '8', publication_status: 'PENDING_REVIEW', viva_questions: valid } }))
  assert.match(stale, /Refresh the review before publishing/)
  assert.match(stale, /<fieldset(?! disabled)/)
  for (const n of [0, 1, 4]) assert.doesNotMatch(view(questions.slice(0, n)), /<fieldset/)
  for (const n of [2, 3]) assert.match(view(questions.slice(0, n)), /<fieldset/)
  for (const matched_lines of [[], [span(0)], [span(2, 1)], [span(1.5)], [span(1, 3)], [span(1)], [null], null]) {
    assert.doesNotMatch(view(valid, { ...scan, matched_lines }), /<fieldset/)
  }
  for (const change of [{ question: ' ' }, { expected_answer: '' }, { evidence_lines: [] }, { evidence_lines: [span(0)] }]) {
    assert.doesNotMatch(view([valid[0], { ...valid[1], ...change }]), /<fieldset/)
  }
  assert.doesNotMatch(view(valid, null), /<fieldset/)
  assert.doesNotMatch(view(valid, { ...scan, risk_level: 'other' }), /<fieldset/)
  assert.doesNotMatch(view(valid, scan, null), /<fieldset/)
  assert.doesNotMatch(view(valid, scan, source, { code: 'BLOCKED' }), /<fieldset/)
  assert.match(view([], { risk_level: 'low', max_similarity: '0.00', matched_lines: [] }), /<fieldset/)
})

test('mock high-risk review also requires complete Viva evidence', async () => {
  const { mockPublicationBlock } = await load('features/lecturer/submissions/submissionReview.mock.api.ts')
  const { vivaFixtures } = await load('mocks/fixtures/submissionReviews.ts')
  const id = 'submission-synthetic-02'
  assert.ok(vivaFixtures[id].every(q => q.evidence_lines?.length))
  assert.equal(mockPublicationBlock(id), null)
  const original = vivaFixtures[id]
  try {
    vivaFixtures[id] = original.slice(0, 1)
    assert.match(mockPublicationBlock(id), /Viva/)
  } finally {
    vivaFixtures[id] = original
  }
})
