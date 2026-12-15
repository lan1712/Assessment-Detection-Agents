import type { RequestHandler, ErrorRequestHandler } from 'express';
import { fail } from '../../middleware/http.js';
import { uuid } from '../gradebook/gradebook.validation.js';
import type { createReviewService } from './review.service.js';
import type { ReviewInput } from './review.types.js';
export function createReviewController(service: ReturnType<typeof createReviewService>) {
  const publish: RequestHandler = async (req, res) => {
    const b: unknown = req.body;
    if (Object.keys(req.query).length || !b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['evaluation_id', 'viva_confirmed', 'decision', 'final_score', 'reason'].includes(k))
        || !('evaluation_id' in b) || typeof b.evaluation_id !== 'string' || !uuid.test(b.evaluation_id) || !('viva_confirmed' in b) || b.viva_confirmed !== true
        || !('decision' in b) || typeof b.decision !== 'string' || !['KEEP', 'ADJUST'].includes(b.decision)) { fail(res, 400, 'INVALID_REQUEST', 'Cần evaluation_id, quyết định KEEP/ADJUST và xác nhận vấn đáp.'); return; }
    let input: ReviewInput;
    if (b.decision === 'KEEP') {
      if ('final_score' in b || 'reason' in b) { fail(res, 400, 'INVALID_REQUEST', 'KEEP không nhận điểm hoặc lý do điều chỉnh.'); return; }
      input = { evaluation_id: b.evaluation_id.toLowerCase(), viva_confirmed: true, decision: 'KEEP' };
    } else {
      if (!('final_score' in b) || typeof b.final_score !== 'string' || !/^(?:[0-9](?:\.\d{1,2})?|10(?:\.0{1,2})?)$/.test(b.final_score)) { fail(res, 422, 'INVALID_SCORE', 'Điểm cần chuỗi decimal 0–10, tối đa hai số lẻ.'); return; }
      if (!('reason' in b) || typeof b.reason !== 'string' || !b.reason.trim() || [...b.reason].length > 1000) { fail(res, 400, 'INVALID_REQUEST', 'ADJUST cần lý do không trắng, tối đa 1000 ký tự.'); return; }
      const [whole, fraction = ''] = b.final_score.split('.');
      input = { evaluation_id: b.evaluation_id.toLowerCase(), viva_confirmed: true, decision: 'ADJUST', final_score: whole + '.' + fraction.padEnd(2, '0'), reason: b.reason.trim() };
    }
    const result = await service.publish(String(req.params.assignment_id).toLowerCase(), String(req.params.submission_id).toLowerCase(), res.locals.user, input);
    if (!result.ok) {
      const status = result.code === 'SUBMISSION_NOT_FOUND' ? 404 : ['SERVICE_UNAVAILABLE', 'COMMIT_UNKNOWN'].includes(result.code) ? 503 : 409;
      fail(res, status, result.code, status === 404 ? 'Không tìm thấy bài nộp.' : status === 503 ? 'Chưa xác nhận được kết quả, vui lòng đối soát trước khi thử lại.' : 'Bản đánh giá hoặc quyết định duyệt không phù hợp trạng thái hiện tại.'); return;
    }
    res.json({ success: true, data: result.data });
  };
  return { publish };
}
export const reviewHttpError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') fail(res, 400, 'INVALID_REQUEST', 'JSON không hợp lệ.');
  else if (err?.type === 'entity.too.large') fail(res, 413, 'REQUEST_TOO_LARGE', 'Request vượt giới hạn 8 KiB.');
  else fail(res, 503, 'SERVICE_UNAVAILABLE', 'Dịch vụ tạm thời không sẵn sàng.');
};
