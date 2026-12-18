import type { LineRange } from './review.api.ts'
import type { GradebookRow } from '../lecturer.types.ts'

export type MockScenario = 'success' | 'error' | 'empty'
export type MockLoadOptions = { scenario?: MockScenario; delayMs?: number }

export type ReviewTestCase = {
  name: string
  verdict: 'PASSED' | 'FAILED' | 'NOT_RUN'
  expected_output: string
  actual_output: string | null
}

export type LecturerSubmissionDetail = {
  submission_id: string
  assignment_title: string
  learner_label: string
  filename: string
  language: 'cpp' | 'python'
  source: string
  verdict: 'ACCEPTED' | 'WRONG_ANSWER' | 'PENDING'
  test_cases: ReviewTestCase[]
  ai_score: string | null
  criterion_scores: { criterion_key: string; label: string; score: string; max_score: string }[]
  feedback: string
}

export type SimilarityRange = { start_line: number; end_line: number; reason: string }

export type MockSimilarityReport = {
  submission_id: string
  report_reference: string
  risk: GradebookRow['risk']
  similarity_percent: number | null
  compared_with: string | null
  explanation: string
  matched_ranges: SimilarityRange[]
}

export type MockVivaQuestion = { id: string; evidence_lines?: LineRange[]; question: string; expected_answer: string }

export type MockReviewState = {
  final_score: string | null
  note: string
  reviewed: boolean
  similarity_reviewed: boolean
  published: boolean
  published_at: string | null
}

export type MockReviewInput = { final_score: string; note: string; similarity_reviewed: boolean }
