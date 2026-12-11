import assert from 'node:assert/strict'
import test from 'node:test'
import { mockLogin, previewRole } from '../../src/features/auth/mockLogin.ts'
import { questionsFor } from '../../src/features/lecturer/vivaFixture.ts'

test('login accepts both synthetic roles and rejects a refused or malformed reply', async () => {
  for (const role of ['STUDENT', 'LECTURER'] as const) {
    assert.equal(await previewRole(await mockLogin(role)), role)
  }
  for (const response of [await mockLogin('refused'), new Response('{}'),
                           Response.json({ success: true, data: { user: { role: 'ADMIN' } } })]) {
    await assert.rejects(previewRole(response))
  }
})

test('only the high-risk sample has grounded lecturer questions', () => {
  const questions = questionsFor('learner-02')
  assert.equal(questions.length, 2)
  assert.deepEqual(questions.map(q => q.line), [3, 4])
  for (const id of ['learner-01', 'learner-03', 'learner-04', 'unknown']) {
    assert.deepEqual(questionsFor(id), [])
  }
})
