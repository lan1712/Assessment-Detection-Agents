import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('lecturer mock adapters return synthetic review data with loading, error, and empty scenarios', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const gradebook = await vite.ssrLoadModule('/src/features/lecturer/gradebook/gradebook.mock.api.ts')
  const reviews = await vite.ssrLoadModule('/src/features/lecturer/submissions/submissionReview.mock.api.ts')
  const submissions = await gradebook.getMockGradebook({ delayMs: 1 })

  assert.ok(submissions.length > 0)
  assert.equal(new Set(submissions.map(item => item.id)).size, submissions.length)
  assert.ok(submissions.every(item => item.id.startsWith('submission-synthetic-')))
  await assert.rejects(gradebook.getMockGradebook({ scenario: 'error', delayMs: 0 }), /synthetic mock error/i)
  assert.deepEqual(await gradebook.getMockGradebook({ scenario: 'empty', delayMs: 0 }), [])

  const highRisk = submissions.find(item => item.risk === 'High')
  assert.ok(highRisk)
  const detail = await reviews.getMockSubmissionDetail(highRisk.id, { delayMs: 0 })
  const similarity = await reviews.getMockSimilarityReport(highRisk.id, { delayMs: 0 })
  const viva = await reviews.getMockVivaQuestions(highRisk.id, { delayMs: 0 })
  assert.ok(detail?.test_cases.length)
  assert.ok(similarity?.matched_ranges.length)
  assert.ok(viva.length >= 2 && viva.every(item => item.expected_answer.trim()))
  assert.equal(await reviews.getMockSubmissionDetail('unknown-submission', { delayMs: 0 }), null)
  assert.deepEqual(await reviews.getMockVivaQuestions(highRisk.id, { scenario: 'empty', delayMs: 0 }), [])

  const invalid = { final_score: '8.75', note: 'Reviewed synthetic evidence.', similarity_reviewed: false }
  await assert.rejects(reviews.saveMockReview(highRisk.id, invalid), /review similarity/i)
  const saved = await reviews.saveMockReview(highRisk.id, { ...invalid, similarity_reviewed: true })
  assert.equal(saved.reviewed, true)
  assert.equal(saved.published, false)
  const published = await reviews.publishMockReview(highRisk.id)
  assert.equal(published.published, true)
  const refreshed = await gradebook.getMockGradebook({ delayMs: 0 })
  assert.equal(refreshed.find(item => item.id === highRisk.id)?.finalScore, '8.75')
  assert.equal(refreshed.find(item => item.id === highRisk.id)?.publication, 'Published')
  const zeroScoreReview = await reviews.saveMockReview('submission-synthetic-04', { final_score: '0.00', note: '', similarity_reviewed: false })
  assert.equal(zeroScoreReview.final_score, '0.00')
  await assert.rejects(reviews.publishMockReview('submission-synthetic-04', { delayMs: 0 }), /similarity result/i)
  await assert.rejects(reviews.saveMockReview('submission-synthetic-04', { final_score: '10.01', note: '', similarity_reviewed: false }), /0 to 10/i)
})
