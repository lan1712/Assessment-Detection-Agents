import { assignmentInput, assignmentInputSchema, assignmentSummary, type AssignmentDetail, type AssignmentInput, type AssignmentPatch, type User } from "@assessment/shared";
import type { AssignmentRepository } from "../repositories/assignments.js";

export class AssignmentError extends Error {
  constructor(public readonly status: 403 | 404 | 409, public readonly code: string) { super(code); }
}

function requireTeacher(user: User) {
  if (user.role !== "teacher") throw new AssignmentError(403, "forbidden");
}

// PostgreSQL errors may be wrapped by Drizzle in error.cause.
async function withConflict<T>(action: () => Promise<T>): Promise<T> {
  try { return await action(); }
  catch (error) {
    let current: unknown = error;
    for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
      const cause = current as { code?: string; constraint_name?: string; cause?: unknown };
      if (cause.code === "23505" && cause.constraint_name === "assignments_teacher_code_unique") {
        throw new AssignmentError(409, "assignment_code_exists");
      }
      current = cause.cause;
    }
    throw error;
  }
}

export function createAssignmentService(repo: AssignmentRepository) {
  async function accessible(user: User, id: string): Promise<AssignmentDetail> {
    const row = await repo.find(id);
    if (!row) throw new AssignmentError(404, "assignment_not_found");
    if (user.role === "teacher" && row.teacherId !== user.id) throw new AssignmentError(403, "forbidden");
    return row;
  }
  return {
    async create(user: User, input: AssignmentInput) {
      requireTeacher(user);
      return withConflict(() => repo.create(user.id, input));
    },
    async list(user: User, limit: number, offset: number) {
      const rows = await repo.list(user.role === "teacher" ? user.id : undefined, limit, offset);
      return { items: rows.map(assignmentSummary), limit, offset };
    },
    async detail(user: User, id: string) {
      const row = await accessible(user, id);
      if (user.role === "teacher") return row;
      // Whitelist trường trả về: không để lộ test ẩn cho sinh viên.
      return { ...assignmentSummary(row), statementMd: row.statementMd, starterCode: row.starterCode,
        timeLimitMs: row.timeLimitMs, memoryLimitMb: row.memoryLimitMb, rubric: row.rubric,
        testCases: row.testCases.filter((test) => test.isSample),
        hiddenTestCount: row.testCases.filter((test) => !test.isSample).length };
    },
    async update(user: User, id: string, patch: AssignmentPatch) {
      requireTeacher(user);
      const current = await accessible(user, id);
      assignmentInputSchema.parse({ ...assignmentInput(current), ...patch });
      const updated = await withConflict(() => repo.update(id, user.id, patch));
      if (!updated) throw new AssignmentError(404, "assignment_not_found");
      return updated;
    },
    async delete(user: User, id: string) {
      requireTeacher(user);
      await accessible(user, id);
      if (!await repo.delete(id, user.id)) throw new AssignmentError(404, "assignment_not_found");
    },
  };
}
export type AssignmentService = ReturnType<typeof createAssignmentService>;
