import { Prisma, type PrismaClient } from '@prisma/client';
import type { GradebookRepository, LecturerEvaluation, LecturerSubmissionView } from './gradebook.types.js';
import { resultSelect, recordSummary, officialEvaluation, selectedSimilarity, clip, evidenceRefs, lineRanges, jobSummary } from './gradebook.data.js';

export function gradebookRepository(db: PrismaClient): GradebookRepository {
  return {
    async list(assignmentId, actor, page, limit) {
      return db.$transaction(async tx => {
        if (actor.role !== 'LECTURER' || !await tx.assignments.findFirst({ where: { id: assignmentId, lecturer_id: actor.id }, select: { id: true } })) return null;
        const where = { assignment_id: assignmentId };
        const rows = await tx.submissions.findMany({ where, select: resultSelect, orderBy: [{ accepted_at: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit });
        return { rows: rows.map(recordSummary), total: await tx.submissions.count({ where }) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    },
    async detail(assignmentId, submissionId, actor) {
      return db.$transaction(async tx => {
        if (actor.role !== 'LECTURER') return null;
        const row = await tx.submissions.findFirst({ where: { id: submissionId, assignment_id: assignmentId, rel_assignment_id: { lecturer_id: actor.id } }, select: resultSelect });
        if (!row) return null;
        const base = recordSummary(row), official = officialEvaluation(row), sim = selectedSimilarity(row), metrics = row.back_code_metrics_submission_id;
        let evaluation: LecturerEvaluation | null = null;
        if (official) {
          const e = await tx.evaluations.findUniqueOrThrow({ where: { id: official.id }, select: {
            feedback_for_student: true,
            back_criterion_scores_evaluation_id: { orderBy: { criterion_key: 'asc' }, select: { criterion_key: true, score: true, reasoning: true, scoring_source: true, evidence_refs: true, rel_rubric_criterion_id: { select: { rubric_id: true, max_score: true } } } },
            back_viva_questions_evaluation_id: { orderBy: { ordinal: 'asc' }, select: { question: true, expected_answer: true, evidence_lines: true, question_type: true } },
            back_review_events_evaluation_id: { select: { reviewed_by: true, reviewed_at: true, decision: true, ai_score_at_review: true, final_score: true, reason: true } }
          } });
          if (e.back_viva_questions_evaluation_id.length > 3) throw new Error('Invalid Viva count');
          const review = e.back_review_events_evaluation_id;
          evaluation = {
            evaluation_id: official.id, ai_score: official.ai_score.toFixed(2), final_score: official.final_score?.toFixed(2) ?? null, publication_status: official.publication_status,
            criterion_scores: e.back_criterion_scores_evaluation_id.map(c => {
              if (!c.rel_rubric_criterion_id || c.rel_rubric_criterion_id.rubric_id !== official.rel_rubric_id?.id) throw new Error('Invalid criterion binding');
              return { criterion_key: c.criterion_key, score: c.score.toFixed(2), reasoning: clip(c.reasoning, 1000), max_score: c.rel_rubric_criterion_id.max_score.toFixed(2), scoring_source: c.scoring_source, evidence_refs: evidenceRefs(c.evidence_refs) };
            }),
            feedback_for_student: clip(e.feedback_for_student, 2000),
            viva_questions: e.back_viva_questions_evaluation_id.map(v => ({ question: clip(v.question, 500), expected_answer: clip(v.expected_answer, 1000), evidence_lines: lineRanges(v.evidence_lines), question_type: v.question_type })),
            review_event: review ? { reviewer_id: review.reviewed_by, reviewed_at: review.reviewed_at.toISOString(), decision: review.decision, ai_score: review.ai_score_at_review.toFixed(2), final_score: review.final_score.toFixed(2), reason: review.reason === null ? null : clip(review.reason, 1000) } : null
          };
        }
        const result: LecturerSubmissionView = {
          submission: base.submission, jobs: row.back_jobs_submission_id.map(jobSummary), sandbox: base.sandbox,
          similarity: sim ? { risk_level: sim.risk_level, max_similarity: sim.max_similarity.toFixed(2), report_url: sim.report_url, matched_lines: lineRanges(sim.matched_lines), ai_explanation: sim.ai_explanation === null ? null : clip(sim.ai_explanation, 2000) } : null,
          evaluation, student_code: base.student_code, display_name: base.display_name, provenance: base.provenance, assessment_blocker: base.assessment_blocker,
          code_metrics: metrics ? { parse_status: metrics.parse_status, loc: metrics.loc, function_count: metrics.function_count, max_loop_depth: metrics.max_loop_depth } : null
        };
        return result;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    },
    async source(assignmentId, submissionId, actor) {
      const roleWhere: Prisma.SubmissionsWhereInput = actor.role === 'LECTURER'
        ? { rel_assignment_id: { lecturer_id: actor.id } }
        : { student_id: actor.id, rel_assignment_id: { status: { not: 'DRAFT' }, back_assignment_members_assignment_id: { some: { student_id: actor.id } } } };
      if (!['STUDENT', 'LECTURER'].includes(actor.role)) return null;
      const row = await db.submissions.findFirst({ where: { id: submissionId, assignment_id: assignmentId, ...roleWhere }, select: { id: true, source_code: true, original_filename: true, language: true } });
      return row ? { submission_id: row.id, source_code: row.source_code, original_filename: row.original_filename, language: row.language } : null;
    }
  };
}
