import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

async function loadResults(t) {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  return vite.ssrLoadModule('/src/features/student/results/studentResultsPresentation.ts')
}

test('student published score breakdown uses rubric labels and hides raw keys', async t => {
  const { buildCriterionBreakdown } = await loadResults(t)
  const breakdown = buildCriterionBreakdown([
    { criterion_key: 'hidden_internal_key', score: '4.00' },
  ], [{ criterion_key: 'hidden_internal_key', label: 'Correctness', max_score: '5.00', description: '' }])

  assert.deepEqual(breakdown, [{ label: 'Correctness', score: '4.00', maxScore: '5.00' }])
  assert.doesNotMatch(JSON.stringify(breakdown), /hidden_internal_key/)
})

test('adjusted score with null criterion scores does not fabricate a breakdown', async t => {
  const { buildCriterionBreakdown } = await loadResults(t)
  assert.equal(buildCriterionBreakdown(null, []), null)
})

test('a submission status failure is isolated to its assignment row', async t => {
  const { loadStudentResultRows } = await loadResults(t)
  const assignments = [{ id: 'a1', title: 'First' }, { id: 'a2', title: 'Second' }]
  const rows = await loadStudentResultRows(assignments, async assignment => {
    if (assignment.id === 'a1') throw new Error('Synthetic status failure')
    return null
  }, async () => { throw new Error('Must not load rubric without a published result') })

  assert.equal(rows[0].submission, null)
  assert.equal(rows[0].submissionError, 'Synthetic status failure')
  assert.equal(rows[1].submission, null)
  assert.equal(rows[1].submissionError, null)
})
