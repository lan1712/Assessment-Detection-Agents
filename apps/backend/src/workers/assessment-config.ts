import { digest } from '../integrations/shared/internal-http.js';
import { ensure, serviceOrigin } from '../processing/policy.js';

// Select once per process. Judge mode does not select the AI provider.
export function assessmentConfig(env: NodeJS.ProcessEnv) {
  const provider = env.WORKER_AI_PROVIDER ?? 'MOCK';
  ensure(provider === 'MOCK' || provider === 'GEMINI', 'INVALID_AI_PROVIDER');
  const gemini = provider === 'GEMINI';
  ensure(!env.GEMINI_API_KEY && !env.GEMINI_VERIFY_TOKEN, 'AI_SECRETS_BELONG_TO_HARNESS');
  ensure(!gemini || env.APP_PROFILE === 'synthetic', 'SYNTHETIC_ONLY');
  ensure(!(gemini ? env.AI_MOCK_URL : env.AI_HARNESS_URL), 'AMBIGUOUS_AI_URL');
  const endpoint = gemini ? env.AI_HARNESS_URL : env.AI_MOCK_URL;
  ensure(endpoint, 'AI_URL_REQUIRED');
  const url = serviceOrigin(endpoint, true);
  const profile = {
    provider,
    model_id: gemini ? 'gemini-3.1-flash-lite' : 'synthetic-only',
    sdk_version: gemini ? 'gemini-rest-v1beta' : 'mock-v1',
    renderer_version: 'v3',
    tool_version: 'v1',
    validator_version: 'v1',
    price_schedule_sha256: null,
    policy_sha256: digest(gemini ? 'gemini-synthetic-free-v1' : 'synthetic-only'),
    parameters: { temperature: null, top_p: null, seed: null, max_output_tokens: 4000 }
  };
  const grant = {
    llm_calls: 10,
    input_tokens: 20000,
    output_tokens: 10000,
    repair_rounds: 2,
    cost_micro_usd: gemini ? '0' : null
  };
  return { url, profile, grant };
}

export type AssessmentConfig = ReturnType<typeof assessmentConfig>;
