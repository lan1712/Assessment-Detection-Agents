import { describe, expect, it, vi } from "vitest";
import workerEntry from "../src/worker.js";

const database = vi.hoisted(() => ({
  db: { execute: vi.fn(async () => {}) },
  close: vi.fn(async () => {}),
}));
vi.mock("../src/db/client.js", () => ({ createDatabase: vi.fn(() => database) }));
import { createDatabase } from "../src/db/client.js";

const env = {
  NODE_ENV: "production", APP_URL: "https://assessment.example",
  HYPERDRIVE: { connectionString: "postgres://test:test@localhost/test" },
};
const worker = workerEntry;

describe("Cloudflare Worker", () => {
  it("serves the API using runtime bindings and closes the request database", async () => {
    const pending: Promise<unknown>[] = [];
    const response = await worker.fetch(new Request("https://assessment.example/api/health"), env, { waitUntil: (p) => { pending.push(p); } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(createDatabase).toHaveBeenCalledWith(env.HYPERDRIVE.connectionString, 5);
    await Promise.all(pending);
    expect(database.close).toHaveBeenCalled();
  });

  it("keeps session protection on the Worker entry point", async () => {
    const response = await worker.fetch(new Request("https://assessment.example/api/auth/me"), env, { waitUntil: () => {} });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthenticated" });
    const assignments = await worker.fetch(new Request("https://assessment.example/api/assignments"), env, { waitUntil: () => {} });
    expect(assignments.status).toBe(401);
    expect(await assignments.json()).toEqual({ error: "unauthenticated" });
  });

  it("rejects an insecure production origin before connecting to the database", async () => {
    vi.mocked(createDatabase).mockClear();
    await expect(worker.fetch(new Request("http://assessment.example/"), { ...env, APP_URL: "http://assessment.example" }, { waitUntil: () => {} })).rejects.toThrow();
    expect(createDatabase).not.toHaveBeenCalled();
  });
});
