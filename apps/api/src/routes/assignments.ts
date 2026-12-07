import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { assignmentIdSchema, assignmentInputSchema, assignmentListQuerySchema, assignmentPatchSchema } from "@assessment/shared";
import { requireRole, requireUser } from "../auth/session.js";
import { AssignmentError, type AssignmentService } from "../services/assignments.js";
import type { AppEnv } from "../types.js";

export function createAssignmentRoutes(service: AssignmentService) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); });
  app.use("*", requireUser);
  app.use("*", bodyLimit({ maxSize: 8 * 1024 * 1024, onError: (c) => c.json({ error: "payload_too_large" }, 413) }));
  app.onError((error, c) => {
    if (error instanceof AssignmentError) return c.json({ error: error.code }, error.status);
    if (error instanceof z.ZodError) return c.json({ error: "invalid_input", issues: error.issues.map((issue) => ({ path: issue.path, message: issue.message })) }, 400);
    if (error instanceof SyntaxError) return c.json({ error: "invalid_json" }, 400);
    throw error;
  });

  app.post("/", requireRole("teacher"), async (c) => {
    const input = assignmentInputSchema.parse(await c.req.json());
    const row = await service.create(c.var.user!, input);
    c.header("Location", `/api/assignments/${row.id}`);
    return c.json(row, 201);
  });
  app.get("/", async (c) => {
    const { limit, offset } = assignmentListQuerySchema.parse(c.req.query());
    return c.json(await service.list(c.var.user!, limit, offset));
  });
  app.get("/:id", async (c) => {
    const id = assignmentIdSchema.parse(c.req.param("id"));
    return c.json(await service.detail(c.var.user!, id));
  });
  app.patch("/:id", requireRole("teacher"), async (c) => {
    const id = assignmentIdSchema.parse(c.req.param("id"));
    const patch = assignmentPatchSchema.parse(await c.req.json());
    return c.json(await service.update(c.var.user!, id, patch));
  });
  app.delete("/:id", requireRole("teacher"), async (c) => {
    const id = assignmentIdSchema.parse(c.req.param("id"));
    await service.delete(c.var.user!, id);
    return c.body(null, 204);
  });
  return app;
}
