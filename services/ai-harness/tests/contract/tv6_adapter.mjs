// Run from the approved TV6 backend checkout. No queue, database or provider credentials.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const integration = file => import(pathToFileURL(resolve("src/integrations", file)).href);
const { AiHarnessAdapter } = await integration("ai-harness/ai-harness-adapter.ts");
const { digest } = await integration("shared/internal-http.ts");

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const { port, apiKey, request, scenario } = JSON.parse(raw);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const { assessmentConfig } = await integration("../workers/assessment-config.ts");
const config = assessmentConfig({
  APP_PROFILE: "synthetic", WORKER_AI_PROVIDER: "GEMINI", AI_HARNESS_URL: "http://127.0.0.1:" + port
});
request.snapshot.model_profile = config.profile;
request.snapshot.profile_sha256 = digest(config.profile);
request.binding.profile_sha256 = request.snapshot.profile_sha256;
request.binding.snapshot_sha256 = digest(request.snapshot);
request.budget_reservation.binding = { ...request.binding };
request.budget_reservation.granted = config.grant;
const adapter = new AiHarnessAdapter({ baseUrl: config.url, apiKey });
const ready = await adapter.ready();
assert.equal(ready.httpStatus, 200);
assert.equal(ready.service_instance_id, request.binding.service_instance_id);
assert.equal(ready.deployment_epoch, request.binding.deployment_epoch);
assert.equal(digest(request.snapshot.model_profile), request.binding.profile_sha256);
assert.equal(digest(request.snapshot), request.binding.snapshot_sha256);

if (scenario === "viva-quota") {
  await assert.rejects(adapter.assess(request), {
    status: 503, code: "GEMINI_QUOTA_EXCEEDED", requestId: request.request_id
  });
} else {
  assert.equal(scenario, "ok");
  const { data, requestId } = await adapter.assess(request);
  assert.equal(requestId, request.request_id);
  assert.equal(data.assessment.total_score, "5.50");
  assert.equal(data.assessment.viva_questions.length, 2);
  assert.equal(data.validation.tool_coverage, 3);
  const hashes = Object.fromEntries(data.validation.tool_trace.map(t => [t.tool_name, t.result_sha256]));
  for (const field of ["sandbox_evidence", "static_evidence", "similarity_evidence"]) {
    assert.equal(hashes["get_" + field], digest(request.snapshot[field]));
  }
}
await assert.rejects(adapter.assess(request), { status: 409, code: "RESERVATION_REPLAY" });
console.log("TV6 | simulated Gemini HTTP |", scenario, "| replay 409");
