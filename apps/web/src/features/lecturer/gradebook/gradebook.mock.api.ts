import { resolveMock } from '../mockAssessmentAdapter.ts'
import { readMockGradebook } from '../submissions/submissionReview.mock.store.ts'
import type { GradebookRow } from '../lecturer.types.ts'
import type { MockLoadOptions } from '../submissions/submissionReview.types.ts'

export async function getMockGradebook(options: MockLoadOptions = {}): Promise<GradebookRow[]> {
  return resolveMock('gradebook', options, readMockGradebook(), [])
}
