import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessmentConfig } from '../../src/workers/assessment-config.js';
import { digest } from '../../src/integrations/shared/internal-http.js';

const url = 'http://127.0.0.1:8053';
const env = { APP_PROFILE: 'synthetic', WORKER_AI_PROVIDER: 'GEMINI', AI_HARNESS_URL: url };

test('Judge SANDBOX still defaults to Mock AI without provider selection', () => {
  const c = assessmentConfig({ WORKER_MODE: 'SANDBOX', AI_MOCK_URL: url });
  assert.equal(c.profile.provider, 'MOCK');
  assert.equal(c.grant.cost_micro_usd, null);
  assert.equal(c.profile.model_id, 'synthetic-only');
});

test('Gemini is explicitly selected, local, zero cost and changes both bindings', () => {
  const c = assessmentConfig(env);
  const mock = assessmentConfig({ AI_MOCK_URL: url });
  assert.equal(c.url, url);
  assert.equal(c.profile.provider, 'GEMINI');
  assert.equal(c.profile.model_id, 'gemini-3.1-flash-lite');
  assert.equal(c.profile.price_schedule_sha256, null);
  assert.equal(c.grant.cost_micro_usd, '0');
  assert.notEqual(digest(c.profile), digest(mock.profile));
  assert.notEqual(digest(c.grant), digest(mock.grant));
});

test('invalid provider, non-synthetic, ambiguous or remote settings fail closed', () => {
  for (const bad of [
    { ...env, WORKER_AI_PROVIDER: 'gemini' }, { ...env, WORKER_AI_PROVIDER: '' },
    { ...env, APP_PROFILE: 'real' }, { ...env, AI_HARNESS_URL: undefined, AI_MOCK_URL: url },
    { ...env, AI_HARNESS_URL: 'http://example.org:8053' }, { ...env, AI_MOCK_URL: url },
    { ...env, GEMINI_API_KEY: 'synthetic' }, { ...env, GEMINI_VERIFY_TOKEN: 'synthetic' },
    { AI_HARNESS_URL: url, AI_MOCK_URL: url }
  ]) assert.throws(() => assessmentConfig(bad));
});
