import type { RequestHandler, Response } from 'express';
import { fail } from '../../middleware/http.js';
import type { AssignmentService } from './assignment.service.js';
import type { AssignmentInput } from './assignment.types.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function serviceError(res: Response, code: 'SERVICE_UNAVAILABLE' | 'IDEMPOTENCY_CONFLICT' | 'ASSIGNMENT_NOT_FOUND') {
  if (code === 'IDEMPOTENCY_CONFLICT') fail(res, 409, code, 'Idempotency-Key đã được dùng với nội dung khác.');
  else if (code === 'ASSIGNMENT_NOT_FOUND') fail(res, 404, code, 'Không tìm thấy bài tập.');
  else fail(res, 503, code, 'Dịch vụ tạm thời không sẵn sàng.');
}

function parseDeadline(value: unknown): Date | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return undefined;
  const year = Number(parts[1]), month = Number(parts[2]), day = Number(parts[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()
      || Number(parts[4]) > 23 || Number(parts[5]) > 59 || Number(parts[6]) > 59) return undefined;
  if (parts[7] !== 'Z' && (Number(parts[7]!.slice(1, 3)) > 23 || Number(parts[7]!.slice(4, 6)) > 59)) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999 ? date : undefined;
}

export function createAssignmentController(service: AssignmentService) {
  const create: RequestHandler = async (req, res) => {
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || !uuid.test(key)) { fail(res, 400, 'INVALID_REQUEST', 'Cần Idempotency-Key là UUID.'); return; }
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(field => !['title', 'statement', 'language', 'template_code', 'deadline_at'].includes(field))
        || !('title' in body) || typeof body.title !== 'string' || !body.title.trim() || [...body.title].length > 255
        || !('statement' in body) || typeof body.statement !== 'string' || !body.statement.trim() || [...body.statement].length > 20000 || Buffer.byteLength(body.statement, 'utf8') > 65535
        || !('language' in body) || typeof body.language !== 'string' || !['cpp', 'python'].includes(body.language)
        || ('template_code' in body && (typeof body.template_code !== 'string' || Buffer.byteLength(body.template_code, 'utf8') > 262144))) {
      fail(res, 400, 'INVALID_REQUEST', 'Dữ liệu bài tập không hợp lệ.'); return;
    }
    const deadline = parseDeadline('deadline_at' in body ? body.deadline_at : null);
    if (deadline === undefined) { fail(res, 422, 'INVALID_DEADLINE', 'Deadline cần ngày giờ ISO 8601 có múi giờ hợp lệ hoặc null.'); return; }
    const input: AssignmentInput = {
      title: body.title, statement: body.statement, language: body.language as 'cpp' | 'python',
      template_code: 'template_code' in body ? body.template_code as string : '', deadline_at: deadline
    };
    const result = await service.create(res.locals.user, key.toLowerCase(), input);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.status(result.created ? 201 : 200).json({ success: true, data: result.data });
  };

  const list: RequestHandler = async (req, res) => {
    if (Object.keys(req.query).some(key => !['page', 'limit'].includes(key))) { fail(res, 400, 'INVALID_REQUEST', 'Tham số phân trang không hợp lệ.'); return; }
    const pageText = req.query.page ?? '1', limitText = req.query.limit ?? '20';
    if (typeof pageText !== 'string' || typeof limitText !== 'string' || !/^[1-9]\d*$/.test(pageText) || !/^[1-9]\d*$/.test(limitText)) { fail(res, 400, 'INVALID_REQUEST', 'Tham số phân trang không hợp lệ.'); return; }
    const page = Number(pageText), limit = Number(limitText), offset = (page - 1) * limit;
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit) || limit > 100 || !Number.isSafeInteger(offset) || offset > 2147483647) { fail(res, 400, 'INVALID_REQUEST', 'Tham số phân trang vượt giới hạn.'); return; }
    const result = await service.list(res.locals.user, page, limit);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data, pagination: result.pagination });
  };

  const get: RequestHandler = async (req, res) => {
    const id = req.params.assignment_id;
    if (typeof id !== 'string' || !uuid.test(id)) { fail(res, 400, 'INVALID_REQUEST', 'Assignment ID không hợp lệ.'); return; }
    const result = await service.get(id.toLowerCase(), res.locals.user);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data });
  };

  return { create, list, get };
}
