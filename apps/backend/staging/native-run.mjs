import { check, fields, hash, id, json } from './core.mjs'
import { variant } from './simulation.mjs'

const runLifetime = 900
const runsPerMinute = 6
export const ideOutcomeDelay = 60
const failures = new Set(['COMPILE_ERROR', 'RUNTIME_ERROR', 'TIME_LIMIT', 'RESOURCE_LIMIT'])
const boxStatuses = new Set(['RELEASED', 'BUSY', 'QUARANTINED', 'UNKNOWN'])
const unknown = { status: 'FAILED', error_code: 'RUN_OUTCOME_UNKNOWN' }
const unavailable = { status: 'FAILED', error_code: 'JUDGE_UNAVAILABLE' }

export async function publicCases(all, revisionId) {
  const cases = await all(
    'SELECT t.id test_case_id,t.input,t.expected_output FROM tests t JOIN revisions r ON r.id=t.revision_id ' +
      "WHERE t.revision_id=? AND r.approved_at IS NOT NULL AND t.visibility='PUBLIC' AND t.selected=1 AND t.verified=1 ORDER BY t.ordinal LIMIT 31",
    revisionId,
  )
  check(cases.length > 0 && cases.length <= 30, 'PUBLIC_TESTS_UNAVAILABLE', 409)
  return cases
}

function testSummary(result, cases) {
  if (
    result.total !== cases.length ||
    !Array.isArray(result.test_results) ||
    result.test_results.length !== cases.length
  )
    return unknown
  let passed = 0
  for (const [index, test] of result.test_results.entries()) {
    if (test?.test_case_id !== cases[index].test_case_id || !['AC', 'WA'].includes(test.verdict))
      return unknown
    if (test.verdict === 'AC') passed++
  }
  if (result.passed !== passed) return unknown
  return { status: 'DONE', passed, total: cases.length }
}

function runResult(status, result, cases) {
  if (result.status === 'PROCESSING' && [200, 202].includes(status)) return { status: 'PROCESSING' }
  if (status !== 200) return unknown
  if (result.status === 'FAILED' && failures.has(result.error_code))
    return { status: 'FAILED', error_code: result.error_code }
  if (result.status !== 'DONE') return unknown
  if (cases) return testSummary(result, cases)
  if (typeof result.output === 'string' && new TextEncoder().encode(result.output).length <= 65536)
    return { status: 'DONE', output: result.output }
  return unknown
}

const runsUrl = 'http://judge.internal/internal/v1/runs'

async function judgeRequest(judge, runId, url, body, timeout) {
  const method = body ? 'POST' : 'GET'
  const headers = { 'X-Internal-API-Key': judge.key, 'X-Request-ID': id() }
  if (body) headers['Content-Type'] = 'application/json'
  const response = await judge.service.fetch(url, {
    method,
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  })
  console.info('JUDGE_RUN', {
    runId,
    requestId: headers['X-Request-ID'],
    method,
    status: response.status,
    ...(url.endsWith('/fence') && { operation: 'fence' }),
  })
  return { response, result: await response.json() }
}

export async function requestJudge(judge, runId, cases, body, queued = false) {
  const url = runsUrl + (body ? '' : '/' + runId)
  let response, result
  try {
    const exchange = await judgeRequest(judge, runId, url, body, body ? 15000 : 5000)
    response = exchange.response
    result = exchange.result
  } catch {
    // The POST might have reached the sandbox. Only look up its original ID.
    if (body && queued) return { status: 'PROCESSING' }
    return body ? requestJudge(judge, runId, cases) : unknown
  }
  if (response.status === 503 && result?.error === 'EXECUTION_DISABLED')
    return queued && !body ? unknown : { status: 'FAILED', error_code: 'EXECUTION_DISABLED' }
  if (!response.ok) return body ? unavailable : unknown
  if (result?.run_id !== runId || result.mode !== (cases ? 'RUN_TEST' : 'RUN_CODE')) return unknown
  const outcome = runResult(response.status, result, cases)
  if (!queued) return outcome
  // A release is final and bound to this run, independent of its visible result.
  const boxStatus = boxStatuses.has(result.box_status) ? result.box_status : 'UNKNOWN'
  if (boxStatus === 'RELEASED' && (response.status !== 200 || result.status === 'PROCESSING'))
    return { ...outcome, boxStatus: 'UNKNOWN' }
  return { ...outcome, boxStatus }
}

