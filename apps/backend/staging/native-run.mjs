import { check, fields, id, json } from './core.mjs'
import { variant } from './simulation.mjs'

const runLifetime = 900
const runsPerMinute = 6
const failures = new Set(['COMPILE_ERROR', 'RUNTIME_ERROR', 'TIME_LIMIT', 'RESOURCE_LIMIT'])
const unknown = { status: 'FAILED', error_code: 'RUN_OUTCOME_UNKNOWN' }
const unavailable = { status: 'FAILED', error_code: 'JUDGE_UNAVAILABLE' }

async function requestJudge(judge, runId, body) {
  const method = body ? 'POST' : 'GET'
  const url = 'http://judge.internal/internal/v1/runs' + (body ? '' : '/' + runId)
  const headers = { 'X-Internal-API-Key': judge.key, 'X-Request-ID': id() }
  if (body) headers['Content-Type'] = 'application/json'
  let response, result
  try {
    response = await judge.service.fetch(url, {
      method,
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(body ? 15000 : 5000),
    })
    console.info('JUDGE_RUN', {
      runId,
      requestId: headers['X-Request-ID'],
      method,
      status: response.status,
    })
    result = await response.json()
  } catch {
    // The POST might have reached the sandbox. Only look up its original ID.
    return body ? requestJudge(judge, runId) : unknown
  }
  if (response.status === 503 && result?.error === 'EXECUTION_DISABLED')
    return { status: 'FAILED', error_code: 'EXECUTION_DISABLED' }
  if (!response.ok) return body ? unavailable : unknown
  if (result?.run_id !== runId || result.mode !== 'RUN_CODE') return unknown
  if (result.status === 'PROCESSING' && [200, 202].includes(response.status))
    return { status: 'PROCESSING' }
  if (response.status !== 200) return unknown
  if (result.status === 'FAILED' && failures.has(result.error_code))
    return { status: 'FAILED', error_code: result.error_code }
  if (
    result.status === 'DONE' &&
    typeof result.output === 'string' &&
    new TextEncoder().encode(result.output).length <= 65536
  )
    return { status: 'DONE', output: result.output }
  return unknown
}

async function finish(ctx, runId, result) {
  if (result.status === 'PROCESSING') return
  // A failed run stores only a public error code in the existing result column.
  await ctx
    .q(
      "UPDATE runs SET state=?,output=? WHERE id=? AND student_id=? AND state='PROCESSING'",
      result.status,
      result.output ?? result.error_code,
      runId,
      ctx.user.id,
    )
    .run()
}

export async function startRun(ctx, delivery) {
  const { body, judge, user, q, one } = ctx
  fields(body, 'language source_code mode input')
  check(
    variant(delivery.statement, body.language, body.source_code) >= 0,
    'SYNTHETIC_SAMPLE_REQUIRED',
    422,
  )
  check(
    typeof body.input === 'string' &&
      body.input.length <= 64 &&
      /^-?\d{1,4}[ \t]+-?\d{1,4}$/.test(body.input.trim()) &&
      body.input
        .trim()
        .split(/\s+/)
        .every((n) => Math.abs(Number(n)) <= 1000),
  )
  check(judge?.service && judge.key, 'JUDGE_UNAVAILABLE', 503)
  const runId = id()
  const recent =
    "SELECT count(*) AS n FROM runs WHERE student_id=? AND mode='RUN_CODE' AND expires_at>unixepoch()+?"
  check((await one(recent, user.id, runLifetime - 60)).n < runsPerMinute, 'LIMIT_REACHED', 429)
  // Reserve the ID and idempotency record atomically before any external work.
  const insert = q(
    'INSERT INTO runs(id,delivery_id,student_id,revision_id,language,mode,input,expires_at,state) ' +
      "SELECT ?,id,?,revision_id,?,'RUN_CODE',?,unixepoch()+?,'PROCESSING' FROM deliveries " +
      "WHERE id=? AND status='OPEN' AND deadline_at>unixepoch() AND (" +
      recent +
      ')<?',
    runId,
    user.id,
    body.language,
    body.input,
    runLifetime,
    delivery.id,
    user.id,
    runLifetime - 60,
    runsPerMinute,
  )
  const receipt = await ctx.save([insert], { run_id: runId }, 202, runId)
  if ((await receipt.clone().json()).run_id !== runId) return receipt
  const result = await requestJudge(judge, runId, JSON.stringify({ ...body, run_id: runId }))
  await finish(ctx, runId, result)
  return receipt
}

export async function readRun(ctx, run) {
  if (run.state === 'PROCESSING') {
    // Allow the reserving request to reach Judge before a concurrent replay polls it.
    if (run.expires_at > run.checked_at + runLifetime - 2) return json({ status: 'PROCESSING' })
    check(ctx.judge?.service && ctx.judge.key, 'JUDGE_UNAVAILABLE', 503)
    const result = await requestJudge(ctx.judge, run.id)
    // An early lookup may race a POST still waiting for the sandbox.
    if (result === unknown && run.expires_at > run.checked_at + runLifetime - 20)
      return json({ status: 'PROCESSING' })
    await finish(ctx, run.id, result)
    const current = await ctx.one(
      'SELECT state,output FROM runs WHERE id=? AND student_id=?',
      run.id,
      ctx.user.id,
    )
    check(current, 'NOT_FOUND', 404)
    run = current
    if (run.state === 'PROCESSING') return json({ status: 'PROCESSING' })
  }
  if (run.state === 'FAILED') return json({ status: 'FAILED', error_code: run.output })
  return json({ status: 'DONE', output: run.output })
}
