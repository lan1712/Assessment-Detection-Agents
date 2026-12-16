import express, { Router } from 'express';
import { authenticate, requireRoles, requireLoginJson } from '../auth/auth.middleware.js';
import type { AuthConfig, UserRepository } from '../auth/auth.js';
import { resultIds } from '../gradebook/gradebook.validation.js';
import { createReviewController, reviewHttpError } from './review.controller.js';
import { createReviewService } from './review.service.js';
import type { ReviewRepository } from './review.types.js';
export function createReviewRouter(users: UserRepository, config: AuthConfig, repository: ReviewRepository) {
  const router = Router(), controller = createReviewController(createReviewService(repository));
  router.post('/:assignment_id/submissions/:submission_id/review', authenticate(users, config), requireRoles('LECTURER'), resultIds, requireLoginJson, express.json({ limit: '8kb' }), controller.publish);
  router.use(reviewHttpError);
  return router;
}
