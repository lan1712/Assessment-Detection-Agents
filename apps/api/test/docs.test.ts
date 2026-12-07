import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/config.js";

function fixture() {
  const app = createApp({
    config: parseConfig({ DATABASE_URL: "postgres://test:test@localhost/test" }),
    auth: { signIn: vi.fn(), logout: vi.fn(), userForSession: vi.fn() },
    google: null,
    checkDatabase: vi.fn(),
    assignmentRepository: { create: vi.fn(), find: vi.fn(), list: vi.fn(), update: vi.fn(), delete: vi.fn() },
  });
  return app;
}

describe("API documentation", () => {
  it("publishes all API operations and cookie authentication without requiring a session", async () => {
    const app = fixture();
    const response = await app.request("/api/openapi.json");
    expect(response.status).toBe(200);
    const doc = await response.json();
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.servers).toEqual([{ url: "/" }]);
    const operations = Object.entries(doc.paths).flatMap(([path, methods]) =>
      Object.keys(methods as object).map((method) => `${method.toUpperCase()} ${path}`));
    expect(operations.sort()).toEqual([
      "GET /api/auth/google", "GET /api/auth/google/callback", "GET /api/auth/me",
      "GET /api/health", "GET /api/ready", "POST /api/auth/logout",
      "POST /api/assignments", "GET /api/assignments", "GET /api/assignments/{id}",
      "PATCH /api/assignments/{id}", "DELETE /api/assignments/{id}",
    ].sort());
    expect(doc.components.securitySchemes.sessionCookie).toEqual({
      type: "apiKey", in: "cookie", name: "assessment_session",
      description: expect.any(String),
    });
    expect(doc.paths["/api/auth/me"].get.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/auth/logout"].post.responses["403"]).toBeDefined();
    expect(doc.paths["/api/auth/google/callback"].get.responses["400"].content["application/json"].schema.properties.error.enum)
      .toEqual(["invalid_oauth_state", "oauth_denied", "missing_oauth_code"]);
    expect(doc.components.schemas.User.required).toEqual(["id", "email", "name", "avatarUrl", "role"]);
    expect(doc.paths["/api/assignments"].post.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/assignments"].post.responses["201"]).toBeDefined();
    expect(doc.paths["/api/assignments/{id}"].delete.responses["204"]).not.toHaveProperty("content");
    expect(doc.components.schemas.AssignmentCreate.required).toContain("rubric");
  });

  it("serves Swagger UI pointing to the same-origin spec with cookie requests and no external validator", async () => {
    const response = await fixture().request("/api/docs");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("SwaggerUIBundle");
    expect(html).toContain("/api/openapi.json");
    expect(html).toMatch(/withCredentials:\s*true/);
    expect(html).toMatch(/validatorUrl:\s*""/);
  });
});
