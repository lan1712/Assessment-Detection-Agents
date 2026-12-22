import type { GradebookRepository, ResultActor } from './gradebook.types.js';
export function createGradebookService(repository: GradebookRepository) {
  return {
    async list(id: string, actor: ResultActor, page: number, limit: number) {
      try { const result = await repository.list(id, actor, page, limit); return result ? { ok: true as const, data: result.rows, pagination: { page, limit, total: result.total, total_pages: Math.ceil(result.total / limit) } } : { ok: false as const, code: 'ASSIGNMENT_NOT_FOUND' as const }; }
      catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async detail(aid: string, sid: string, actor: ResultActor) {
      try { const data = await repository.detail(aid, sid, actor); return data ? { ok: true as const, data } : { ok: false as const, code: 'SUBMISSION_NOT_FOUND' as const }; }
      catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    },
    async source(aid: string, sid: string, actor: ResultActor) {
      try { const data = await repository.source(aid, sid, actor); return data ? { ok: true as const, data } : { ok: false as const, code: 'SUBMISSION_NOT_FOUND' as const }; }
      catch { return { ok: false as const, code: 'SERVICE_UNAVAILABLE' as const }; }
    }
  };
}
