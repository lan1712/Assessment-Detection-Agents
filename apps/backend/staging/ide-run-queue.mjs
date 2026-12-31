import { check, fields, id, query } from './core.mjs'
import { fenceJudgeRun, finish, finishUnknownIdeRun, ideOutcomeDelay, publicCases, requestJudge } from './native-run.mjs'

const held = 'ide_queued_at IS NOT NULL AND ide_started_at IS NOT NULL AND ide_released_at IS NULL'
const active = "ide_queued_at IS NOT NULL AND (state='PROCESSING' OR (" + held + '))'
const waiting = "ide_queued_at IS NOT NULL AND state='PROCESSING' AND ide_started_at IS NULL"
const recent = 'ide_queued_at>unixepoch()-60'
const queueLimit = 20
const runsPerMinute = 6
const lifetime = 900
const fenceDelay = 20
// GET and fence each have a five-second timeout. Keep one recovery owner
// through both requests, including a small margin.
const lookupLease = 12

export function usesIdeQueue(judge, delivery) {
  return !!judge?.ide && delivery.class_id === judge.ide.classId &&
    delivery.id !== judge.runTestSession?.delivery_id
}

export async function enqueueIdeRun(ctx, delivery) {
  const { q, one, user, body } = ctx
  const testing = body.mode === 'RUN_TEST'
  check(testing || body.mode === 'RUN_CODE')
  fields(body, testing ? 'language source_code mode' : 'language source_code mode input')
  if (!testing)
    check(typeof body.input === 'string' && !body.input.includes('\0') &&
      new TextEncoder().encode(body.input).length <= 65536)
  if (testing) await publicCases(ctx.all, delivery.revision_id)

  const runId = id()
  await expireReleasedReceipts(ctx, user.id)
  await q("UPDATE runs SET state='FAILED',source_code=NULL WHERE " + waiting +
    ' AND student_id=? AND expires_at<=unixepoch()', user.id).run()
  const insert = q(
    `INSERT INTO runs(id,delivery_id,student_id,revision_id,language,mode,source_code,input,
        expires_at,state,ide_queued_at)
      SELECT ?,id,?,revision_id,?,?,?,?,unixepoch()+?,'PROCESSING',unixepoch() FROM deliveries
      WHERE id=? AND status='OPEN' AND opens_at<=unixepoch() AND deadline_at>unixepoch()
        AND (SELECT count(*) FROM runs WHERE ${waiting} AND expires_at>unixepoch())<?
        AND (SELECT count(*) FROM runs WHERE student_id=? AND ${recent})<?
        AND NOT EXISTS(SELECT 1 FROM runs WHERE student_id=? AND ${active})`,
    runId, user.id, body.language, body.mode, body.source_code, body.input ?? null, lifetime,
    delivery.id, queueLimit, user.id, runsPerMinute, user.id,
  )
  try {
    return await ctx.save([insert], { run_id: runId }, 202, runId)
  } catch (error) {
    if (!(error instanceof Response) || error.status !== 409) throw error
    const current = await one('SELECT * FROM runs WHERE student_id=? AND ' + active, user.id)
    if (current) {
      check(current.delivery_id === delivery.id && current.mode === body.mode &&
        current.language === body.language && current.source_code === body.source_code &&
        current.input === (body.input ?? null), 'IDE_RUN_ACTIVE', 409)
      return ctx.save(
        [q('UPDATE runs SET id=id WHERE id=? AND student_id=?', current.id, user.id)],
        { run_id: current.id }, 202, current.id,
      )
    }
    const limits = await one(
      `SELECT (SELECT count(*) FROM runs WHERE student_id=? AND ${recent}) AS recent,
              (SELECT count(*) FROM runs WHERE ${waiting} AND expires_at>unixepoch()) AS waiting`,
      user.id,
    )
    check(limits.recent < runsPerMinute, 'LIMIT_REACHED', 429)
    check(limits.waiting < queueLimit, 'IDE_QUEUE_FULL', 429)
    throw error
  }
}

async function settle(ctx, run, result, release = false) {
  if (result.error_code === 'RUN_OUTCOME_UNKNOWN') await finishUnknownIdeRun(ctx, run)
  else await finish({ ...ctx, user: { id: run.student_id }, ideRun: true }, run.id, result)
  return release ? releaseBox(ctx, run.id) : false
}

async function releaseBox(ctx, runId) {
  // A late result can free a box while the student's existing failure remains final.
  await ctx.q('UPDATE runs SET ide_released_at=unixepoch() WHERE id=? AND ' + held, runId).run()
  return true
}

