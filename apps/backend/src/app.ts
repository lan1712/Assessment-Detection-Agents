import express from 'express';
import type { AuthConfig, UserRepository } from './modules/auth/auth.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { errorHandler, notFound, requestContext } from './middleware/http.js';
import { createAssignmentRouter } from './modules/assignments/assignment.routes.js';
import type { AssignmentRepository } from './modules/assignments/assignment.types.js';
import { createSubmissionRouter } from './modules/submissions/submission.routes.js';
import type { SubmissionRepository } from './modules/submissions/submission.service.js';
import { createGradebookRouter } from './modules/gradebook/gradebook.routes.js';
import { createReviewRouter } from './modules/reviews/review.routes.js';
import type { GradebookRepository } from './modules/gradebook/gradebook.types.js';
import type { ReviewRepository } from './modules/reviews/review.types.js';

export function createApp(users: UserRepository, config: AuthConfig, assignments?: AssignmentRepository, submissions?: SubmissionRepository, results?: { gradebook: GradebookRepository; reviews: ReviewRepository }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use('/api/v1/auth', createAuthRouter(users, config));
  if (results) {
    app.use('/api/v1/assignments', createGradebookRouter(users, config, results.gradebook));
    app.use('/api/v1/assignments', createReviewRouter(users, config, results.reviews));
  }
  if (submissions) app.use('/api/v1/assignments/:assignment_id/submissions', createSubmissionRouter(users, config, submissions));
  if (assignments) app.use('/api/v1/assignments', createAssignmentRouter(users, config, assignments));
  // Giữ lỗi JSON như trước cho request tới endpoint ngoài module auth.
  app.use(express.json({ limit: '8kb' }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
