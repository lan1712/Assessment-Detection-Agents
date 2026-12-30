import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { tsImport } from 'tsx/esm/api'
import { createServer } from 'vite'

async function loadWeb(t, baseUrl) {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    oxc: { jsx: { runtime: 'automatic' } },
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(baseUrl) },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  return path => vite.ssrLoadModule(path === '@react-router'
    ? '/tests/fixtures/react-router.ts'
    : '/src/' + path)
}

test('loginWithApi reads login and me from the local Auth router', async t => {
  const { createApp } = await tsImport('../../backend/src/app.ts', import.meta.url)
  const password = randomUUID()
  const hash = await bcrypt.hash(password, 4)
  const users = ['LECTURER', 'STUDENT'].map(role => ({
    id: randomUUID(), username: 'demo_' + role.toLowerCase(), display_name: 'Demo ' + role,
    role, student_code: role === 'STUDENT' ? 'S001' : null, is_active: true, password_hash: hash,
  }))
  const app = createApp({
    findByUsername: async name => users.find(user => user.username === name) ?? null,
    findById: async id => users.find(user => user.id === id) ?? null,
  }, {
    jwtSecret: randomUUID(), jwtIssuer: 'fixture', jwtAudience: 'fixture',
    revocations: { isRevoked: async () => false, revoke: async () => {} },
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  const load = await loadWeb(t, 'http://127.0.0.1:' + server.address().port)
  const { loginWithApi } = await load('features/auth/auth.api.ts')
  for (const user of users) {
    const session = await loginWithApi(user.username, password)
    assert.deepEqual(session.user, {
      id: user.id, username: user.username, displayName: user.display_name, role: user.role.toLowerCase(),
      ...(user.role === 'STUDENT' ? { studentCode: 'S001' } : {}),
    })
  }
  await assert.rejects(loginWithApi(users[0].username, 'wrong-demo-password'),
    { status: 401, code: 'INVALID_CREDENTIALS' })
})

test('Lecturer-only Viva prompts and expected answers stay out of student assignment details', async t => {
  const load = await loadWeb(t, '/')
  const { MemoryRouter, Route, Routes } = await load('@react-router')
  const { VivaQuestions } = await load('features/lecturer/submissions/components/VivaQuestions.tsx')
  const { AssignmentDetailPage, AssignmentDetailContent } = await load('features/student/assignments/AssignmentDetailPage.tsx')
  const { AuthContext } = await load('features/auth/AuthProvider.tsx')
  const { getMockVivaQuestions } = await load('features/lecturer/submissions/submissionReview.mock.api.ts')
  const vivaQuestions = await getMockVivaQuestions('submission-synthetic-02', { delayMs: 0 })
  function render(component, path, url, authValue = null) {
    const route = createElement(Routes, null, createElement(Route, { path, element: createElement(component) }))
    return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] },
      authValue ? createElement(AuthContext.Provider, { value: authValue }, route) : route))
  }
  const authValue = {
    mode: 'api', user: { id: 'synthetic-student', username: 'student.demo', displayName: 'Synthetic Student', role: 'student' },
    accessToken: 'synthetic-token', loading: false, error: null, statusMessage: null,
    signIn: async () => {}, registerDemo: async () => {}, signOut: async () => {}, clearError: () => {}, clearStatus: () => {},
  }
  const review = renderToStaticMarkup(createElement(VivaQuestions, { questions: vivaQuestions }))
  const loading = render(AssignmentDetailPage, '/student/assignments/:assignmentId', '/student/assignments/assignment-01', authValue)
  const detail = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/student/assignments/synthetic-assignment'] },
    createElement(AssignmentDetailContent, { detail: {
    assignment: { id: 'synthetic-assignment', title: 'Synthetic assignment', language: 'cpp', status: 'OPEN', deadline_at: null },
    statement: 'Solve the synthetic sample problem.', template_code: '',
    test_cases: [
      { input_text: 'public input', expected_output: 'public output', is_public: true },
      { input_text: 'hidden input', expected_output: 'hidden output', is_public: false },
    ], rubric: [],
  } })))
  assert.match(loading, /Loading assignment/)
  assert.match(detail, /Solve the synthetic sample problem/)
  assert.match(detail, /public input/)
  assert.doesNotMatch(detail, /hidden input|hidden output/)
  assert.match(review, /Viva questions/)
  assert.ok(vivaQuestions.length >= 2 && vivaQuestions.length <= 3)
  assert.equal(new Set(vivaQuestions).size, vivaQuestions.length)
  for (const question of vivaQuestions) {
    assert.ok(question.question.trim() && review.includes(question.question))
    assert.ok(question.expected_answer.trim() && review.includes(question.expected_answer))
    assert.ok(!detail.includes(question.question) && !detail.includes(question.expected_answer))
  }
})

test('assignment wizard invalidates progress from the first affected step', async t => {
  const load = await loadWeb(t, '/')
  const { invalidateWizardProgress, assignmentDraftResumeStep } = await load('features/lecturer/assignments/assignmentWizardProgress.ts')
  assert.equal(invalidateWizardProgress(3, 0), 0, 'changing basic info returns the wizard to step 1')
  assert.equal(invalidateWizardProgress(3, 1), 1, 'changing test cases returns the wizard to step 2')
  assert.equal(invalidateWizardProgress(2, 2), 2, 'changing rubric preserves access through the rubric step')
  assert.equal(invalidateWizardProgress(0, 1), 0, 'progress never advances when invalidated')
  assert.equal(assignmentDraftResumeStep(0, 2), 1, 'missing test cases must be completed before a saved rubric')
  assert.equal(assignmentDraftResumeStep(2, 0), 2, 'configured test cases resume at rubric')
  assert.equal(assignmentDraftResumeStep(2, 2), 3, 'a fully configured draft resumes at review')
})
