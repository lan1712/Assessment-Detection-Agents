import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';

export function fail(res: Response, status: number, code: string, message: string) {
  const requestId: string = res.locals.requestId ?? randomUUID();
  res.setHeader('X-Request-ID', requestId);
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({ success: false, error: { code, message }, request_id: requestId });
}

export const requestContext: RequestHandler = (req, res, next) => {
  const supplied = req.headers['x-request-id'];
  res.locals.requestId = typeof supplied === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(supplied) ? supplied : randomUUID();
  res.setHeader('X-Request-ID', res.locals.requestId);
  res.setHeader('Cache-Control', 'no-store');
  next();
};

export const notFound: RequestHandler = (_req, res) => {
  fail(res, 404, 'NOT_FOUND', 'Không tìm thấy endpoint.');
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error?.type === 'entity.too.large') fail(res, 413, 'REQUEST_TOO_LARGE', error.limit === 1048576 ? 'Request vượt giới hạn 1 MiB.' : 'Request vượt giới hạn 8 KiB.');
  else if (error?.type === 'entity.parse.failed') fail(res, 400, 'INVALID_REQUEST', 'JSON không hợp lệ.');
  else fail(res, 500, 'INTERNAL_ERROR', 'Có lỗi nội bộ.');
};
