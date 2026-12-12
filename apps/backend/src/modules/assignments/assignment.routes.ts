import express, { Router } from 'express';
import { authenticate, requireRoles, loginLimiter, requireLoginJson } from '../auth/auth.middleware.js';
import type { AuthConfig, UserRepository } from '../auth/auth.js';
import { fail } from '../../middleware/http.js';
import { createAssignmentController } from './assignment.controller.js';
import { createAssignmentService } from './assignment.service.js';
import type { AssignmentRepository } from './assignment.types.js';

export function createAssignmentRouter(users: UserRepository, config: AuthConfig, assignments: AssignmentRepository) {
  const router = Router();
  const controller = createAssignmentController(createAssignmentService(assignments, config.joinCodeSecret));
  router.use(authenticate(users, config));
  const joinLimit = loginLimiter(20);
  // Auth đã xác định user; dùng bucket riêng cho user bên cạnh giới hạn IP.
  const joinUsers = new Map<string, { count: number; until: number }>();
  router.post('/join', requireRoles('STUDENT'), joinLimit, (_req, res, next) => {
    const now = Date.now();
    for (const [id, entry] of joinUsers) if (entry.until <= now) joinUsers.delete(id);
    const id = res.locals.user.id as string;
    let entry = joinUsers.get(id);
    if (!entry && joinUsers.size < 1000) { entry = { count: 0, until: now + 60000 }; joinUsers.set(id, entry); }
    if (!entry || entry.count >= 20) { res.setHeader('Retry-After', '60'); fail(res, 429, 'RATE_LIMIT_EXCEEDED', 'Quá nhiều lần thử mã tham gia.'); return; }
    entry.count++; next();
  }, requireLoginJson, express.json({ limit: '8kb' }), controller.join);
  router.param('assignment_id', (req, res, next, id: string) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { fail(res, 400, 'INVALID_REQUEST', 'Assignment ID không hợp lệ.'); return; }
    next();
  });
  router.patch('/:assignment_id', requireRoles('LECTURER'), requireLoginJson, express.json({ limit: '1mb' }), controller.update);
  router.put('/:assignment_id/test-cases', requireRoles('LECTURER'), requireLoginJson, express.json({ limit: '1mb' }), controller.replaceTests);
  router.put('/:assignment_id/rubric', requireRoles('LECTURER'), requireLoginJson, express.json({ limit: '1mb' }), controller.replaceRubric);
  router.post('/:assignment_id/open', requireRoles('LECTURER'), (req, res, next) => {
    if ((req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) > 0) && !req.is('application/json')) { fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Cần Content-Type application/json.'); return; }
    next();
  }, express.json({ limit: '8kb' }), controller.open);
  router.post('/', requireRoles('LECTURER'), (req, res, next) => {
    if (!req.is('application/json')) { fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Cần Content-Type application/json.'); return; }
    next();
  }, express.json({ limit: '1mb' }), controller.create);
  router.get('/', requireRoles('STUDENT', 'LECTURER'), controller.list);
  router.get('/:assignment_id', requireRoles('STUDENT', 'LECTURER'), controller.get);
  return router;
}
