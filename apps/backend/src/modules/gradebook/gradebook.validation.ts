import type { RequestHandler } from 'express';
import { fail } from '../../middleware/http.js';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const resultIds: RequestHandler = (req, res, next) => {
  for (const key of ['assignment_id', 'submission_id']) {
    const value = req.params[key];
    if ((key === 'assignment_id' || value !== undefined) && (typeof value !== 'string' || !uuid.test(value))) { fail(res, 400, 'INVALID_REQUEST', 'ID không hợp lệ.'); return; }
  }
  next();
};
export function pagination(query: Record<string, unknown>): { page: number; limit: number } | null {
  if (Object.keys(query).some(k => !['page', 'limit'].includes(k))) return null;
  const p = query.page ?? '1', l = query.limit ?? '20';
  if (typeof p !== 'string' || typeof l !== 'string' || !/^[1-9]\d*$/.test(p) || !/^[1-9]\d*$/.test(l)) return null;
  const page = Number(p), limit = Number(l), offset = (page - 1) * limit;
  return Number.isSafeInteger(page) && Number.isSafeInteger(limit) && limit <= 100 && Number.isSafeInteger(offset) && offset <= 2147483647 ? { page, limit } : null;
}
