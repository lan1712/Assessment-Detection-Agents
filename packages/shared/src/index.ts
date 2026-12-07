import { z } from "zod";
export * from "./assignments.ts";

export const roleSchema = z.enum(["teacher", "student"]);
export const userSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  role: roleSchema,
});
export type User = z.infer<typeof userSchema>;
export type Role = z.infer<typeof roleSchema>;
