import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from './gemini105.mjs'

const config = JSON.stringify({
  project: '123456789012',
  keyId: '12345678-1234-1234-1234-123456789abc',
  token: 'offline-token',
})
const sample = { input: '5\n', expected_output: '120\n', visibility: 'PUBLIC' }
const problem = 'Synthetic: factorial'
const replies = (out, billing = false) => {
  let calls = 0
  return async (url, init) => {
    assert.equal(init.redirect, 'error')
    if (calls++ === 0) return Response.json({ billingEnabled: billing })
    if (calls === 2) return Response.json({ keyString: 'synthetic-test-key' })
    assert.equal(init.headers['x-goog-api-key'], 'synthetic-test-key')
    assert.equal(init.body.includes('offline-token'), false)
    assert.equal(init.body.includes(problem), true)
    return out
  }
}
const output = (rows) =>
  Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(rows) }] } }],
  })
const rejects = async (p, code) =>
  assert.rejects(p, (asyncError) => asyncError instanceof Response && asyncError.status === code)
test('Gemini 105: disabled, linked billing, unavailable verifier, quota and malformed reply fail closed', async () => {
  await rejects(
    generate('', problem, 2, () => assert.fail()),
    503,
  )
  await rejects(generate(config, problem, 2, replies(null, true)), 503)
  await rejects(
    generate(config, problem, 2, async () => new Response('', { status: 403 })),
    503,
  )
  await rejects(generate(config, problem, 2, replies(new Response('', { status: 429 }))), 429)
  await rejects(
    generate(config, problem, 2, replies(output([{ ...sample, visibility: 'INVALID' }]))),
    502,
  )
})
test('Gemini 105: JSON candidates are untrusted and normalized', async () => {
  assert.deepEqual(await generate(config, problem, 2, replies(output([sample]))), [sample])
  await rejects(generate(config, problem, 2, replies(output([{ ...sample, verified: true }]))), 502)
})