export async function fenceJudgeRun(judge, runId, mode) {
  try {
    const { response, result } = await judgeRequest(
      judge, runId, runsUrl + '/' + runId + '/fence', JSON.stringify({ mode }), 5000,
    )
    return response.status === 200 && result?.run_id === runId && result.mode === mode &&
      result.box_status === 'RELEASED' && result.status !== 'PROCESSING'
  } catch {
    // The Judge may have persisted the fence. A later lookup or the same fence
    // can confirm it. Neither path repeats the execution POST.
    return false
  }
}

export async function finish(ctx, runId, result) {
  if (result.status === 'PROCESSING') return
  const update = ctx.q(
    'UPDATE runs SET state=?,output=?,passed=?,total=?' +
      (ctx.ideRun ? ',source_code=NULL' : '') + " WHERE id=? AND student_id=? AND state='PROCESSING'",
    result.status,
    result.output ?? null,
    result.passed ?? null,
    result.total ?? null,
    runId,
    ctx.user.id,
  )
  if (result.status === 'FAILED') {
    // RUN_TEST cannot store output. Record only a public error on the transition to FAILED.
    const eventId = id()
    await ctx.db.batch([
      update,
      ctx.q(
        'INSERT INTO events SELECT ?,?,?,?,unixepoch(),? WHERE changes()=1',
        eventId,
        ctx.user.id,
        runId,
        'RUN_FAILED:' + result.error_code,
        eventId,
      ),
    ])
  } else await update.run()
}

export async function finishUnknownIdeRun(ctx, run) {
  if (run.state !== 'PROCESSING' || run.ide_started_at == null ||
      !(run.checked_at >= run.ide_started_at + ideOutcomeDelay)) return false
  await finish({ ...ctx, user: { id: run.student_id }, ideRun: true }, run.id, unknown)
  return true
}

const sessionUse = "SELECT count(*) n FROM events WHERE action='RUN_TEST_QA114_RESERVED' AND actor_id=?"

async function checkRunTestSession(ctx, delivery, session) {
  const { body, user, one } = ctx
  check(
    user.username === session.username && delivery.id === session.delivery_id &&
      delivery.revision_id === session.revision_id && body.language === 'python' &&
      (await hash(body.source_code)) === session.source_sha256,
    'RUN_TEST_SCOPE_DENIED', 403,
  )
  const state = await one('SELECT unixepoch() now, (' + sessionUse + ') used', user.id)
  check(state.now < session.expires_at, 'RUN_TEST_SESSION_EXPIRED', 409)
  check(state.used < session.max_runs, 'RUN_TEST_SESSION_LIMIT', 429)
}

