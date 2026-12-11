import express, { Router } from 'express';
import { authenticate, requireRoles } from '../auth/auth.middleware.js';
import type { AuthConfig, UserRepository } from '../auth/auth.js';
import { fail } from '../../middleware/http.js';
import { createAssignmentController } from './assignment.controller.js';
import { createAssignmentService } from './assignment.service.js';
import type { AssignmentRepository } from './assignment.types.js';

export function createAssignmentRouter(users: UserRepository, config: AuthConfig, assignments: AssignmentRepository) {
  const router = Router();
  const controller = createAssignmentController(createAssignmentService(assignments));
  router.use(authenticate(users, config));
  router.post('/', requireRoles('LECTURER'), (req, res, next) => {
    if (!req.is('application/json')) { fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Cần Content-Type application/json.'); return; }
    next();
  }, express.json({ limit: '1mb' }), controller.create);
  router.get('/', requireRoles('STUDENT', 'LECTURER'), controller.list);
  router.get('/:assignment_id', requireRoles('STUDENT', 'LECTURER'), controller.get);
  return router;
}
