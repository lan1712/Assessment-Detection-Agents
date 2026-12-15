import type { ResultActor } from '../gradebook/gradebook.types.js';
export type ReviewInput = { evaluation_id: string; viva_confirmed: true } & ({ decision: 'KEEP' } | { decision: 'ADJUST'; final_score: string; reason: string });
export interface ReviewReceipt { evaluation_id: string; ai_score: string; final_score: string; publication_status: 'PUBLISHED'; published_at: string }
export type ReviewErrorCode = 'SUBMISSION_NOT_FOUND' | 'REVIEW_CONFLICT' | 'REVIEW_REQUIRED' | 'SERVICE_UNAVAILABLE' | 'COMMIT_UNKNOWN';
export type ReviewOutcome = { ok: true; data: ReviewReceipt } | { ok: false; code: ReviewErrorCode };
export interface ReviewRepository { publish(assignmentId: string, submissionId: string, actor: ResultActor, input: ReviewInput): Promise<ReviewOutcome> }
