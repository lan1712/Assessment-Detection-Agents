// Local synthetic Worker simulation. Only contacts an explicitly selected loopback port.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const port = Number(process.env.AI_HARNESS_TEST_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const base = "http://127.0.0.1:" + port;
const key = process.env.AI_HARNESS_LOCAL_KEY;
assert.ok(key);
const read = name => JSON.parse(readFileSync(name, "utf8").replace(/^\uFEFF/, ""));
const sha = text => createHash("sha256").update(text, "utf8").digest("hex");

// RC2 objects have fixed ASCII keys, decimal strings and safe integer numeric fields.
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort()
      .map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  if (typeof value === "number") assert.ok(Number.isSafeInteger(value));
  return JSON.stringify(value);
}

const headers = { "X-Internal-API-Key": key };
const options = { redirect: "error", signal: AbortSignal.timeout(15000) };
const ready = await fetch(base + "/health/ready", { ...options, headers });
assert.equal(ready.status, 200);
const identity = await ready.json();
assert.equal(identity.status, "ready");
assert.equal(identity.deployment_epoch, process.env.AI_HARNESS_LOCAL_EPOCH);

const vectors = read(process.env.TV3_SNAPSHOT_VECTORS);
const request = vectors.structural.find(c => c.expected_valid &&
  c.schema === "ai_assessment_request.schema.json" && c.payload.mode === "OFFICIAL").payload;
const { snapshot, binding, budget_reservation: reservation } = request;
assert.equal(sha(canonical(snapshot)), binding.snapshot_sha256);
snapshot.prompt_version = "v3";
snapshot.prompt_sha256 = sha(readFileSync(resolve(process.env.TV3_SCHEMA_DIR, "../prompts/v3.effective.md")));
const example = read(new URL("../fixtures/scoring/input.json", import.meta.url));
Object.assign(snapshot, { language: "python", problem_statement: example.problem, source_code: example.source });
for (const item of [snapshot, snapshot.sandbox_evidence, snapshot.static_evidence]) {
  item.source_sha256 = sha(example.source);
}
request.request_id = randomUUID();
Object.assign(binding, {
  job_id: randomUUID(), run_key: randomUUID(), snapshot_sha256: sha(canonical(snapshot)),
  deployment_epoch: identity.deployment_epoch, service_instance_id: identity.service_instance_id
});
Object.assign(reservation, {
  binding, reservation_id: randomUUID(), created_at: new Date().toISOString(),
  deadline_at: new Date(Date.now() + 120000).toISOString()
});
const send = () => fetch(base + "/internal/v1/assess", {
  ...options, method: "POST", body: JSON.stringify(request),
  headers: { ...headers, "X-Request-ID": request.request_id, "Content-Type": "application/json" }
});
const response = await send();
assert.equal(response.headers.get("x-request-id"), request.request_id);
const result = await response.json();
assert.equal(response.status, 200, result.error?.code);
assert.equal(result.success, true);
const { data } = result;
assert.deepEqual(data.binding, binding);
assert.equal(data.reservation_id, reservation.reservation_id);
assert.equal(data.validation.status, "PASSED");
assert.equal(data.validation.tool_coverage, 3);
for (const trace of data.validation.tool_trace) {
  assert.equal(trace.result_sha256, sha(canonical(snapshot[trace.tool_name.slice(4)])));
}
assert.equal(data.assessment.total_score, "5.50");
assert.equal(data.assessment.viva_questions.length, 2);
assert.equal(data.usage.usage_complete, false);
const replay = await send();
assert.equal(replay.status, 409);
assert.equal((await replay.json()).error.code, "RESERVATION_REPLAY");
console.log("MOCK | ready 200 | assess 200 | 3 evidence hashes OK | score 5.50 | 2 Viva | replay 409");
