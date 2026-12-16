import type { RequestHandler, Response } from 'express';
import { fail } from '../../middleware/http.js';
import { pagination } from './gradebook.validation.js';
import type { createGradebookService } from './gradebook.service.js';
function error(res: Response, code: 'ASSIGNMENT_NOT_FOUND' | 'SUBMISSION_NOT_FOUND' | 'SERVICE_UNAVAILABLE') { fail(res, code === 'SERVICE_UNAVAILABLE' ? 503 : 404, code, code === 'SERVICE_UNAVAILABLE' ? 'Dịch vụ tạm thời không sẵn sàng.' : 'Không tìm thấy tài nguyên.'); }
export function createGradebookController(service: ReturnType<typeof createGradebookService>) {
  const list: RequestHandler = async (req, res) => {
    const pages = pagination(req.query); if (!pages) { fail(res, 400, 'INVALID_REQUEST', 'Tham số phân trang không hợp lệ.'); return; }
    const result = await service.list(String(req.params.assignment_id).toLowerCase(), res.locals.user, pages.page, pages.limit);
    if (!result.ok) { error(res, result.code); return; } res.json({ success: true, data: result.data, pagination: result.pagination });
  };
  const detail: RequestHandler = async (req, res) => {
    if (Object.keys(req.query).length) { fail(res, 400, 'INVALID_REQUEST', 'Không hỗ trợ query này.'); return; }
    const result = await service.detail(String(req.params.assignment_id).toLowerCase(), String(req.params.submission_id).toLowerCase(), res.locals.user);
    if (!result.ok) { error(res, result.code); return; } res.json({ success: true, data: result.data });
  };
  const source: RequestHandler = async (req, res) => {
    if (Object.keys(req.query).length) { fail(res, 400, 'INVALID_REQUEST', 'Không hỗ trợ query này.'); return; }
    const result = await service.source(String(req.params.assignment_id).toLowerCase(), String(req.params.submission_id).toLowerCase(), res.locals.user);
    if (!result.ok) { error(res, result.code); return; } res.json({ success: true, data: result.data });
  };
  return { list, detail, source };
}
