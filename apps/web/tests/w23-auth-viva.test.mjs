import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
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
  return path => vite.ssrLoadModule('/src/' + path)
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
    })
  }
  await assert.rejects(loginWithApi(users[0].username, 'wrong-demo-password'),
    { status: 401, code: 'INVALID_CREDENTIALS' })
})

test('Viva fixture appears in lecturer review and stays out of student assignment details', async t => {
  const load = await loadWeb(t, '/')
  const { SubmissionReviewPage } = await load('features/lecturer/submissions/SubmissionReviewPage.tsx')
  const { AssignmentDetailPage } = await load('features/student/assignments/AssignmentDetailPage.tsx')
  const { vivaQuestions } = await load('mocks/fixtures/viva.ts')
  function render(component, path, url) {
    return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] },
      createElement(Routes, null, createElement(Route, { path, element: createElement(component) }))))
  }
  const review = render(SubmissionReviewPage, '/lecturer/submissions/:submissionId', '/lecturer/submissions/demo-01')
  const detail = render(AssignmentDetailPage, '/student/assignments/:assignmentId', '/student/assignments/assignment-01')
  assert.match(detail, /Problem statement/)
  assert.match(review, /Viva prompts/)
  assert.ok(vivaQuestions.length >= 2 && vivaQuestions.length <= 3)
  assert.equal(new Set(vivaQuestions).size, vivaQuestions.length)
  for (const question of vivaQuestions) {
    const item = renderToStaticMarkup(question)
    assert.ok(question.trim() && review.includes(item))
    assert.ok(!detail.includes(item))
  }
})
