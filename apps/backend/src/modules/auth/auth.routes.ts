import express, { Router } from 'express';
import type { AuthConfig, UserRepository } from './auth.js';
import { createAuthController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';
import { authenticate, requireRoles, loginLimiter, requireLoginJson } from './auth.middleware.js';

export function createAuthRouter(users: UserRepository, config: AuthConfig) {
  const router = Router();
  const controller = createAuthController(createAuthService(users, config));
  // Giữ thứ tự cũ: limit → media type → parser → controller.
  router.use('/login', loginLimiter(config.loginLimit ?? 60));
  router.post('/login', requireLoginJson);
  router.use(express.json({ limit: '8kb' }));
  router.post('/login', controller.login);
  router.get('/me', authenticate(users, config), requireRoles('STUDENT', 'LECTURER'), controller.me);
  return router;
}
