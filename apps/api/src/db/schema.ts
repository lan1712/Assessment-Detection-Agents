import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { AssignmentInput } from "@assessment/shared";

export const roleEnum = pgEnum("role", ["teacher", "student"]);
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  googleId: text("google_id").notNull().unique(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  avatarUrl: text("avatar_url"),
  role: roleEnum("role").notNull().default("student"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // SHA-256 of the opaque cookie token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Một bài tập thuộc một giáo viên; dữ liệu con được lưu trong hai bảng bên dưới.
export const assignments = pgTable("assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  teacherId: uuid("teacher_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  code: text("code").notNull(),
  title: text("title").notNull(),
  statementMd: text("statement_md").notNull(),
  languages: text("languages").array().$type<AssignmentInput["languages"]>().notNull(),
  starterCode: jsonb("starter_code").$type<AssignmentInput["starterCode"]>().notNull().default({}),
  deadlineAt: timestamp("deadline_at", { withTimezone: true }),
  timeLimitMs: integer("time_limit_ms").notNull().default(2000),
  memoryLimitMb: integer("memory_limit_mb").notNull().default(128),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("assignments_teacher_code_unique").on(table.teacherId, table.code),
  index("assignments_created_at_idx").on(table.createdAt, table.id),
  check("assignments_time_limit_check", sql`${table.timeLimitMs} BETWEEN 100 AND 30000`),
  check("assignments_memory_limit_check", sql`${table.memoryLimitMb} BETWEEN 16 AND 512`),
]);

export const assignmentTestCases = pgTable("assignment_test_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  assignmentId: uuid("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  input: text("input").notNull(),
  expectedOutput: text("expected_output").notNull(),
  isSample: boolean("is_sample").notNull(),
  weight: doublePrecision("weight").notNull(),
}, (table) => [
  uniqueIndex("assignment_test_cases_position_unique").on(table.assignmentId, table.position),
  check("assignment_test_cases_weight_check", sql`${table.weight} > 0 AND ${table.weight} <= 100`),
]);

export const assignmentRubricCriteria = pgTable("assignment_rubric_criteria", {
  id: uuid("id").primaryKey().defaultRandom(),
  assignmentId: uuid("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  maxPoints: doublePrecision("max_points").notNull(),
  evaluationMethod: text("evaluation_method").$type<"sandbox" | "code_analysis">().notNull(),
  levels: jsonb("levels").$type<AssignmentInput["rubric"][number]["levels"]>().notNull(),
}, (table) => [
  uniqueIndex("assignment_rubric_key_unique").on(table.assignmentId, table.key),
  uniqueIndex("assignment_rubric_position_unique").on(table.assignmentId, table.position),
  check("assignment_rubric_max_points_check", sql`${table.maxPoints} > 0 AND ${table.maxPoints} <= 10`),
  check("assignment_rubric_method_check", sql`${table.evaluationMethod} IN ('sandbox', 'code_analysis')`),
]);
