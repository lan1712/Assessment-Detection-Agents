import { createHash, createHmac, randomInt, randomUUID } from 'node:crypto';
import { AssignmentError, type AssignmentActor, type AssignmentInput, type AssignmentRepository, type AssignmentSummary, type AssignmentTestCase, type RubricCriterion } from './assignment.types.js';

function summary(row: AssignmentSummary) {
  return { id: row.id, title: row.title, language: row.language, status: row.status, deadline_at: row.deadline_at?.toISOString() ?? null };
}

export function createAssignmentService(repository: AssignmentRepository, joinSecret?: string) {
  const hashCode = (code: string) => {
    if (!joinSecret || Buffer.byteLength(joinSecret) < 32) throw new Error('Join secret unavailable');
    return createHmac('sha256', joinSecret).update('assignment-join:v1:' + code).digest('hex');
  };
  async function mutate<T>(operation: () => Promise<T>) {
    try { return { ok: true as const, data: await operation() }; }
    catch (error) { return { ok: false as const, code: error instanceof AssignmentError ? error.code : 'SERVICE_UNAVAILABLE' as const }; }
  }
  return {
    update(id: string, actor: AssignmentActor, input: Partial<AssignmentInput>) {
      return mutate(async () => summary(await repository.updateDraft(id, actor, input)));
    },
    replaceTests(id: string, actor: AssignmentActor, input: AssignmentTestCase[]) {
      return mutate(async () => ({ test_cases: await repository.replaceTests(id, actor, input) }));
    },
    replaceRubric(id: string, actor: AssignmentActor, input: RubricCriterion[]) {
      const normalized = input.map(c => ({ ...c, max_score: Number(c.max_score).toFixed(2) }));
      return mutate(async () => ({ criteria: await repository.replaceRubric(id, actor, normalized) }));
    },
    open(id: string, actor: AssignmentActor) {
      return mutate(async () => {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
        const assignment = await repository.open(id, actor, hashCode(code));
        return { assignment: summary(assignment), join_code: code };
      });
    },
    async join(code: string, actor: AssignmentActor) {
      try {
        const result = await repository.join(hashCode(code), actor);
        if (!result) return { ok: false as const, code: 'INVALID_JOIN_CODE' as const };
        return { ok: true as const, data: { assignment: summary(result.assignment), membership_created: result.membership_created } };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async create(actor: AssignmentActor, key: string, input: AssignmentInput) {
      const canonical = JSON.stringify({ title: input.title, statement: input.statement, language: input.language, template_code: input.template_code, deadline_at: input.deadline_at?.toISOString() ?? null });
      const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
      try {
        const result = await repository.createDraft({ ...input, id: randomUUID(), lecturer_id: actor.id, creation_key: key, creation_payload_sha256: hash });
        if (result.assignment.creation_payload_sha256 !== hash) return { ok: false as const, code: 'IDEMPOTENCY_CONFLICT' as const };
        return { ok: true as const, created: result.created, data: summary(result.assignment) };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async list(actor: AssignmentActor, page: number, limit: number) {
      try {
        const result = await repository.listVisible(actor, page, limit);
        return { ok: true as const, data: result.rows.map(summary), pagination: { page, limit, total: result.total, total_pages: Math.ceil(result.total / limit) } };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async get(id: string, actor: AssignmentActor) {
      try {
        const result = await repository.findVisibleById(id, actor);
        if (!result) return { ok: false as const, code: 'ASSIGNMENT_NOT_FOUND' as const };
        return { ok: true as const, data: { assignment: summary(result.assignment), statement: result.statement, template_code: result.template_code, test_cases: result.test_cases, rubric: result.rubric } };
      } catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    }
  };
}

export type AssignmentService = ReturnType<typeof createAssignmentService>;
