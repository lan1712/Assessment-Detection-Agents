import { and, asc, desc, eq } from "drizzle-orm";
import { assignmentInput, assignmentInputSchema, type AssignmentDetail, type AssignmentInput, type AssignmentPatch, type AssignmentSummary } from "@assessment/shared";
import type { Db } from "../db/client.js";
import { assignments, assignmentRubricCriteria, assignmentTestCases } from "../db/schema.js";

export interface AssignmentRepository {
  create(teacherId: string, input: AssignmentInput): Promise<AssignmentDetail>;
  find(id: string): Promise<AssignmentDetail | null>;
  list(teacherId: string | undefined, limit: number, offset: number): Promise<AssignmentSummary[]>;
  update(id: string, teacherId: string, patch: AssignmentPatch): Promise<AssignmentDetail | null>;
  delete(id: string, teacherId: string): Promise<boolean>;
}

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type QueryDatabase = Db | Transaction;

function parentValues(input: AssignmentInput) {
  return { code: input.code, title: input.title, statementMd: input.statementMd,
    languages: input.languages, starterCode: input.starterCode,
    deadlineAt: input.deadlineAt ? new Date(input.deadlineAt) : null,
    timeLimitMs: input.timeLimitMs, memoryLimitMb: input.memoryLimitMb };
}

async function insertChildren(tx: Transaction, assignmentId: string, input: AssignmentInput) {
  await tx.insert(assignmentTestCases).values(input.testCases.map((test, position) => ({ ...test, assignmentId, position })));
  await tx.insert(assignmentRubricCriteria).values(input.rubric.map((criterion, position) => ({ ...criterion, assignmentId, position })));
}

async function loadDetail(db: QueryDatabase, row: typeof assignments.$inferSelect): Promise<AssignmentDetail> {
  const tests = await db.select().from(assignmentTestCases).where(eq(assignmentTestCases.assignmentId, row.id)).orderBy(asc(assignmentTestCases.position));
  const criteria = await db.select().from(assignmentRubricCriteria).where(eq(assignmentRubricCriteria.assignmentId, row.id)).orderBy(asc(assignmentRubricCriteria.position));
  return { ...row, deadlineAt: row.deadlineAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    testCases: tests.map((test) => ({ input: test.input, expectedOutput: test.expectedOutput, isSample: test.isSample, weight: test.weight })),
    rubric: criteria.map((criterion) => ({ key: criterion.key, name: criterion.name, description: criterion.description,
      maxPoints: criterion.maxPoints, evaluationMethod: criterion.evaluationMethod, levels: criterion.levels })),
  };
}

export function createAssignmentRepository(db: Db): AssignmentRepository {
  return {
    async create(teacherId, input) {
      // Hoặc lưu đủ cả ba bảng, hoặc rollback toàn bộ khi có lỗi.
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(assignments).values({ ...parentValues(input), teacherId }).returning();
        if (!row) throw new Error("Could not create assignment");
        await insertChildren(tx, row.id, input);
        return loadDetail(tx, row);
      });
    },
    async find(id) {
      // Snapshot nhất quán: không đọc một nửa dữ liệu trong lúc PATCH thay bộ test.
      return db.transaction(async (tx) => {
        const [row] = await tx.select().from(assignments).where(eq(assignments.id, id)).for("share");
        return row ? loadDetail(tx, row) : null;
      });
    },
    async list(teacherId, limit, offset) {
      const rows = await db.select({ id: assignments.id, teacherId: assignments.teacherId, code: assignments.code,
        title: assignments.title, languages: assignments.languages, deadlineAt: assignments.deadlineAt,
        createdAt: assignments.createdAt, updatedAt: assignments.updatedAt,
      }).from(assignments).where(teacherId ? eq(assignments.teacherId, teacherId) : undefined)
        .orderBy(desc(assignments.createdAt), desc(assignments.id)).limit(limit).offset(offset);
      return rows.map((row) => ({ ...row, deadlineAt: row.deadlineAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }));
    },
    async update(id, teacherId, patch) {
      return db.transaction(async (tx) => {
        const [current] = await tx.select().from(assignments).where(and(eq(assignments.id, id), eq(assignments.teacherId, teacherId))).for("update");
        if (!current) return null;
        const saved = await loadDetail(tx, current);
        // Kiểm tra lại sau khi khóa dòng để hai PATCH đồng thời không làm hỏng dữ liệu ghép.
        const input = assignmentInputSchema.parse({ ...assignmentInput(saved), ...patch });
        const [row] = await tx.update(assignments).set({ ...parentValues(input), updatedAt: new Date() }).where(eq(assignments.id, id)).returning();
        if (!row) throw new Error("Could not update assignment");
        if (patch.testCases !== undefined) {
          await tx.delete(assignmentTestCases).where(eq(assignmentTestCases.assignmentId, id));
          await tx.insert(assignmentTestCases).values(input.testCases.map((test, position) => ({ ...test, assignmentId: id, position })));
        }
        if (patch.rubric !== undefined) {
          await tx.delete(assignmentRubricCriteria).where(eq(assignmentRubricCriteria.assignmentId, id));
          await tx.insert(assignmentRubricCriteria).values(input.rubric.map((criterion, position) => ({ ...criterion, assignmentId: id, position })));
        }
        return loadDetail(tx, row);
      });
    },
    async delete(id, teacherId) {
      const rows = await db.delete(assignments).where(and(eq(assignments.id, id), eq(assignments.teacherId, teacherId))).returning({ id: assignments.id });
      return rows.length > 0;
    },
  };
}
