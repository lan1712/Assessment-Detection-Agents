import { submissionReviewFixtures, similarityFixtures, vivaFixtures } from '../../../mocks/fixtures/submissionReviews.ts'
import { resolveMock } from '../mockAssessmentAdapter.ts'
import { publishMockReview as publishState, readMockReview, writeMockReview } from './submissionReview.mock.store.ts'
import type { LecturerSubmissionDetail, MockLoadOptions, MockReviewInput, MockReviewState, MockSimilarityReport, MockVivaQuestion } from './submissionReview.types.ts'

export function getMockSubmissionDetail(submissionId: string, options: MockLoadOptions = {}): Promise<LecturerSubmissionDetail | null> {
  return resolveMock('submission details', options, submissionReviewFixtures[submissionId] ?? null, null)
}

export function getMockSimilarityReport(submissionId: string, options: MockLoadOptions = {}): Promise<MockSimilarityReport | null> {
  return resolveMock('similarity report', options, similarityFixtures[submissionId] ?? null, null)
}

export function getMockVivaQuestions(submissionId: string, options: MockLoadOptions = {}): Promise<MockVivaQuestion[]> {
  return resolveMock('Viva questions', options, vivaFixtures[submissionId] ?? [], [])
}

export function getMockReviewState(submissionId: string, options: MockLoadOptions = {}): Promise<MockReviewState | null> {
  return resolveMock('review state', options, readMockReview(submissionId), null)
}

export async function saveMockReview(submissionId: string, input: MockReviewInput, options: MockLoadOptions = {}): Promise<MockReviewState> {
  const response = await resolveMock('review save', options, true, false)
  if (!response) throw new Error('Synthetic mock review save returned an empty response.')
  return writeMockReview(submissionId, input)
}

export async function publishMockReview(submissionId: string, options: MockLoadOptions = {}): Promise<MockReviewState> {
  const response = await resolveMock('mock publish', options, true, false)
  if (!response) throw new Error('Synthetic mock publish returned an empty response.')
  return publishState(submissionId)
}
