import { Router, type RequestHandler } from 'express';
import { authenticate, requireRoles } from '../auth/auth.middleware.js';
import type { AuthConfig, UserRepository } from '../auth/auth.js';
import type { GradebookRepository } from './gradebook.types.js';
import { createGradebookService } from './gradebook.service.js';
import { createGradebookController } from './gradebook.controller.js';
import { resultIds } from './gradebook.validation.js';
export function createGradebookRouter(users: UserRepository, config: AuthConfig, repository: GradebookRepository) {
  const router = Router(), controller = createGradebookController(createGradebookService(repository));
  const auth = authenticate(users, config), lecturer = requireRoles('LECTURER');
  router.get('/:assignment_id/gradebook', auth, lecturer, resultIds, controller.list);
  router.get('/:assignment_id/submissions/:submission_id/source', auth, requireRoles('STUDENT', 'LECTURER'), resultIds, controller.source);
  const preserveMe: RequestHandler = (req, _res, next) => req.params.submission_id === 'me' ? next('route') : next();
  router.get('/:assignment_id/submissions/:submission_id', preserveMe, auth, lecturer, resultIds, controller.detail);
  return router;
}
