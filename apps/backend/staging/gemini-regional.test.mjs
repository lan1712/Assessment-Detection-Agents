import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from './gemini105.mjs'
import worker from './regional-worker.mjs'

test('regional binding gets only the statement and count, validates proposals', async () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({
    input: String(i), expected_output: '0', visibility: 'PUBLIC',
  }))
  const service = {
    async fetch(url, init) {
      assert.equal(new URL(url).pathname, '/internal/test-drafts')
      assert.deepEqual(JSON.parse(init.body), { statement: 'synthetic', count: 4 })
      return Response.json(rows)
    },
  }
  assert.deepEqual(await generate(service, 'synthetic', 4), rows)
  rows[0].verified = true
  await assert.rejects(generate(service, 'synthetic', 4), e => e.status === 502)
})

test('private service rejects an invalid count before calling Gemini', async () => {
  const request = new Request('https://gemini.internal/internal/test-drafts', {
    method: 'POST', body: JSON.stringify({ statement: 'synthetic', count: 11 }),
  })
  assert.equal((await worker.fetch(request, {})).status, 400)
})
