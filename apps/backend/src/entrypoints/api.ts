import { PrismaClient } from '@prisma/client';
import { createApp } from '../app.js';
import { loadConfig } from '../config/env.js';
import { userRepository } from '../modules/auth/auth.repository.js';
import { assignmentRepository } from '../modules/assignments/assignment.repository.js';

async function main() {
  const config = loadConfig();
  const db = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  await db.$connect();
  const app = createApp(userRepository(db), config, assignmentRepository(db));
  const server = app.listen(config.port, '127.0.0.1', () => {
    console.log(`Authentication PoC (synthetic) chạy tại http://127.0.0.1:${config.port}`);
  });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => { server.closeAllConnections(); }, 5000);
    timeout.unref();
    server.close(() => { clearTimeout(timeout); void db.$disconnect(); });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  server.once('error', () => { console.error('Không thể mở cổng API local.'); void db.$disconnect(); process.exitCode = 1; });
}

void main().catch(() => { console.error('Không thể khởi động PoC. Kiểm tra .env, Prisma Client và MySQL local.'); process.exitCode = 1; });
