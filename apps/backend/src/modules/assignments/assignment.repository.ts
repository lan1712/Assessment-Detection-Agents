import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AssignmentError, type AssignmentActor, type AssignmentRepository } from './assignment.types.js';
import { validRubric } from './assignment.validation.js';

const summarySelect = { id: true, title: true, language: true, status: true, deadline_at: true } as const;

function visibleWhere(actor: AssignmentActor): Prisma.AssignmentsWhereInput {
  if (actor.role === 'LECTURER') return { lecturer_id: actor.id };
  return { status: { not: 'DRAFT' }, back_assignment_members_assignment_id: { some: { student_id: actor.id } } };
}

export function assignmentRepository(db: PrismaClient): AssignmentRepository {
  // Cùng assignment row lock cho mọi writer; không giữ transaction qua HTTP.
  async function lockDraft(tx: Prisma.TransactionClient, id: string, actor: AssignmentActor) {
    const rows = await tx.$queryRaw<{ id: string; lecturer_id: string; status: string }[]>`SELECT id, lecturer_id, status FROM assignments WHERE id = ${id} FOR UPDATE`;
    const row = rows[0];
    if (!row || row.lecturer_id !== actor.id || actor.role !== 'LECTURER') throw new AssignmentError('ASSIGNMENT_NOT_FOUND');
    if (row.status !== 'DRAFT') throw new AssignmentError('ASSIGNMENT_IMMUTABLE');
  }
  return {
    async updateDraft(id, actor, input) {
      return db.$transaction(async tx => {
        await lockDraft(tx, id, actor);
        return tx.assignments.update({ where: { id }, data: { ...input, updated_at: new Date() }, select: summarySelect });
      });
    },
    async replaceTests(id, actor, input) {
      return db.$transaction(async tx => {
        await lockDraft(tx, id, actor);
        await tx.testCases.deleteMany({ where: { assignment_id: id } });
        if (input.length) await tx.testCases.createMany({ data: input.map((item, index) => ({ ...item, id: randomUUID(), assignment_id: id, ordinal: index + 1, created_at: new Date() })) });
        return input;
      });
    },
    async replaceRubric(id, actor, input) {
      return db.$transaction(async tx => {
        await lockDraft(tx, id, actor);
        const rubric = await tx.rubrics.upsert({ where: { assignment_id: id }, create: { id: randomUUID(), assignment_id: id, version: 1, total_max: '10.00', created_at: new Date() }, update: { total_max: '10.00' } });
        await tx.rubricCriteria.deleteMany({ where: { rubric_id: rubric.id } });
        await tx.rubricCriteria.createMany({ data: input.map((item, index) => ({ ...item, id: randomUUID(), rubric_id: rubric.id, ordinal: index + 1 })) });
        return input;
      });
    },
    async open(id, actor, joinCodeHash) {
      return db.$transaction(async tx => {
        await lockDraft(tx, id, actor);
        // Dùng DB clock; không phụ thuộc giờ máy chạy Node.
        const deadlines = await tx.$queryRaw<{ valid: bigint | number | null }[]>`SELECT deadline_at > UTC_TIMESTAMP(3) AS valid FROM assignments WHERE id = ${id}`;
        if (!deadlines[0]?.valid) throw new AssignmentError('INVALID_DEADLINE');
        if (await tx.testCases.count({ where: { assignment_id: id } }) < 1) throw new AssignmentError('INVALID_TEST_CASES');
        const rubric = await tx.rubrics.findUnique({ where: { assignment_id: id }, include: { back_rubric_criteria_rubric_id: true } });
        if (!rubric || !rubric.total_max.equals(10) || !validRubric(rubric.back_rubric_criteria_rubric_id.map(c => ({ criterion_key: c.criterion_key, label: c.label, description: c.description, max_score: c.max_score.toFixed(2) })))) throw new AssignmentError('INVALID_RUBRIC');
        // Kiểm tra clock lần cuối ngay tại UPDATE, tránh vượt deadline trong lúc validate.
        const changed = await tx.$executeRaw`UPDATE assignments SET status = 'OPEN', join_code_hash = ${joinCodeHash}, opened_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ${id} AND deadline_at > UTC_TIMESTAMP(3)`;
        if (changed !== 1) throw new AssignmentError('INVALID_DEADLINE');
        return tx.assignments.findUniqueOrThrow({ where: { id }, select: summarySelect });
      });
    },
    async join(joinCodeHash, actor) {
      return db.$transaction(async tx => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM assignments WHERE join_code_hash = ${joinCodeHash} FOR UPDATE`;
        const id = locked[0]?.id;
        if (!id || actor.role !== 'STUDENT') return null;
        const eligible = await tx.$queryRaw<{ valid: bigint | number | null }[]>`SELECT status = 'OPEN' AND deadline_at > UTC_TIMESTAMP(3) AND join_code_hash = ${joinCodeHash} AS valid FROM assignments WHERE id = ${id}`;
        if (!eligible[0]?.valid) return null;
        const existing = await tx.assignmentMembers.findUnique({ where: { assignment_id_student_id: { assignment_id: id, student_id: actor.id } } });
        if (!existing) {
          // Deadline được kiểm tra ngay tại INSERT; membership + clock cùng transaction.
          const inserted = await tx.$executeRaw`INSERT INTO assignment_members (id, assignment_id, student_id, joined_at, added_by, join_method) SELECT ${randomUUID()}, id, ${actor.id}, UTC_TIMESTAMP(3), ${actor.id}, 'JOIN_CODE' FROM assignments WHERE id = ${id} AND status = 'OPEN' AND deadline_at > UTC_TIMESTAMP(3) AND join_code_hash = ${joinCodeHash}`;
          if (inserted !== 1) return null;
        }
        const assignment = await tx.assignments.findUniqueOrThrow({ where: { id }, select: summarySelect });
        return { assignment, membership_created: !existing };
      });
    },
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
