import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('similarity report links to highlighted lines and source renders matching ranges', async t => {
  const vite = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false, server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => vite.close())
  const { SimilarityReport } = await vite.ssrLoadModule('/src/features/lecturer/submissions/components/SimilarityReport.tsx')
  const { MatchedCodeViewer } = await vite.ssrLoadModule('/src/features/lecturer/submissions/components/MatchedCodeViewer.tsx')
  const report = { submission_id: 'submission-synthetic-test', report_reference: 'MOCK-SIM-TEST', risk: 'High', similarity_percent: 90, compared_with: 'Synthetic reference', explanation: 'Synthetic overlap for UI test.', matched_ranges: [{ start_line: 2, end_line: 2, reason: 'Matching line' }] }
  const summary = renderToStaticMarkup(createElement(SimilarityReport, { report }))
  const source = renderToStaticMarkup(createElement(MatchedCodeViewer, { detail: { submission_id: report.submission_id, assignment_title: 'Synthetic', learner_label: 'Synthetic Student', filename: 'answer.cpp', language: 'cpp', source: 'line one\nmatching line\nline three', verdict: 'ACCEPTED', test_cases: [], ai_score: null, criterion_scores: [], feedback: '' }, ranges: report.matched_ranges }))

  assert.match(summary, /href="#matched-code"/)
  assert.match(summary, /90% synthetic overlap/)
  assert.match(source, /class="source-line is-matched"/)
  assert.match(source, /Lines 2–2: Matching line/)
})

test('Viva expected answers are rendered only by the Lecturer review component', async t => {
  const vite = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false, server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => vite.close())
  const { VivaQuestions } = await vite.ssrLoadModule('/src/features/lecturer/submissions/components/VivaQuestions.tsx')
  const html = renderToStaticMarkup(createElement(VivaQuestions, { questions: [{ id: 'viva-test', question: 'Synthetic question?', expected_answer: 'Synthetic expected answer.' }] }))

  assert.match(html, /Lecturer only/)
  assert.match(html, /Synthetic question\?/)
  assert.match(html, /Synthetic expected answer\./)
})

test('high-risk mock review requires similarity review and saved review before publishing', async t => {
  const vite = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false, server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => vite.close())
  const { ReviewForm } = await vite.ssrLoadModule('/src/features/lecturer/submissions/components/ReviewForm.tsx')
  const html = renderToStaticMarkup(createElement(ReviewForm, { submissionId: 'submission-synthetic-02', aiScore: '9.50', highRisk: true, initialReview: { final_score: null, note: '', reviewed: false, similarity_reviewed: false, published: false, published_at: null } }))

  assert.match(html, /I reviewed the highlighted similarity evidence in context/)
  assert.match(html, /Save the review before publication/)
  assert.match(html, /disabled=""[^>]*>Publish mock result/)
  assert.match(html, /changes remain local to this browser session/)
})