export async function startRun(ctx, delivery) {
  const { body, judge, user, q, one } = ctx
  const testing = body.mode === 'RUN_TEST'
  check(testing || body.mode === 'RUN_CODE')
  fields(body, testing ? 'language source_code mode' : 'language source_code mode input')
  check(
    variant(delivery.statement, body.language, body.source_code) >= 0,
    'SYNTHETIC_SAMPLE_REQUIRED',
    422,
  )
  if (!testing)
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
  const session = testing ? judge.runTestSession : undefined
  if (session) {
    await checkRunTestSession(ctx, delivery, session)
    check(judge.runTestKey && judge.runTestKey !== judge.key, 'JUDGE_UNAVAILABLE', 503)
  }
  const cases = testing ? await publicCases(ctx.all, delivery.revision_id) : undefined
  const runId = id()
  const payload = JSON.stringify({ ...body, run_id: runId, test_cases: cases })
  check(new TextEncoder().encode(payload).length <= 4 * 1024 * 1024, 'PAYLOAD_TOO_LARGE', 413)
  const recent = 'SELECT count(*) AS n FROM runs WHERE student_id=? AND expires_at>unixepoch()+?'
  check((await one(recent, user.id, runLifetime - 60)).n < runsPerMinute, 'LIMIT_REACHED', 429)
  // Reserve the ID and idempotency record atomically before any external work.
  const insert = q(
    'INSERT INTO runs(id,delivery_id,student_id,revision_id,language,mode,input,expires_at,state) ' +
      "SELECT ?,id,?,revision_id,?,?,?,unixepoch()+?,'PROCESSING' FROM deliveries " +
      "WHERE id=? AND status='OPEN' AND deadline_at>unixepoch() AND (" +
      recent +
      ')<?' +
      (session ? ' AND unixepoch()<? AND (' + sessionUse + ')<?' : ''),

    runId,
    user.id,
    body.language,
    body.mode,
    body.input ?? null,
    runLifetime,
    delivery.id,
    user.id,
    runLifetime - 60,
    runsPerMinute,
    ...(session ? [session.expires_at, user.id, session.max_runs] : []),
  )
  const writes = [insert]
  if (session) {
    const event = id()
    writes.push(q(
      "INSERT INTO events SELECT ?,?,?,'RUN_TEST_QA114_RESERVED',unixepoch(),? WHERE changes()=1",
      event, user.id, runId, event,
    ))
  }
  let receipt
  try {
    receipt = await ctx.save(writes, { run_id: runId }, 202, runId)
  } catch (error) {
    if (session) await checkRunTestSession(ctx, delivery, session)
    throw error
  }
  if ((await receipt.clone().json()).run_id !== runId) return receipt
  const result = await requestJudge(session ? { ...judge, key: judge.runTestKey } : judge, runId, cases, payload)
  await finish(ctx, runId, result)
  return receipt
}

export async function readRun(ctx, run) {
  if (run.ide_queued_at != null && run.state === 'PROCESSING') {
    if (run.ide_started_at == null) return json({ status: 'QUEUED' })
    if (run.ide_released_at == null || !(await finishUnknownIdeRun(ctx, run)))
      return json({ status: 'PROCESSING' })
    const current = await ctx.one('SELECT state,output,passed,total FROM runs WHERE id=?', run.id)
    check(current, 'NOT_FOUND', 404)
    run = { ...run, ...current }
  } else if (run.state === 'PROCESSING') {
    // Allow the reserving request to reach Judge before a concurrent replay polls it.
    if (run.expires_at > run.checked_at + runLifetime - 2) return json({ status: 'PROCESSING' })
    check(ctx.judge?.service && ctx.judge.key, 'JUDGE_UNAVAILABLE', 503)
    const cases = run.mode === 'RUN_TEST' ? await publicCases(ctx.all, run.revision_id) : undefined
    const lookupJudge = run.mode === 'RUN_TEST' && ctx.judge.runTestSession
      ? { ...ctx.judge, key: ctx.judge.runTestKey }
      : ctx.judge
    check(lookupJudge.key, 'JUDGE_UNAVAILABLE', 503)
    const result = await requestJudge(lookupJudge, run.id, cases)
    // An early lookup may race a POST still waiting for the sandbox.
    if (result === unknown && run.expires_at > run.checked_at + runLifetime - 20)
      return json({ status: 'PROCESSING' })
    await finish(ctx, run.id, result)
    const current = await ctx.one(
      'SELECT state,mode,output,passed,total FROM runs WHERE id=? AND student_id=?',
      run.id,
      ctx.user.id,
    )
    check(current, 'NOT_FOUND', 404)
    run = { ...run, ...current }
    if (run.state === 'PROCESSING') return json({ status: 'PROCESSING' })
  }
  if (run.state === 'FAILED') {
    const failure = await ctx.one(
      "SELECT action FROM events WHERE resource_id=? AND actor_id=? AND action GLOB 'RUN_FAILED:*' LIMIT 1",
      run.id,
      ctx.user.id,
    )
    return json({ status: 'FAILED', error_code: failure?.action.slice('RUN_FAILED:'.length) })
  }
  if (run.mode === 'RUN_TEST') return json({ status: 'DONE', passed: run.passed, total: run.total })
  return json({ status: 'DONE', output: run.output })
}
