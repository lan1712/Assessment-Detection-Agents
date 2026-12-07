import { z } from "zod";

export const assignmentLanguageSchema = z.enum(["cpp", "python"]);
export type AssignmentLanguage = z.infer<typeof assignmentLanguageSchema>;

export const assignmentTestCaseSchema = z.strictObject({
  input: z.string().max(100_000),
  expectedOutput: z.string().max(100_000),
  isSample: z.boolean(),
  weight: z.number().positive().max(100),
});
export const rubricLevelSchema = z.strictObject({
  points: z.number().min(0).max(10),
  description: z.string().trim().min(1).max(2000),
});
export const rubricCriterionSchema = z.strictObject({
  key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,49}$/),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  maxPoints: z.number().positive().max(10),
  evaluationMethod: z.enum(["sandbox", "code_analysis"]),
  levels: z.array(rubricLevelSchema).max(20),
});
const assignmentFields = z.strictObject({
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9_-]+$/),
  title: z.string().trim().min(1).max(200),
  statementMd: z.string().trim().min(1).max(100_000),
  languages: z.array(assignmentLanguageSchema).min(1).max(2),
  starterCode: z.partialRecord(assignmentLanguageSchema, z.string().max(100_000)),
  deadlineAt: z.iso.datetime({ offset: true }).nullable(),
  timeLimitMs: z.number().int().min(100).max(30_000),
  memoryLimitMb: z.number().int().min(16).max(512),
  testCases: z.array(assignmentTestCaseSchema).min(1).max(32),
  rubric: z.array(rubricCriterionSchema).min(1).max(10),
});

// Dùng chung cho request, service và kiểm tra dữ liệu sau khi ghép PATCH.
export const assignmentInputSchema = assignmentFields.extend({
  starterCode: assignmentFields.shape.starterCode.default({}),
  deadlineAt: assignmentFields.shape.deadlineAt.default(null),
  timeLimitMs: assignmentFields.shape.timeLimitMs.default(2000),
  memoryLimitMb: assignmentFields.shape.memoryLimitMb.default(128),
}).superRefine((value, ctx) => {
  if (new Set(value.languages).size !== value.languages.length) {
    ctx.addIssue({ code: "custom", path: ["languages"], message: "Ngôn ngữ không được trùng." });
  }
  for (const language of Object.keys(value.starterCode)) {
    if (!value.languages.includes(language as AssignmentLanguage)) {
      ctx.addIssue({ code: "custom", path: ["starterCode", language], message: "Code khung phải thuộc ngôn ngữ được phép." });
    }
  }
  if (Math.abs(value.rubric.reduce((sum, item) => sum + item.maxPoints, 0) - 10) > 1e-8) {
    ctx.addIssue({ code: "custom", path: ["rubric"], message: "Tổng điểm tối đa của rubric phải bằng 10." });
  }
  const keys = new Set<string>();
  value.rubric.forEach((item, index) => {
    if (keys.has(item.key)) ctx.addIssue({ code: "custom", path: ["rubric", index, "key"], message: "Mã tiêu chí không được trùng." });
    keys.add(item.key);
    item.levels.forEach((level, levelIndex) => {
      if (level.points > item.maxPoints) ctx.addIssue({ code: "custom", path: ["rubric", index, "levels", levelIndex, "points"], message: "Mức điểm vượt điểm tối đa của tiêu chí." });
    });
  });
});
export const assignmentPatchSchema = assignmentFields.partial().refine((value) => Object.keys(value).length > 0, "Phải gửi ít nhất một trường cần sửa.");
export const assignmentListQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export const assignmentIdSchema = z.uuid();
export type AssignmentInput = z.infer<typeof assignmentInputSchema>;
export type AssignmentPatch = z.infer<typeof assignmentPatchSchema>;
export type AssignmentDetail = AssignmentInput & {
  id: string; teacherId: string; createdAt: string; updatedAt: string;
};
export type AssignmentSummary = Pick<AssignmentDetail, "id" | "teacherId" | "code" | "title" | "languages" | "deadlineAt" | "createdAt" | "updatedAt">;

export function assignmentSummary(value: AssignmentSummary): AssignmentSummary {
  return { id: value.id, teacherId: value.teacherId, code: value.code, title: value.title,
    languages: value.languages, deadlineAt: value.deadlineAt, createdAt: value.createdAt, updatedAt: value.updatedAt };
}

export function assignmentInput(value: AssignmentDetail): AssignmentInput {
  return { code: value.code, title: value.title, statementMd: value.statementMd, languages: value.languages,
    starterCode: value.starterCode, deadlineAt: value.deadlineAt, timeLimitMs: value.timeLimitMs,
    memoryLimitMb: value.memoryLimitMb, testCases: value.testCases, rubric: value.rubric };
}
