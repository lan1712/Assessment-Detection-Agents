import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/config.js";
import type { AssignmentDetail } from "@assessment/shared";
import type { AssignmentRepository } from "../src/repositories/assignments.js";

const teacher = { id: "eb154098-429a-4464-a846-d77afdb4520f", email: "teacher@example.com", name: "Teacher", avatarUrl: null, role: "teacher" as const };
const student = { ...teacher, id: "f0152643-c089-4ea7-98e2-e1f4d3b8ab97", role: "student" as const };
const otherTeacher = { ...teacher, id: "e4572663-d4b3-47e9-abcd-f89e7ef5b72b" };
export const assignmentBody = {
  code: "BT01", title: "Đếm số nguyên tố", statementMd: "Đếm số nguyên tố nhỏ hơn N.",
  languages: ["cpp", "python"], starterCode: { cpp: "// starter" }, deadlineAt: null,
  timeLimitMs: 2000, memoryLimitMb: 128,
  testCases: [
    { input: "10\n", expectedOutput: "4\n", isSample: true, weight: 1 },
    { input: "5000000\n", expectedOutput: "348513\n", isSample: false, weight: 1 },
  ],
  rubric: [
    { key: "correctness", name: "Đúng đắn", description: "Theo test", maxPoints: 5, evaluationMethod: "sandbox", levels: [] },
    { key: "quality", name: "Chất lượng", description: "Phân tích code", maxPoints: 5, evaluationMethod: "code_analysis", levels: [{ points: 5, description: "Tốt" }] },
  ],
};

