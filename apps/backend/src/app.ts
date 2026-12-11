import express from 'express';
import type { AuthConfig, UserRepository } from './modules/auth/auth.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { errorHandler, notFound, requestContext } from './middleware/http.js';
import { createAssignmentRouter } from './modules/assignments/assignment.routes.js';
import type { AssignmentRepository } from './modules/assignments/assignment.types.js';

export function createApp(users: UserRepository, config: AuthConfig, assignments?: AssignmentRepository) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use('/api/v1/auth', createAuthRouter(users, config));
  if (assignments) app.use('/api/v1/assignments', createAssignmentRouter(users, config, assignments));
  // Giữ lỗi JSON như trước cho request tới endpoint ngoài module auth.
  app.use(express.json({ limit: '8kb' }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
