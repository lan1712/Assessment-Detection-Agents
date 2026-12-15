import type { ResultActor } from '../gradebook/gradebook.types.js';
import type { ReviewInput, ReviewOutcome, ReviewRepository } from './review.types.js';
export function createReviewService(repository: ReviewRepository) {
  return { async publish(aid: string, sid: string, actor: ResultActor, input: ReviewInput): Promise<ReviewOutcome> {
    try { return await repository.publish(aid, sid, actor, input); }
    catch { return { ok: false, code: 'SERVICE_UNAVAILABLE' }; }
  } };
}
