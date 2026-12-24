import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { Response } = createRequire(import.meta.url)('miniflare')

// Deliberately fail one public case so a fabricated all-pass response fails the test.
export const judgeFixture = {
  compatibilityFlags: ['fetch_redirect_error'],
  bindings: { JUDGE_API_KEY: 'local-fixture' },
  serviceBindings: {
    JUDGE_PRIVATE: async (request) => {
      assert.equal(request.headers.get('X-Internal-API-Key'), 'local-fixture')
      const { run_id, mode, test_cases } = await request.json()
      assert.equal(mode, 'RUN_TEST')
      assert.equal(test_cases.length, 2)
      return Response.json({
        run_id, mode, status: 'DONE', passed: 1, total: 2,
        test_results: test_cases.map(({ test_case_id }, i) => ({ test_case_id, verdict: i ? 'WA' : 'AC' })),
      })
    },
  },
}
