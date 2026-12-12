import type { PrismaClient } from '@prisma/client';
import type { UserRepository } from './auth.js';

export function userRepository(db: PrismaClient): UserRepository {
  return {
    async findByUsername(username) {
      const user = await db.users.findUnique({ where: { username } });
      // Không để PAD SPACE trong collation âm thầm đổi username người dùng nhập.
      return user?.username === username ? user : null;
    },
    findById: id => db.users.findUnique({ where: { id } })
  };
}
