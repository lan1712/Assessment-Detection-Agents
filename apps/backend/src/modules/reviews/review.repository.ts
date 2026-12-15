import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { resultSelect, assessmentBound, officialEvaluation } from '../gradebook/gradebook.data.js';
import type { ReviewRepository, ReviewInput, ReviewReceipt, ReviewErrorCode } from './review.types.js';

class ReviewFailure extends Error { constructor(readonly code: ReviewErrorCode) { super(code); } }
export function reviewRepository(db: PrismaClient): ReviewRepository {
  return { async publish(assignmentId, submissionId, actor, input) {
    let readyToCommit = false;
    function receipt(e: { id: string; ai_score: Prisma.Decimal; final_score: Prisma.Decimal | null; published_at: Date | null }): ReviewReceipt {
      if (!e.final_score || !e.published_at) throw new ReviewFailure('REVIEW_CONFLICT');
      return { evaluation_id: e.id, ai_score: e.ai_score.toFixed(2), final_score: e.final_score.toFixed(2), publication_status: 'PUBLISHED', published_at: e.published_at.toISOString() };
    }
    function sameReview(event: { reviewed_by: string; decision: string; final_score: Prisma.Decimal; reason: string | null; ai_score_at_review: Prisma.Decimal }, aiScore: Prisma.Decimal) {
      return event.reviewed_by === actor.id && event.decision === input.decision && event.ai_score_at_review.equals(aiScore)
        && (input.decision === 'KEEP' ? event.final_score.equals(aiScore) && event.reason === null : event.final_score.equals(input.final_score) && event.reason === input.reason);
    }
    try {
      const data = await db.$transaction(async tx => {
        const owners = await tx.$queryRaw<{ lecturer_id: string }[]>`SELECT lecturer_id FROM assignments WHERE id = ${assignmentId} FOR UPDATE`;
        if (actor.role !== 'LECTURER' || owners[0]?.lecturer_id !== actor.id) throw new ReviewFailure('SUBMISSION_NOT_FOUND');
        const users = await tx.$queryRaw<{ role: string; is_active: number | bigint }[]>`SELECT role, is_active FROM users WHERE id = ${actor.id} FOR UPDATE`;
        if (users[0]?.role !== 'LECTURER' || !users[0]?.is_active) throw new ReviewFailure('SUBMISSION_NOT_FOUND');
        const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM submissions WHERE id = ${submissionId} AND assignment_id = ${assignmentId} FOR UPDATE`;
        if (!rows.length) throw new ReviewFailure('SUBMISSION_NOT_FOUND');
        await tx.$queryRaw`SELECT id FROM evaluations WHERE official_submission_id = ${submissionId} FOR UPDATE`;
        const row = await tx.submissions.findFirstOrThrow({ where: { id: submissionId, assignment_id: assignmentId }, select: resultSelect });
        const evaluation = officialEvaluation(row);
        if (!evaluation || evaluation.id !== input.evaluation_id) throw new ReviewFailure('REVIEW_CONFLICT');
        if (!assessmentBound(row)) throw new ReviewFailure('REVIEW_REQUIRED');
        const existing = await tx.reviewEvents.findUnique({ where: { evaluation_id: evaluation.id } });
        if (evaluation.publication_status === 'PUBLISHED') {
          if (!existing || !sameReview(existing, evaluation.ai_score)) throw new ReviewFailure('REVIEW_CONFLICT');
          return receipt(evaluation);
        }
        if (evaluation.publication_status !== 'PENDING_REVIEW' || existing) throw new ReviewFailure('REVIEW_REQUIRED');
        const criteria = await tx.criterionScores.findMany({ where: { evaluation_id: evaluation.id }, include: { rel_rubric_criterion_id: true } });
        const rubricCriteria = await tx.rubricCriteria.findMany({ where: { rubric_id: evaluation.rel_rubric_id!.id } });
        if (!criteria.length || criteria.length !== rubricCriteria.length || !rubricCriteria.some(c => c.criterion_key === 'correctness')) throw new ReviewFailure('REVIEW_REQUIRED');
        let total = new Prisma.Decimal(0);
        for (const c of criteria) {
          const rubric = rubricCriteria.find(r => r.id === c.rubric_criterion_id && r.criterion_key === c.criterion_key);
          if (!rubric || c.score.lessThan(0) || c.score.greaterThan(rubric.max_score)) throw new ReviewFailure('REVIEW_REQUIRED');
          total = total.plus(c.score);
        }
        if (!total.equals(evaluation.ai_score)) throw new ReviewFailure('REVIEW_REQUIRED');
        const [clock] = await tx.$queryRaw<{ now_db: Date }[]>`SELECT UTC_TIMESTAMP(3) AS now_db`;
        const finalScore = input.decision === 'KEEP' ? evaluation.ai_score : new Prisma.Decimal(input.final_score);
        await tx.reviewEvents.create({ data: { id: randomUUID(), evaluation_id: evaluation.id, reviewed_by: actor.id, decision: input.decision, ai_score_at_review: evaluation.ai_score, final_score: finalScore, reason: input.decision === 'KEEP' ? null : input.reason, reviewed_at: clock!.now_db } });
        const updated = await tx.evaluations.update({ where: { id: evaluation.id }, data: { final_score: finalScore, publication_status: 'PUBLISHED', published_at: clock!.now_db }, select: { id: true, ai_score: true, final_score: true, published_at: true } });
        readyToCommit = true;
        return receipt(updated);
      });
      return { ok: true as const, data };
    } catch (error) {
      if (error instanceof ReviewFailure) return { ok: false as const, code: error.code };
      if (!readyToCommit) throw error;
      // Đối soát đúng evaluation/owner/quyết định; không tự replay write sau lỗi COMMIT.
      const saved = await db.evaluations.findFirst({ where: { id: input.evaluation_id, official_submission_id: submissionId, submission_id: submissionId, evaluation_type: 'OFFICIAL', publication_status: 'PUBLISHED', rel_submission_id: { assignment_id: assignmentId, rel_assignment_id: { lecturer_id: actor.id } } }, include: { back_review_events_evaluation_id: true } }).catch(() => null);
      if (saved?.back_review_events_evaluation_id && sameReview(saved.back_review_events_evaluation_id, saved.ai_score)) return { ok: true as const, data: receipt(saved) };
      return { ok: false as const, code: 'COMMIT_UNKNOWN' as const };
    }
  } };
}
