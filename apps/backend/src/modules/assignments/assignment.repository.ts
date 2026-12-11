import { Prisma, type PrismaClient } from '@prisma/client';
import type { AssignmentActor, AssignmentRepository } from './assignment.types.js';

const summarySelect = { id: true, title: true, language: true, status: true, deadline_at: true } as const;

function visibleWhere(actor: AssignmentActor): Prisma.AssignmentsWhereInput {
  if (actor.role === 'LECTURER') return { lecturer_id: actor.id };
  return { status: { not: 'DRAFT' }, back_assignment_members_assignment_id: { some: { student_id: actor.id } } };
}

export function assignmentRepository(db: PrismaClient): AssignmentRepository {
  return {
    async createDraft(data) {
      const now = new Date();
      try {
        const assignment = await db.assignments.create({ data: { ...data, status: 'DRAFT', created_at: now, updated_at: now } });
        return { assignment, created: true };
      } catch (error) {
        // Một INSERT là atomic; unique owner/key quyết định winner khi request đồng thời.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
        const assignment = await db.assignments.findUnique({ where: { lecturer_id_creation_key: { lecturer_id: data.lecturer_id, creation_key: data.creation_key } } });
        if (!assignment) throw error;
        return { assignment, created: false };
      }
    },
    async listVisible(actor, page, limit) {
      const where = visibleWhere(actor);
      const [rows, total] = await db.$transaction([
        db.assignments.findMany({ where, select: summarySelect, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit }),
        db.assignments.count({ where })
      ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return { rows, total };
    },
    async findVisibleById(id, actor) {
      return db.$transaction(async tx => {
        const row = await tx.assignments.findFirst({
          where: { id, ...visibleWhere(actor) },
          select: {
            ...summarySelect, statement: true, template_code: true,
            back_test_cases_assignment_id: {
              where: actor.role === 'STUDENT' ? { is_public: true } : {},
              orderBy: { ordinal: 'asc' }, select: { input_text: true, expected_output: true, is_public: true }
            },
            back_rubrics_assignment_id: { select: {
              back_rubric_criteria_rubric_id: { orderBy: { ordinal: 'asc' }, select: { criterion_key: true, label: true, description: true, max_score: true } }
            } }
          }
        });
        if (!row) return null;
        return {
          assignment: { id: row.id, title: row.title, language: row.language, status: row.status, deadline_at: row.deadline_at },
          statement: row.statement, template_code: row.template_code,
          test_cases: row.back_test_cases_assignment_id,
          rubric: (row.back_rubrics_assignment_id?.back_rubric_criteria_rubric_id ?? []).map(criterion => ({ ...criterion, max_score: criterion.max_score.toFixed(2) }))
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    }
  };
}
