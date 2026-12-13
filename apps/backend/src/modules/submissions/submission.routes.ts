import express, { Router } from 'express';
import { fail } from '../../middleware/http.js';
import type { AuthConfig, UserRepository } from '../auth/auth.js';
import { authenticate, requireRoles } from '../auth/auth.middleware.js';
import { uuid, type SubmissionRepository } from './submission.service.js';
import { createSubmissionController, submissionError } from './submission.controller.js';

const maxFileBytes = 256 * 1024;

// Bound the whole request (including chunked uploads) before Node parses multipart in memory.
const upload = express.raw({ type: 'multipart/form-data', limit: maxFileBytes + 8192, inflate: false });

export function createSubmissionRouter(users: UserRepository, config: AuthConfig, repository: SubmissionRepository) {
  const router = Router({ mergeParams: true });
  const controller = createSubmissionController(repository, maxFileBytes);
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
  }, upload, controller.submit);
  router.get('/me', controller.me);
  router.use(submissionError);
  return router;
}
