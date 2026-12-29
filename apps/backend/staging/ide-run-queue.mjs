import { check, fields, id, query } from './core.mjs'
import { finish, publicCases, requestJudge } from './native-run.mjs'

const active = "ide_queued_at IS NOT NULL AND state='PROCESSING'"
const waiting = active + ' AND ide_started_at IS NULL'
const recent = 'ide_queued_at>unixepoch()-60'
const queueLimit = 20
const runsPerMinute = 6
const lifetime = 900
const recoveryDelay = 60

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
  await q("UPDATE runs SET state='FAILED',source_code=NULL WHERE " + active +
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

async function execute(ctx, ide, run, recover) {
  const delivery = await ctx.one(
    `SELECT id FROM deliveries WHERE id=? AND class_id=? AND status='OPEN'
      AND opens_at<=unixepoch() AND deadline_at>unixepoch()
      AND EXISTS(SELECT 1 FROM recipients WHERE delivery_id=deliveries.id AND student_id=?)`,
    run.delivery_id, ide.classId, run.student_id,
  )
  let result = { status: 'FAILED', error_code: 'WINDOW_CLOSED' }
  if (recover || delivery) {
    try {
      const cases = run.mode === 'RUN_TEST' ? await publicCases(ctx.all, run.revision_id) : undefined
      const payload = JSON.stringify({
        mode: run.mode, language: run.language, source_code: run.source_code, run_id: run.id,
        ...(cases ? { test_cases: cases } : { input: run.input }),
      })
      result = new TextEncoder().encode(payload).length > 4 * 1024 * 1024
        ? { status: 'FAILED', error_code: 'PAYLOAD_TOO_LARGE' }
        : await requestJudge(ide, run.id, cases, recover ? undefined : payload, true)
    } catch (error) {
      if (!(error instanceof Response) || error.status !== 409) throw error
      result = { status: 'FAILED', error_code: 'PUBLIC_TESTS_UNAVAILABLE' }
    }
  }
  if (!recover && result.status === 'PROCESSING') {
    await ctx.q('UPDATE runs SET ide_check_after=unixepoch()+2 WHERE id=? AND ' + active, run.id).run()
    return
  }
  if (recover && result.error_code === 'RUN_OUTCOME_UNKNOWN' &&
      run.checked_at < run.ide_started_at + recoveryDelay) return
  await finish({ ...ctx, user: { id: run.student_id }, ideRun: true }, run.id, result)
}

export async function drainIdeQueue(db, ide) {
  const ctx = query(db)
  // Reserve each status lookup as well as the POST. A vanished Worker might
  // already have dispatched the run, so recovery only looks up its original ID.
  const running = await ctx.one(
    `UPDATE runs SET ide_check_after=unixepoch()+6
      WHERE ${active} AND ide_check_after<=unixepoch() AND expires_at>unixepoch()
      RETURNING *,unixepoch() AS checked_at`,
  )
  if (running) await execute(ctx, ide, running, true)
  const run = await ctx.one(
    `UPDATE runs SET ide_started_at=unixepoch(),ide_check_after=unixepoch()+20 WHERE id=(
      SELECT id FROM runs WHERE ${waiting} AND expires_at>unixepoch() ORDER BY rowid LIMIT 1
    ) AND NOT EXISTS(SELECT 1 FROM runs WHERE ${active}
      AND ide_started_at IS NOT NULL AND expires_at>unixepoch()) RETURNING *`,
  )
  if (run) await execute(ctx, ide, run, false)
}