async function expireReleasedReceipts(ctx, studentId) {
  const runs = await ctx.all(
    `SELECT id,student_id,state,ide_started_at,unixepoch() AS checked_at FROM runs
      WHERE ide_queued_at IS NOT NULL AND ide_released_at IS NOT NULL
        AND state='PROCESSING' AND ide_started_at<=unixepoch()-?
        ${studentId ? 'AND student_id=?' : ''}`,
    ideOutcomeDelay, ...(studentId ? [studentId] : []),
  )
  await Promise.all(runs.map(run => finishUnknownIdeRun(ctx, run)))
}

async function dispatch(ctx, ide, run) {
  const delivery = await ctx.one(
    `SELECT id FROM deliveries WHERE id=? AND class_id=? AND status='OPEN'
      AND opens_at<=unixepoch() AND deadline_at>unixepoch()
      AND EXISTS(SELECT 1 FROM recipients WHERE delivery_id=deliveries.id AND student_id=?)`,
    run.delivery_id, ide.classId, run.student_id,
  )
  // Preflight can undo its own claim since it has not sent a POST.
  if (!delivery) return settle(ctx, run, { status: 'FAILED', error_code: 'WINDOW_CLOSED' }, true)
  let cases
  try {
    if (run.mode === 'RUN_TEST') cases = await publicCases(ctx.all, run.revision_id)
  } catch (error) {
    if (!(error instanceof Response) || error.status !== 409) throw error
    return settle(ctx, run, { status: 'FAILED', error_code: 'PUBLIC_TESTS_UNAVAILABLE' }, true)
  }
  const payload = JSON.stringify({
    mode: run.mode, language: run.language, source_code: run.source_code, run_id: run.id,
    ...(cases ? { test_cases: cases } : { input: run.input }),
  })
  if (new TextEncoder().encode(payload).length > 4 * 1024 * 1024)
    return settle(ctx, run, { status: 'FAILED', error_code: 'PAYLOAD_TOO_LARGE' }, true)
  const result = await requestJudge(ide, run.id, cases, payload, true)
  if (result.boxStatus === 'RELEASED') return settle(ctx, run, result, true)
  if (hasOutcome(result)) await settle(ctx, run, result)
  // Even after a terminal outcome, keep checking the reservation until release.
  await ctx.q('UPDATE runs SET ide_check_after=unixepoch()+2 WHERE id=? AND ' + held, run.id).run()
}

function hasOutcome(result) {
  return result.status !== 'PROCESSING' &&
    !['RUN_OUTCOME_UNKNOWN', 'JUDGE_UNAVAILABLE'].includes(result.error_code)
}

async function lookup(ctx, ide, run) {
  const cases = run.mode === 'RUN_TEST' ? await publicCases(ctx.all, run.revision_id) : undefined
  const result = await requestJudge(ide, run.id, cases, undefined, true)
  if (result.boxStatus === 'RELEASED') return settle(ctx, run, result, true)
  if (hasOutcome(result)) return settle(ctx, run, result)
  // A timeout can end the receipt even while Judge confirms the box is busy.
  await finishUnknownIdeRun(ctx, run)
  if (result.status === 'PROCESSING') return false
  if (run.checked_at < run.ide_started_at + fenceDelay) return false
  if (result.boxStatus === 'BUSY' || result.boxStatus === 'QUARANTINED') return false
  if (await fenceJudgeRun(ide, run.id, run.mode)) return releaseBox(ctx, run.id)
  return false
}

async function dispatchWaiting(ctx, ide) {
  // Count unreleased claims in the same write that assigns the next FIFO runs.
  const claimed = await ctx.all(
    `UPDATE runs SET ide_started_at=unixepoch(),ide_check_after=unixepoch()+20 WHERE id IN(
      SELECT id FROM runs WHERE ${waiting} AND expires_at>unixepoch() ORDER BY rowid
      LIMIT max(0,?-(SELECT count(*) FROM runs WHERE ${held}))
    ) RETURNING *, rowid AS queue_order,unixepoch() AS checked_at`,
    ide.capacity,
  )
  await Promise.all(claimed.sort((a, b) => a.queue_order - b.queue_order).map(run => dispatch(ctx, ide, run)))
}

export async function drainIdeQueue(db, ide, { sweep = false } = {}) {
  const ctx = query(db)
  // Reserve each individual lookup. A restarted Worker never repeats a POST.
  const running = await ctx.all(
    `UPDATE runs SET ide_check_after=unixepoch()+?
      WHERE ${held} AND ide_check_after<=unixepoch() RETURNING *,unixepoch() AS checked_at`,
    lookupLease,
  )
  await Promise.all([
    sweep && expireReleasedReceipts(ctx),
    dispatchWaiting(ctx, ide),
    ...running.map(async run => {
      if (await lookup(ctx, ide, run)) await dispatchWaiting(ctx, ide)
    }),
  ])
}
