import { PrismaClient } from '@prisma/client';
import { createApp } from '../app.js';
import { loadConfig } from '../config/env.js';
import { userRepository } from '../modules/auth/auth.repository.js';
import { assignmentRepository } from '../modules/assignments/assignment.repository.js';
import { submissionRepository } from '../modules/submissions/submission.repository.js';
import Redis from 'ioredis';
import { redisRevocations } from '../modules/auth/auth.revocations.js';
import { redisSessions } from '../modules/auth/auth.sessions.js';
import { gradebookRepository } from '../modules/gradebook/gradebook.repository.js';
import { reviewRepository } from '../modules/reviews/review.repository.js';

async function main() {
  const config = loadConfig();
  const db = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  // Opt in only with an explicit local cap and the epoch shared with the worker.
  const submissions = process.env.DEPLOYMENT_EPOCH || process.env.SUBMISSION_CAPACITY
    ? submissionRepository(db, { epoch: process.env.DEPLOYMENT_EPOCH ?? '', capacity: Number(process.env.SUBMISSION_CAPACITY) })
    : undefined;
  const redis = new Redis(config.redisUrl, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1, connectTimeout: 2000, commandTimeout: 2000, retryStrategy: attempt => Math.min(attempt * 100, 1000) });
  redis.on('error', () => { /* Không log URL/password; request fail-closed qua middleware. */ });
  try { await db.$connect(); await redis.connect(); await redis.ping(); }
  catch { redis.disconnect(); await db.$disconnect(); throw new Error('Local storage unavailable'); }
  const app = createApp(userRepository(db), { ...config, revocations: redisRevocations(redis), sessions: redisSessions(redis) }, assignmentRepository(db), submissions, { gradebook: gradebookRepository(db), reviews: reviewRepository(db) });
  const server = app.listen(config.port, '127.0.0.1', () => {
    console.log(`Authentication PoC (synthetic) chạy tại http://127.0.0.1:${config.port}`);
    console.log(submissions ? 'Submission PoC đã bật.' : 'Submission PoC đang tắt. Cần DEPLOYMENT_EPOCH và SUBMISSION_CAPACITY.');
  });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => { server.closeAllConnections(); }, 5000);
    timeout.unref();
    server.close(() => { clearTimeout(timeout); redis.disconnect(); void db.$disconnect(); });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  server.once('error', () => { console.error('Không thể mở cổng API local.'); redis.disconnect(); void db.$disconnect(); process.exitCode = 1; });
}

void main().catch(() => { console.error('Không thể khởi động PoC. Kiểm tra .env, cấu hình Submission, Prisma Client, MySQL và Redis auth local.'); process.exitCode = 1; });
