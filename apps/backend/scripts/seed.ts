import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../src/config/env.js';
import { seedSyntheticUsers } from '../src/modules/auth/seed.js';

async function main() {
  const config = loadConfig();
  const password = process.env.POC_SEED_PASSWORD ?? '';
  const db = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  try {
    await db.$transaction(async tx => {
      await seedSyntheticUsers({
        findById: id => tx.users.findUnique({ where: { id } }),
        findByUsername: username => tx.users.findUnique({ where: { username } }),
        async save(user) {
          const { id, ...data } = user;
          await tx.users.upsert({ where: { id }, create: { id, ...data, created_at: new Date() }, update: data });
        }
      }, password);
    }, { timeout: 15000 });
    console.log('Seed synthetic thành công: w23_student và w23_lecturer. Mật khẩu lấy từ .env local; không in ra log.');
  } finally { await db.$disconnect(); }
}

void main().catch(() => { console.error('Seed bị dừng. Kiểm tra profile, credential, DB và xung đột identity; không reset dữ liệu.'); process.exitCode = 1; });
