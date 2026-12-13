import { Prisma, type PrismaClient } from '@prisma/client';
import type { UserRepository } from './auth.js';

export function userRepository(db: PrismaClient): UserRepository {
  return {
    async findByUsername(username) {
      const user = await db.users.findUnique({ where: { username } });
      // Không để PAD SPACE trong collation âm thầm đổi username người dùng nhập.
      return user?.username === username ? user : null;
    },
    findById: id => db.users.findUnique({ where: { id } }),
    async createStudent(user) {
      try { return await db.users.create({ data: { ...user, role: 'STUDENT', is_active: true, created_at: new Date() } }); }
      catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
        throw error;
      }
    }
  };
}
