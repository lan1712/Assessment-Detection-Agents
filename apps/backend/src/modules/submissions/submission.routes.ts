import express, { Router, type ErrorRequestHandler } from 'express';
import { fail } from '../../middleware/http.js';
import type { AuthConfig, UserRepository } from '../auth/auth.js';
import { authenticate, requireRoles } from '../auth/auth.middleware.js';
import { createSubmissionService, receipt, SubmissionAdmissionError, uuid, type SubmissionRepository } from './submission.service.js';
import { SubmissionInputError } from './submission.validation.js';

const maxFileBytes = 256 * 1024;

// Bound the whole request (including chunked uploads) before Node parses multipart in memory.
const upload = express.raw({ type: 'multipart/form-data', limit: maxFileBytes + 8192, inflate: false });

async function parseUpload(body: unknown, contentType: string) {
  const invalid = new SubmissionInputError('INVALID_REQUEST');
  if (!Buffer.isBuffer(body)) throw invalid;
  const headerEnd = body.indexOf('\r\n\r\n');
  if (headerEnd < 0 || headerEnd > 8192 ||
      /\r\ncontent-transfer-encoding\s*:/i.test(body.toString('latin1', 0, headerEnd))) throw invalid;
  const form = await new Response(new Uint8Array(body), {
    headers: { 'Content-Type': contentType }
  }).formData().catch(() => { throw invalid; });
  const file = form.get('file');
  if (!file || typeof file === 'string' || Array.from(form.keys()).length !== 1) throw invalid;
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!body.subarray(headerEnd + 4, headerEnd + 4 + bytes.length).equals(bytes)) throw invalid;
  return [{ fieldName: 'file', filename: file.name, bytes }];
}

const submissionError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') return fail(res, 413, 'REQUEST_TOO_LARGE', 'Request vượt giới hạn 264 KiB.');
  if (err?.type === 'encoding.unsupported') return fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Không hỗ trợ nén request.');
  if (err instanceof SubmissionInputError) {
    return fail(res, err.code === 'FILE_TOO_LARGE' ? 413 : 400, err.code, 'File nộp không hợp lệ.');
  }
  if (err instanceof SubmissionAdmissionError) {
    switch (err.code) {
      case 'INVALID_REQUEST': return fail(res, 400, err.code, 'Dữ liệu không hợp lệ.');
      case 'ACCESS_DENIED': return fail(res, 403, err.code, 'Không có quyền nộp bài.');
      case 'ASSIGNMENT_NOT_FOUND': return fail(res, 404, err.code, 'Không tìm thấy bài tập.');
      case 'DUPLICATE_SUBMISSION': return fail(res, 409, err.code, 'Bạn đã nộp bài.');
      case 'DEADLINE_EXCEEDED': return fail(res, 409, err.code, 'Đã hết hạn nộp bài.');
      case 'ASSIGNMENT_CLOSED': return fail(res, 409, err.code, 'Bài tập không mở nhận bài.');
      case 'CAPACITY_REACHED': return fail(res, 409, err.code, 'Bài tập đã đủ số bài nộp.');
      case 'COMMIT_UNKNOWN': return fail(res, 503, err.code, 'Chưa xác nhận được kết quả. Kiểm tra bài đã nộp trước khi thử lại.');
    }
  }
  fail(res, 503, 'SERVICE_UNAVAILABLE', 'Dịch vụ tạm thời không sẵn sàng.');
};

export function createSubmissionRouter(users: UserRepository, config: AuthConfig, repository: SubmissionRepository) {
  const router = Router({ mergeParams: true });
  const service = createSubmissionService(repository, { maxFileBytes });
  router.use(authenticate(users, config), requireRoles('STUDENT'), (req, res, next) => {
    const id = req.params.assignment_id;
    if (typeof id !== 'string' || !uuid.test(id) || Object.keys(req.query).length) {
      return fail(res, 400, 'INVALID_REQUEST', 'Tham số không hợp lệ.');
    }
    res.locals.assignmentId = id.toLowerCase();
    next();
  });
  router.post('/', (req, res, next) => {
    if (!req.is('multipart/form-data')) return fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Cần multipart/form-data.');
    next();
  }, upload, async (req, res) => {
    const parts = await parseUpload(req.body, req.get('content-type')!);
    const row = await service.submit(res.locals.assignmentId, res.locals.user, parts);
    res.status(201).json({ success: true, data: { ...row, status: 'ACCEPTED' } });
  });
  router.get('/me', async (_req, res) => {
    const row = await repository.findSelf(res.locals.assignmentId, res.locals.user.id);
    if (!row) return fail(res, 404, 'SUBMISSION_NOT_FOUND', 'Chưa tìm thấy bài nộp.');
    res.json({ success: true, data: { ...receipt(row), status: 'ACCEPTED' } });
  });
  router.use(submissionError);
  return router;
}
