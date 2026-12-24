import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => vite.close())
const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
const { loadSubmission } = await vite.ssrLoadModule('/src/features/student/submissions/loadSubmission.ts')

const signal = new AbortController().signal
const row = { id: 'a', status: 'OPEN' }
const receipt = { submission_id: 's', language: 'cpp', accepted_at: '2026-12-24T09:15:00Z' }
const problem = { title: 'Sum' }
const api = {
  myDeliveries: async () => [row],
  openAssignment: async () => problem,
  mySubmission: async () => { throw new ApiError('', 404, 'NO_SUBMISSION') },
}

test('F5 recovers the failed read only, without replaying submission or membership checks', async () => {
  const calls = []
  const client = {
    myDeliveries: async () => { calls.push('list'); return [row] },
    openAssignment: async () => {
      calls.push('problem')
      if (calls.length === 2) throw new TypeError('Connection failed')
      return problem
    },
    mySubmission: async () => { calls.push('result'); return receipt },
  }
  assert.deepEqual(await loadSubmission(client, row.id, signal), { row, problem, submitted: true, receipt })
  assert.deepEqual(calls, ['list', 'problem', 'problem', 'result'])
})

test('only NO_SUBMISSION unlocks a new submission', async () => {
  for (const [status, code] of [[404, 'NOT_FOUND'], [404, undefined], [405, 'METHOD_NOT_ALLOWED'], [409, 'NOT_OPEN'], [401, 'UNAUTHENTICATED'], [403, 'FORBIDDEN']]) {
    const error = new ApiError('', status, code)
    await assert.rejects(loadSubmission({ ...api, mySubmission: async () => { throw error } }, row.id, signal), e => e === error)
  }
})

test('F5 limits transient failures to two attempts and never retries access or contract errors', async () => {
  for (const [error, expected] of [
    [new ApiError('', 503), 2], [new ApiError('', 503, 'BUSY', 3000), 1],
    [new ApiError('', 502, 'INVALID_RESPONSE'), 1], [new ApiError('', 429), 1],
    [new ApiError('', 403), 1], [new ApiError('', 401), 1],
  ]) {
    let calls = 0
    const myDeliveries = async () => { calls++; throw error }
    await assert.rejects(loadSubmission({ ...api, myDeliveries }, row.id, signal), e => e === error)
    assert.equal(calls, expected)
  }
})

test('F5 does not open the editor when status is uncertain or access is lost', async () => {
  let calls = 0
  const mySubmission = async () => { calls++; throw new ApiError('', 503) }
  assert.equal((await loadSubmission({ ...api, mySubmission }, row.id, signal)).submitted, undefined)
  assert.equal(calls, 1)
  await assert.rejects(loadSubmission(api, 'other', signal), { status: 403 })
  assert.equal((await loadSubmission(api, row.id, signal)).submitted, false)
})

test('unsupported and malformed receipt responses keep the draft read-only without retrying', async () => {
  for (const error of [new ApiError('', 501), new ApiError('', 502, 'INVALID_RESPONSE')]) {
    let calls = 0
    const mySubmission = async () => { calls++; throw error }
    const result = await loadSubmission({ ...api, mySubmission }, row.id, signal)
    assert.equal(result.submitted, undefined)
    assert.equal(result.receipt, undefined)
    assert.ok(result.warning)
    assert.equal(calls, 1)
  }
})

test('leaving during backoff cancels the retry', async () => {
  const controller = new AbortController()
  let calls = 0
  const myDeliveries = async () => { calls++; throw new ApiError('', 502) }
  const loading = loadSubmission({ ...api, myDeliveries }, row.id, controller.signal)
  setTimeout(() => controller.abort(), 10)
  await assert.rejects(loading, { name: 'AbortError' })
  assert.equal(calls, 1)
})

test('readback failures never claim that a receipt or revision was deleted', async () => {
  const { readbackError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
  for (const status of [403, 404, 405, 501]) {
    const error = new ApiError('private trace', status, 'NOT_FOUND')
    assert.match(readbackError(error, 'receipt'), /receipt/i)
    assert.match(readbackError(error, 'revision'), /revision/i)
    assert.doesNotMatch(readbackError(error, 'receipt'), /private trace|not submitted/i)
  }
  for (const code of ['IMMUTABLE', 'STALE_PREVIEW'])
    assert.match(readbackError(new ApiError('', 409, code), 'revision'), /revision could not be opened/i)
  assert.match(readbackError(new ApiError('', 401), 'receipt'), /Sign in/)
  assert.match(readbackError(new ApiError('', 409, 'NOT_OPEN'), 'receipt'), /not open/)
  assert.match(readbackError(new TypeError(), 'receipt'), /connection/)
})
