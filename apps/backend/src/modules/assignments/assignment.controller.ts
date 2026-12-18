import type { RequestHandler, Response } from 'express';
import { fail } from '../../middleware/http.js';
import type { AssignmentService } from './assignment.service.js';
import type { AssignmentInput, AssignmentErrorCode } from './assignment.types.js';
import { objectWithKeys, validTests, validRubric, validMetadata, metadata } from './assignment.validation.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function serviceError(res: Response, code: 'SERVICE_UNAVAILABLE' | 'IDEMPOTENCY_CONFLICT' | 'INVALID_JOIN_CODE' | AssignmentErrorCode) {
  if (code === 'IDEMPOTENCY_CONFLICT') fail(res, 409, code, 'Idempotency-Key đã được dùng với nội dung khác.');
  else if (code === 'ASSIGNMENT_NOT_FOUND') fail(res, 404, code, 'Không tìm thấy bài tập.');
  else if (code === 'ASSIGNMENT_IMMUTABLE') fail(res, 409, code, 'Bài đã mở, không thể sửa nội dung hoặc mở lại.');
  else if (code === 'INVALID_JOIN_CODE') fail(res, 400, code, 'Mã tham gia không hợp lệ hoặc đã hết hạn.');
  else if (code === 'INVALID_DEADLINE') fail(res, 422, code, 'Cần deadline ở tương lai để mở bài.');
  else if (code === 'INVALID_TEST_CASES') fail(res, 422, code, 'Cần ít nhất một test case trước khi mở bài.');
  else if (code === 'INVALID_RUBRIC') fail(res, 422, code, 'Rubric cần 1–10 tiêu chí, key duy nhất có correctness, điểm dương tối đa hai số thập phân và tổng 10.');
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
    if (!objectWithKeys(body, ['title', 'statement', 'language', 'template_code', 'deadline_at']) || !validMetadata(body, false)) {
      fail(res, 400, 'INVALID_REQUEST', 'Dữ liệu bài tập không hợp lệ.'); return;
    }
    const deadline = parseDeadline('deadline_at' in body ? body.deadline_at : null);
    if (deadline === undefined) { fail(res, 422, 'INVALID_DEADLINE', 'Deadline cần ngày giờ ISO 8601 có múi giờ hợp lệ hoặc null.'); return; }
    const input: AssignmentInput = {
      title: body.title as string, statement: body.statement as string, language: body.language as 'cpp' | 'python',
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

  const update: RequestHandler = async (req, res) => {
    const body: unknown = req.body;
    if (!objectWithKeys(body, ['title', 'statement', 'language', 'template_code', 'deadline_at']) || !Object.keys(body).length || !validMetadata(body, true)) {
      fail(res, 400, 'INVALID_REQUEST', 'Dữ liệu chỉnh bài không hợp lệ.'); return;
    }
    const deadline = parseDeadline(body.deadline_at);
    if (deadline === undefined) { fail(res, 422, 'INVALID_DEADLINE', 'Deadline cần ngày giờ ISO 8601 hợp lệ hoặc null.'); return; }
    const result = await service.update(String(req.params.assignment_id).toLowerCase(), res.locals.user, metadata(body, deadline));
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data });
  };
  const replaceTests: RequestHandler = async (req, res) => {
    if (!objectWithKeys(req.body, ['test_cases']) || !validTests(req.body.test_cases)) { fail(res, 422, 'INVALID_TEST_CASES', 'Test case cần input_text, expected_output dạng chuỗi và is_public boolean.'); return; }
    const result = await service.replaceTests(String(req.params.assignment_id).toLowerCase(), res.locals.user, req.body.test_cases);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data });
  };
  const replaceRubric: RequestHandler = async (req, res) => {
    if (!objectWithKeys(req.body, ['criteria']) || !validRubric(req.body.criteria)) { serviceError(res, 'INVALID_RUBRIC'); return; }
    const result = await service.replaceRubric(String(req.params.assignment_id).toLowerCase(), res.locals.user, req.body.criteria);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data });
  };
  const open: RequestHandler = async (req, res) => {
    if (req.body !== undefined && !objectWithKeys(req.body, [])) { fail(res, 400, 'INVALID_REQUEST', 'Mở bài không nhận dữ liệu cấu hình từ client.'); return; }
    const result = await service.open(String(req.params.assignment_id).toLowerCase(), res.locals.user);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data });
  };
  const join: RequestHandler = async (req, res) => {
    if (!objectWithKeys(req.body, ['join_code']) || typeof req.body.join_code !== 'string' || !/^[A-Z0-9]{8}$/.test(req.body.join_code)) { serviceError(res, 'INVALID_JOIN_CODE'); return; }
    const result = await service.join(req.body.join_code, res.locals.user);
    if (!result.ok) { serviceError(res, result.code); return; }
    res.json({ success: true, data: result.data });
  };
  return { create, list, get, update, replaceTests, replaceRubric, open, join };
}
