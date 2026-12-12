import { createHash, randomUUID } from 'node:crypto';
import type { AssignmentActor, AssignmentInput, AssignmentRepository, AssignmentSummary } from './assignment.types.js';

function summary(row: AssignmentSummary) {
  return { id: row.id, title: row.title, language: row.language, status: row.status, deadline_at: row.deadline_at?.toISOString() ?? null };
}

export function createAssignmentService(repository: AssignmentRepository) {
  return {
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