function fixture() {
  const records = new Map<string, AssignmentDetail>();
  const repo: AssignmentRepository = {
    async create(ownerId, input) {
      const now = new Date().toISOString();
      const row = { ...input, id: randomUUID(), teacherId: ownerId, createdAt: now, updatedAt: now };
      records.set(row.id, row);
      return row;
    },
    async find(id) { return records.get(id) ?? null; },
    async list(ownerId, limit, offset) {
      return [...records.values()].filter((r) => !ownerId || r.teacherId === ownerId).slice(offset, offset + limit);
    },
    async update(id, ownerId, patch) {
      const row = records.get(id);
      if (!row || row.teacherId !== ownerId) return null;
      const updated = { ...row, ...patch, updatedAt: new Date().toISOString() };
      records.set(id, updated);
      return updated;
    },
    async delete(id, ownerId) {
      if (records.get(id)?.teacherId !== ownerId) return false;
      return records.delete(id);
    },
  };
  const app = createApp({
    config: parseConfig({ DATABASE_URL: "postgres://test:test@localhost/test" }),
    auth: { signIn: vi.fn(), logout: vi.fn(), userForSession: vi.fn(async (token) => token === "teacher" ? teacher : token === "other" ? otherTeacher : token === "student" ? student : null) },
    google: null, checkDatabase: vi.fn(), assignmentRepository: repo,
  });
  const request = (method: string, path = "", body?: unknown, actor = "teacher", extraHeaders = {}) => app.request(`/api/assignments${path}`, {
    method, headers: { Cookie: `assessment_session=${actor}`, "Content-Type": "application/json", ...extraHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const create = async () => {
    const res = await request("POST", "", assignmentBody);
    expect(res.status).toBe(201);
    return await res.json() as AssignmentDetail;
  };
  return { app, request, create, records, repo };
}

describe("Assignments HTTP contract", () => {
  it("requires login for reads and teacher role for writes", async () => {
    const f = fixture();
    const id = randomUUID();
    for (const [method, path] of [["GET", ""], ["GET", `/${id}`], ["POST", ""], ["PATCH", `/${id}`], ["DELETE", `/${id}`]]) {
      expect((await f.request(method!, path!, undefined, "anonymous")).status).toBe(401);
    }
    for (const [method, path] of [["POST", ""], ["PATCH", `/${id}`], ["DELETE", `/${id}`]]) {
      expect((await f.request(method!, path!, assignmentBody, "student")).status).toBe(403);
    }
  });

  it("creates a complete assignment using the teacher from the session", async () => {
    const f = fixture();
    const row = await f.create();
    expect(row.teacherId).toBe(teacher.id);
    expect(row.testCases).toHaveLength(2);
    expect(row.rubric).toHaveLength(2);
    expect(f.records.size).toBe(1);
  });

  it("lists summaries and scopes teacher lists to their own assignments", async () => {
    const f = fixture();
    await f.create();
    const res = await f.request("GET");
    expect(await res.json()).toMatchObject({ items: [{ code: "BT01" }], limit: 20, offset: 0 });
    const other = await f.request("GET", "", undefined, "other");
    expect(await other.json()).toMatchObject({ items: [] });
    const students = await (await f.request("GET", "", undefined, "student")).json();
    expect(students.items).toHaveLength(1);
    expect(students.items[0]).not.toHaveProperty("testCases");
  });

  it("hides private tests from students, including their input and expected output", async () => {
    const f = fixture();
    const row = await f.create();
    const res = await f.request("GET", `/${row.id}`, undefined, "student");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.testCases).toEqual([assignmentBody.testCases[0]]);
    expect(body.hiddenTestCount).toBe(1);
    expect(JSON.stringify(body)).not.toContain("348513");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("prevents another teacher reading, updating or deleting a teacher's assignment", async () => {
    const f = fixture();
    const row = await f.create();
    for (const method of ["GET", "PATCH", "DELETE"]) {
      expect((await f.request(method, `/${row.id}`, method === "PATCH" ? { title: "Stolen" } : undefined, "other")).status).toBe(403);
    }
    expect(f.records.get(row.id)?.title).toBe(assignmentBody.title);
  });

  it("patches only supplied fields and replaces test cases when explicitly sent", async () => {
    const f = fixture();
    const row = await f.create();
    const res = await f.request("PATCH", `/${row.id}`, { title: "Tên mới", testCases: [assignmentBody.testCases[0]] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: "Tên mới", code: "BT01", testCases: [assignmentBody.testCases[0]], rubric: assignmentBody.rubric });
  });

  it("deletes an owned assignment and returns 404 on subsequent access", async () => {
    const f = fixture();
    const row = await f.create();
    const res = await f.request("DELETE", `/${row.id}`);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect((await f.request("GET", `/${row.id}`)).status).toBe(404);
  });

  it.each([
    { ...assignmentBody, teacherId: otherTeacher.id },
    { ...assignmentBody, testCases: [] },
    { ...assignmentBody, languages: ["javascript"] },
    { ...assignmentBody, memoryLimitMb: 0 },
    { ...assignmentBody, deadlineAt: "not-a-date" },
    { ...assignmentBody, rubric: [{ ...assignmentBody.rubric[0], maxPoints: 11 }] },
    { ...assignmentBody, rubric: [{ ...assignmentBody.rubric[0], maxPoints: 10, levels: [{ points: 11, description: "Invalid" }] }] },
    { ...assignmentBody, rubric: [assignmentBody.rubric[0], assignmentBody.rubric[0]] },
    { ...assignmentBody, starterCode: { java: "private" } },
    { ...assignmentBody, languages: ["cpp"], starterCode: { python: "pass" } },
  ])("rejects invalid assignment input %# without persisting it", async (body) => {
    const f = fixture();
    expect((await f.request("POST", "", body)).status).toBe(400);
    expect(f.records.size).toBe(0);
  });

  it("rejects invalid pagination, ids, empty patches and malformed JSON", async () => {
    const f = fixture();
    expect((await f.request("GET", "?limit=1000")).status).toBe(400);
    expect((await f.request("GET", "/bad-id")).status).toBe(400);
    const row = await f.create();
    expect((await f.request("PATCH", `/${row.id}`, {})).status).toBe(400);
    expect((await f.app.request("/api/assignments", { method: "POST", headers: { Cookie: "assessment_session=teacher", "Content-Type": "application/json" }, body: "{" })).status).toBe(400);
  });

  it("does not accept a patch whose combination with saved starter code is invalid", async () => {
    const f = fixture();
    const row = await f.create();
    expect((await f.request("PATCH", `/${row.id}`, { languages: ["python"] })).status).toBe(400);
  });

  it("maps duplicate assignment codes to a conflict", async () => {
    const f = fixture();
    vi.spyOn(f.repo, "create").mockRejectedValueOnce({ cause: { code: "23505", constraint_name: "assignments_teacher_code_unique" } });
    const res = await f.request("POST", "", assignmentBody);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "assignment_code_exists" });
  });

  it("retains cross-origin protection on assignment mutations", async () => {
    const f = fixture();
    expect((await f.request("POST", "", assignmentBody, "teacher", { Origin: "https://attacker.example" })).status).toBe(403);
    expect(f.records.size).toBe(0);
  });
});
