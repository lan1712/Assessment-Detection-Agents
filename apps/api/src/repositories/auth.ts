import { and, eq, gt } from "drizzle-orm";
import type { User } from "@assessment/shared";
import type { Db } from "../db/client.js";
import { sessions, users } from "../db/schema.js";

export type GoogleProfile = { googleId: string; email: string; name: string; avatarUrl: string | null };
export interface AuthRepository {
  upsertGoogleUser(profile: GoogleProfile, role: User["role"]): Promise<User>;
  insertSession(id: string, userId: string, expiresAt: Date): Promise<void>;
  findSession(id: string, now: Date): Promise<User | null>;
  deleteSession(id: string): Promise<void>;
}

export function createAuthRepository(db: Db): AuthRepository {
  return {
    async upsertGoogleUser(profile, role) {
      const [user] = await db.insert(users).values({ ...profile, role })
        .onConflictDoUpdate({ target: users.googleId, set: { email: profile.email, name: profile.name, avatarUrl: profile.avatarUrl, role } })
        .returning();
      if (!user) throw new Error("Could not save user");
      return user;
    },
    async insertSession(id, userId, expiresAt) {
      await db.insert(sessions).values({ id, userId, expiresAt });
    },
    async findSession(id, now) {
      const [row] = await db.select({ user: users }).from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(and(eq(sessions.id, id), gt(sessions.expiresAt, now))).limit(1);
      return row?.user ?? null;
    },
    async deleteSession(id) { await db.delete(sessions).where(eq(sessions.id, id)); },
  };
}
