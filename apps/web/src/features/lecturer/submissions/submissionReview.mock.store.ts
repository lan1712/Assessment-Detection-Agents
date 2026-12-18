import { gradebookRows } from '../../../mocks/fixtures/assessments.ts'
import type { GradebookRow } from '../lecturer.types.ts'
import type { MockReviewInput, MockReviewState } from './submissionReview.types.ts'

const reviews = new Map<string, MockReviewState>()

function rowFor(submissionId: string): GradebookRow | undefined {
  return gradebookRows.find(row => row.id === submissionId)
}

function initialReview(row: GradebookRow): MockReviewState {
  const published = row.publication === 'Published'
  return {
    final_score: row.finalScore,
    note: '',
    reviewed: published,
    similarity_reviewed: published,
    published,
    published_at: published ? '2026-12-10T07:15:00.000Z' : null,
  }
}

function reviewFor(row: GradebookRow): MockReviewState {
  const existing = reviews.get(row.id)
  return existing ? { ...existing } : initialReview(row)
}

export function readMockGradebook(): GradebookRow[] {
  return gradebookRows.map(row => {
    const review = reviewFor(row)
    return {
      ...row,
      finalScore: review.final_score,
      publication: review.published ? 'Published' : row.publication,
    }
  })
}

export function readMockReview(submissionId: string): MockReviewState | null {
  const row = rowFor(submissionId)
  return row ? reviewFor(row) : null
}

export function writeMockReview(submissionId: string, input: MockReviewInput): MockReviewState {
  const row = rowFor(submissionId)
  if (!row) throw new Error('Synthetic submission was not found.')
  if (!/^(?:0(?:\.\d{1,2})?|[1-9](?:\.\d{1,2})?|10(?:\.0{1,2})?)$/.test(input.final_score)) throw new Error('Final score must be from 0 to 10 with up to two decimals.')
  if (row.risk === 'High' && !input.similarity_reviewed) throw new Error('Review similarity evidence before saving this high-risk item.')
  const current = reviewFor(row)
  if (current.published) throw new Error('This synthetic result is already published and cannot be changed in the preview.')
  const saved: MockReviewState = {
    ...current,
    final_score: Number(input.final_score).toFixed(2),
    note: input.note.trim(),
    reviewed: true,
    similarity_reviewed: input.similarity_reviewed,
  }
  reviews.set(submissionId, saved)
  return { ...saved }
}

export function publishMockReview(submissionId: string): MockReviewState {
  const row = rowFor(submissionId)
  if (!row) throw new Error('Synthetic submission was not found.')
  const current = reviewFor(row)
  if (!current.reviewed || !current.final_score) throw new Error('Save a reviewed final score before publishing.')
  if (row.risk === 'High' && !current.similarity_reviewed) throw new Error('Review similarity evidence before publishing this high-risk item.')
  const published = { ...current, published: true, published_at: new Date().toISOString() }
  reviews.set(submissionId, published)
  return { ...published }
}
