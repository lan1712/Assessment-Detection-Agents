import { dispatchGeminiViva } from './gemini-viva-grade.mjs'
import { kadaneVivaJobKey } from './kadane-viva-job.mjs'
import { importQaReport, reports } from './group11-qa-reports.mjs'
import { advanceSimilarity } from './group11-similarity.mjs'
import { query, found, json, check, id, iso, hash, fields, now, text } from './core.mjs'
import { dispatchGrade, reserveGrades } from './native-grade.mjs'
import { processBatch, resimulateSubmission } from './simulation.mjs'
const summary = (b) => ({
  delivery_id: b.delivery_id,
  batch_id: b.id,
  accepted_count: b.accepted_count,
  closed_at: iso(b.closed_at),
})
export async function grade(ctx, d, auto = false) {
  const { q, all, one, body: b, op } = ctx
  const list = await all(
    'SELECT id,source_sha256 FROM submissions WHERE delivery_id=? ORDER BY id',
    d.id,
  )
  if (op === 'GET /deliveries/:id/grade-preview') {
    const count = await one('SELECT count(*) n FROM recipients WHERE delivery_id=?', d.id)
    return json({
      delivery_id: d.id,
      class_name: d.class_name,
      title: d.title,
      revision: d.revision,
      received: list.length,
      eligible: count.n,
      will_close: true,
    })
  }
  if (!auto) {
    check(op === 'POST /deliveries/:id/grade-now')
    fields(b, 'revision confirm_close')
    check(b.confirm_close === true)
    check(b.revision === d.revision, 'STALE_PREVIEW', 409)
  }
  check(list.length, 'NO_SUBMISSIONS', 409)
  check(['OPEN', 'CLOSED'].includes(d.status) && d.opens_at <= now(), 'ALREADY_FROZEN', 409)
  const batch = id(),
    snapshot = await hash(JSON.stringify(list))
  const statement = q(
    `INSERT INTO batches SELECT ?,id,?,unixepoch(),?,? FROM deliveries
  WHERE id=? AND revision=? AND status IN('OPEN','CLOSED') AND opens_at<=unixepoch()
  AND (?=0 OR (mode='AUTO' AND deadline_at<=unixepoch()))`,
    batch,
    auto ? 'AUTO' : 'GRADE_NOW',
    snapshot,
    list.length,
    d.id,
    d.revision,
    +auto,
  )
  const writes = [statement]
  if (ctx.judge?.delivery === d.id) writes.push(...reserveGrades(q, batch, list))
  if (auto) return ctx.db.batch(writes)
  return ctx.save(
    writes,
    summary({ id: batch, accepted_count: list.length, closed_at: now(), delivery_id: d.id }),
    202,
    d.id,
  )
}

export async function tick(db, judge) {
  const ctx = { ...query(db), judge }
  await db.batch([
    ctx.q(
      "UPDATE jobs SET state='FAILED',error_code='AI_OUTCOME_UNKNOWN',lease_until=NULL,lease_owner=NULL WHERE stage='TEST_GEN' AND provider='GEMINI' AND state='RUNNING' AND lease_until<=unixepoch()",
    ),
    ctx.q("UPDATE deliveries SET status='OPEN' WHERE status='SCHEDULED' AND opens_at<=unixepoch()"),
    ctx.q(
      "UPDATE deliveries SET status='CLOSED',closed_at=deadline_at WHERE status='OPEN' AND deadline_at<=unixepoch()",
    ),
    ctx.q(
      'DELETE FROM runs WHERE expires_at<=unixepoch() AND NOT EXISTS(SELECT 1 FROM jobs WHERE run_id=runs.id)',
    ),
  ])
  const due = await ctx.all(
    "SELECT * FROM deliveries d WHERE status='CLOSED' AND mode='AUTO' AND deadline_at<=unixepoch() AND EXISTS(SELECT 1 FROM submissions WHERE delivery_id=d.id) ORDER BY deadline_at LIMIT 3",
  )
  for (const d of due) await grade(ctx, d, true)
  await dispatchGrade(ctx, judge)
  const pending = await ctx.all(
    "SELECT b.* FROM batches b WHERE b.id<>? AND NOT EXISTS(SELECT 1 FROM scans sc WHERE sc.batch_id=b.id AND sc.provider='GROUP11') AND EXISTS(SELECT 1 FROM frozen f WHERE f.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM jobs j WHERE j.submission_id=f.submission_id AND j.stage='JUDGE')) ORDER BY b.closed_at LIMIT 1",
    judge?.group11Batch ?? '',
  )
  for (const batch of pending) await processBatch(ctx, batch)
  await dispatchGeminiViva(ctx, judge?.viva)
  await ctx
    .q(
      `INSERT INTO decisions
       (submission_id,actor_id,revision,decision,final_cents,teacher_feedback,private_reason,viva_confirmed,published_at)
       SELECT submission_id,NULL,revision,'AUTO',proposed_cents,NULL,NULL,0,unixepoch()
 FROM publication_candidates ORDER BY submission_id LIMIT 50`,
    )
    .run()
  await ctx
    .q(
      `UPDATE deliveries SET status='COMPLETED' WHERE status='GRADING' AND NOT EXISTS
 (SELECT 1 FROM submissions s WHERE s.delivery_id=deliveries.id AND NOT EXISTS(SELECT 1 FROM current_publications p WHERE p.submission_id=s.id))`,
    )
    .run()
  if (judge?.group11QaReports === 'max-subarray-v1' && judge.group11Key) {
    for (const report of reports) {
      try { await importQaReport(db, judge.group11Key, report) }
      catch (err) { console.error('GROUP11_QA_IMPORT_FAILED',report.scan,err.message) }
    }
  }
  if (judge?.group11Batch && judge.group11Key) {
    try {
      await advanceSimilarity({DB: db, GROUP11_SYNTHETIC_BATCH: judge.group11Batch, GROUP11_SIMILARITY_KEY: judge.group11Key})
    } catch {
      console.error('GROUP11_SYNTHETIC_SCAN_FAILED')
    }
  }
}

// Recheck evidence inside the decision INSERT. A retry can supersede a ready
// evaluation between the API read and D1 batch. review_guard checks revision,
// owner, hold, scan, Viva count and confirmation in the same statement.
const reviewEvidence = `
  (SELECT count(DISTINCT j.stage) FROM jobs j
   WHERE j.submission_id=e.submission_id
     AND (j.stage IN ('JUDGE','STATIC','ASSESS') OR (e.risk='high' AND j.stage='VIVA'))
     AND j.state='SUCCEEDED' AND j.error_code IS NULL AND length(j.result_hash)=64
     AND j.generation=(SELECT max(n.generation) FROM jobs n
       WHERE n.submission_id=j.submission_id AND n.stage=j.stage))=CASE WHEN e.risk='high' THEN 4 ELSE 3 END
  AND (e.risk IS NOT 'high' OR (
    (SELECT count(*) FROM viva WHERE submission_id=e.submission_id) BETWEEN 2 AND 3
    AND NOT EXISTS (
    SELECT 1 FROM viva v WHERE v.submission_id=e.submission_id AND (
      trim(v.question)='' OR trim(v.expected_answer)=''
      OR json_type(v.evidence_lines)<>'array' OR json_array_length(v.evidence_lines)=0
      OR EXISTS (SELECT 1 FROM json_each(v.evidence_lines) line
        WHERE line.type<>'object'
          OR json_type(line.value,'$.from_line') IS NOT 'integer'
          OR json_type(line.value,'$.to_line') IS NOT 'integer'
          OR line.value->>'from_line' < 1 OR line.value->>'to_line' < line.value->>'from_line')
    )
  )))`

const qaVivaEvidence = `FROM jobs WHERE job_key='${kadaneVivaJobKey}' AND stage='VIVA'
  AND state='SUCCEEDED' AND provider='GEMINI' AND json_extract(evidence_json,'$.purpose')='KADANE_QA'`
const selectScores = `SELECT s.id submission_id,s.language,s.student_id,u.student_code,e.revision base_revision,
 e.proposed_cents,e.held,e.risk,e.ready,e.ai_feedback,p.final_cents,p.teacher_feedback,p.decision,
 (SELECT max(revision) FROM decisions WHERE submission_id=s.id) last_revision,
 sc.availability,sc.reason,sc.provider scan_provider,f.batch_id,
 EXISTS(SELECT 1 ${qaVivaEvidence} AND submission_id=s.id) gemini_qa_viva,
 (SELECT json_extract(j.evidence_json,'$.source_excerpt') FROM jobs j
   WHERE j.job_key='VIVA:'||s.id AND j.submission_id=s.id AND j.stage='VIVA'
   AND j.provider='GEMINI' AND j.state='SUCCEEDED'
   AND json_extract(j.evidence_json,'$.source_sha256')=s.source_sha256
   AND j.generation=(SELECT max(n.generation) FROM jobs n WHERE n.job_key=j.job_key)) viva_source_excerpt,
 (EXISTS(SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='guard_revoked_evaluation')
   AND sc.provider='MOCK' AND EXISTS(SELECT 1 FROM jobs WHERE submission_id=s.id AND stage='ASSESS' AND provider='MOCK')
   AND NOT EXISTS(SELECT 1 FROM jobs WHERE submission_id=s.id AND provider IS NOT 'MOCK')) mock_evidence,
 (SELECT max(percent_bp) FROM pairs WHERE left_id=s.id OR right_id=s.id) AS similarity,
 EXISTS(SELECT 1 FROM waiting_deadline WHERE submission_id=s.id) waiting,
 EXISTS(SELECT 1 FROM publication_candidates WHERE submission_id=s.id) due,
 (SELECT error_code FROM jobs j WHERE submission_id=s.id AND state IN ('FAILED','BLOCKED') AND NOT EXISTS(SELECT 1 FROM jobs n WHERE n.job_key=j.job_key AND n.generation>j.generation) LIMIT 1) failure
 FROM submissions s JOIN demo_users u ON u.id=s.student_id LEFT JOIN frozen f ON f.submission_id=s.id
 LEFT JOIN evaluations e ON e.submission_id=s.id LEFT JOIN current_publications p ON p.submission_id=s.id
 LEFT JOIN scans sc ON sc.batch_id=f.batch_id AND sc.language=s.language WHERE s.delivery_id=?`
function state(r) {
  if (r.decision) return 'PUBLISHED'
  if (r.last_revision != null) return 'PENDING_REVIEW'
  if (r.failure) return 'FAILED'
  if (r.held) return 'HELD'
  if (r.waiting) return 'WAITING_DEADLINE'
  if (r.due) return 'GRADING'
  if (r.ready) return r.risk === 'high' ? 'MEET_LECTURER' : 'PENDING_REVIEW'
  return r.batch_id ? 'GRADING' : 'SUBMITTED'
}
const published = (r) => ({
  status: 'PUBLISHED',
  final_score: r.final_cents / 100,
  ai_feedback: r.ai_feedback,
  ...(r.teacher_feedback != null ? { teacher_feedback: r.teacher_feedback } : {}),
})
const revision = (r) => Math.max(r.base_revision ?? 0, (r.last_revision ?? -1) + 1)
const canRegrade = (r) => !r.decision && r.last_revision != null && r.mock_evidence &&
  (r.availability === 'AVAILABLE' || r.reason === 'NO_PEER')
export async function board(ctx, d) {
  const { op, parts, one, all, user, save, q, body: b } = ctx
  if (op === 'GET /deliveries/:id/result/me') {
    const r = found(await one(selectScores + ' AND s.student_id=?', d.id, user.id))
    return json(r.decision ? published(r) : { status: state(r) })
  }
  if (op === 'GET /deliveries/:id/jobs') return jobs(ctx, d.id)
  if (op === 'GET /deliveries/:id/gradebook' || op === 'GET /deliveries/:id/batch') {
    const rows = await all(selectScores + ' ORDER BY u.student_code', d.id)
    if (parts[2] === 'batch') {
      const batch = summary(found(await one('SELECT * FROM batches WHERE delivery_id=?', d.id)))
      const count = rows.filter((r) => r.decision).length,
        blocked = rows.filter((r) => r.failure).length
      return json({
        batch,
        blocked,
        published: count,
        status: blocked
          ? 'BLOCKED'
          : count === rows.length
            ? 'COMPLETED'
            : rows.every((r) => r.ready && !r.waiting && !r.due)
              ? 'AWAITING_REVIEW'
              : 'GRADING',
      })
    }
    return json(
      rows.map((r) => ({
        submission_id: r.submission_id,
        student_id: r.student_id,
        student_code: r.student_code,
        language: r.language,
        status: state(r),
        revision: revision(r),
        held: !!r.held,
        can_regrade: !!canRegrade(r),
        ...(r.gemini_qa_viva && r.risk !== 'high' && { gemini_qa_viva: true }),
        ...(r.ready && r.viva_source_excerpt && { viva_source_excerpt: JSON.parse(r.viva_source_excerpt) }),
        risk: r.risk ?? null,
        reason: r.reason ?? undefined,
        blocker_code: r.failure ? blocker(r.failure) : undefined,
        max_similarity: r.similarity != null ? r.similarity / 100 : undefined,
        publication_method: r.decision ?? undefined,
        proposed_score: r.ready ? r.proposed_cents / 100 : undefined,
        final_score: r.decision ? r.final_cents / 100 : undefined,
      })),
    )
  }
  check(parts[2] === 'submissions' && parts.length === 5, 'NOT_FOUND', 404)
  const sid = parts[3],
    r = found(await one(selectScores + ' AND s.id=?', d.id, sid))
  if (op === 'GET /deliveries/:id/submissions/:id/source')
    return json(await one('SELECT language,source_code FROM submissions WHERE id=?', sid))
  if (op === 'GET /deliveries/:id/submissions/:id/pairs') {
    const pairs = await all(
      'SELECT * FROM pairs WHERE batch_id=? AND (left_id=? OR right_id=?) ORDER BY percent_bp DESC,left_id,right_id',
      r.batch_id,
      sid,
      sid,
    )
    return json({
      availability: r.availability ?? 'WAITING',
      reason: r.reason ?? undefined,
      ...(r.scan_provider === 'GROUP11' && r.availability === 'AVAILABLE' ? { provider: 'GROUP11' } : {}),
      pairs: pairs.map((p) => ({
        left_id: p.left_id,
        right_id: p.right_id,
        percent: p.percent_bp / 100,
        left_lines: JSON.parse(p.left_lines),
        right_lines: JSON.parse(p.right_lines),
      })),
    })
  }
  if (op === 'GET /deliveries/:id/submissions/:id/viva') {
    if (r.gemini_qa_viva && r.risk !== 'high') {
      const qa = found(await one(`SELECT evidence_json ${qaVivaEvidence} AND submission_id=?`, sid))
      return json(JSON.parse(qa.evidence_json).questions)
    }
    check(r.ready && r.risk === 'high', 'NOT_FOUND', 404)
    const rows = await all(
      'SELECT question,expected_answer,evidence_lines FROM viva WHERE submission_id=? ORDER BY ordinal',
      sid,
    )
    return json(rows.map((x) => ({ ...x, evidence_lines: JSON.parse(x.evidence_lines) })))
  }
  check(b.revision === revision(r), 'STALE_PREVIEW', 409)
  if (op === 'POST /deliveries/:id/submissions/:id/regrade') {
    fields(b, 'revision')
    check(canRegrade(r), 'REGRADE_UNAVAILABLE', 409)
    const generation = 1 + (await one('SELECT max(generation) n FROM jobs WHERE submission_id=?', sid)).n
    const nextRevision = b.revision + 1
    const writes = await resimulateSubmission(ctx, sid, generation, nextRevision)
    check(writes.length > 0, 'INCOMPLETE_EVIDENCE', 409)
    return save([
      q(`UPDATE evaluations SET ready=0,revision=CASE WHEN revision=? AND
        (SELECT revision FROM decisions WHERE submission_id=? ORDER BY revision DESC LIMIT 1)=?
        THEN ? END WHERE submission_id=?`, r.base_revision, sid, r.last_revision, nextRevision, sid),
      q('DELETE FROM viva WHERE submission_id=?', sid),
      ...writes,
    ], { status: 'PENDING_REVIEW', revision: nextRevision, generation }, 200, sid)
  }
  if (op === 'POST /deliveries/:id/submissions/:id/hold') {
    fields(b, 'revision hold')
    check(typeof b.hold === 'boolean' && r.last_revision === null && r.ready, 'INCOMPLETE_EVIDENCE', 409)
    return save(
      [
        q(
          'UPDATE evaluations SET held=?,revision=revision+1 WHERE submission_id=? AND revision=?',
          +b.hold,
          sid,
          b.revision,
        ),
      ],
      { held: b.hold, revision: b.revision + 1 },
      200,
      sid,
    )
  }
  check(op === 'POST /deliveries/:id/submissions/:id/review', 'NOT_FOUND', 404)
  const revoke = b.decision === 'REVOKE',
    adjust = b.decision === 'ADJUST'
  fields(
    b,
    revoke
      ? 'decision revision private_reason'
      : 'decision revision viva_confirmed teacher_feedback' +
          (adjust ? ' final_score private_reason' : ''),
  )
  check(revoke || ((adjust || b.decision === 'KEEP') && typeof b.viva_confirmed === 'boolean'))
  check(revoke || !r.held, 'HELD', 409)
  check(revoke || (r.ready && !r.failure && (r.risk !== 'high' || b.viva_confirmed)), 'INCOMPLETE_EVIDENCE', 409)
  if (!revoke) {
    const valid = await one(`SELECT 1 FROM evaluations e WHERE e.submission_id=? AND ${reviewEvidence}`, sid)
    check(valid, 'INCOMPLETE_EVIDENCE', 409)
  }
  const cents = revoke ? null : adjust ? Math.round(b.final_score * 100) : r.proposed_cents
  if (adjust) check(cents >= 0 && cents <= 1000 && cents / 100 === b.final_score)
  const reason = adjust || revoke ? text(b.private_reason, 1500) : null
  const feedback = b.teacher_feedback === undefined ? null : text(b.teacher_feedback, 1500)
  const stmt = q(
    `INSERT INTO decisions
     (submission_id,actor_id,revision,decision,final_cents,teacher_feedback,private_reason,viva_confirmed,published_at)
     SELECT e.submission_id,?,?,?,?,?,?,?,unixepoch() FROM evaluations e
     WHERE e.submission_id=? AND (${revoke ? '1' : reviewEvidence})`,
    user.id,
    b.revision,
    b.decision,
    cents,
    feedback,
    reason,
    b.viva_confirmed ? 1 : 0,
    sid,
  )
  return save(
    [stmt],
    revoke ? { status: 'REVOKED' } : published({ ...r, final_cents: cents, teacher_feedback: feedback }),
    200,
    sid,
  )
}
const errors = {
  JUDGE_TIMEOUT: 'JUDGE_UNAVAILABLE',
  JUDGE_UNAVAILABLE: 'JUDGE_UNAVAILABLE',
  STATIC_TIMEOUT: 'STATIC_UNAVAILABLE',
  SIMILARITY_PROVIDER_ERROR: 'SIMILARITY_UNAVAILABLE',
  AI_RATE_LIMIT: 'AI_LIMIT_REACHED',
  FREE_TIER_UNVERIFIED: 'AI_ACCESS_UNVERIFIED',
  AI_OUTCOME_UNKNOWN: 'AI_RESULT_UNCONFIRMED',
  SYNTHETIC_SAMPLE_REQUIRED: 'INPUT_REVIEW_REQUIRED',
  LEASE_EXPIRED: 'PROCESSING_INTERRUPTED',
  INVALID_EVIDENCE: 'EVIDENCE_INVALID',
  WORKER_STORAGE_UNAVAILABLE: 'STORAGE_UNAVAILABLE',
  WORKER_ERROR: 'PROCESSING_ERROR',
}
const jobSql = `-- Internal read model. Project error_code via Job-errors.json before serialization.
WITH scope AS (
 SELECT b.id FROM deliveries d JOIN classes c ON c.id=d.class_id
 JOIN batches b ON b.delivery_id=d.id
 WHERE c.lecturer_id=?1 AND d.id=?2
), targets AS (
 SELECT j.id,f.language FROM scope s JOIN frozen f ON f.batch_id=s.id
 JOIN jobs j ON j.submission_id=f.submission_id
 WHERE j.stage IN ('JUDGE','STATIC','ASSESS','VIVA')
 UNION ALL
 SELECT j.id,j.language FROM scope s JOIN jobs j ON j.batch_id=s.id
 WHERE j.stage='SIMILARITY'
)
SELECT j.id AS job_id,j.stage,j.state,j.generation,t.language,j.submission_id,
 j.attempts,j.max_attempts,j.error_code,j.available_at
FROM targets t JOIN jobs j ON t.id=j.id
WHERE NOT EXISTS (SELECT 1 FROM jobs n WHERE n.job_key=j.job_key AND n.generation>j.generation)
 AND (?3 IS NULL OR j.stage=?3) AND (?4 IS NULL OR j.state=?4)
 AND (?5 IS NULL OR t.language=?5) AND (j.stage,j.id)>(?6,?7)
ORDER BY j.stage,j.id LIMIT ?8;
`
const blocker = (code) => errors[code] ?? 'PROCESSING_ERROR'
async function jobs(ctx, did) {
  const params = ctx.url.searchParams
  const stage = params.get('stage'),
    state = params.get('state'),
    language = params.get('language'),
    limit = Number(params.get('limit') ?? 25)
  check(Number.isInteger(limit) && limit > 0 && limit <= 100)
  check(stage === null || ['JUDGE', 'STATIC', 'SIMILARITY', 'ASSESS', 'VIVA'].includes(stage))
  check(state === null || ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'BLOCKED'].includes(state))
  check(language === null || ['cpp', 'python'].includes(language))
  const scope = [ctx.user.id, did, stage, state, language]
  const cursor = async (s, i) => s + '.' + i + '.' + (await hash(JSON.stringify([...scope, s, i])))
  let s = '',
    i = ''
  if (params.has('cursor')) {
    const raw = params.get('cursor')
    ;[s, i] = raw.split('.')
    check(raw.length <= 512 && i && raw === (await cursor(s, i)))
  }
  const rows = await ctx.all(jobSql, ...scope, s, i, limit + 1)
  const items = rows.slice(0, limit).map(({ submission_id, error_code, available_at, ...row }) => {
    const retry = row.state === 'QUEUED' && !!error_code
    return {
      ...row,
      submission_id: submission_id ?? undefined,
      recovery_action: retry ? 'AUTO_RETRY' : error_code ? 'CONTACT_SUPPORT' : 'NONE',
      reason_code: retry ? blocker(error_code) : undefined,
      next_retry_at: retry ? iso(available_at) : undefined,
      blocker_code: !retry && error_code ? blocker(error_code) : undefined,
    }
  })
  const last = items.at(-1)
  return json({
    items,
    next_cursor: rows.length > limit ? await cursor(last.stage, last.job_id) : undefined,
  })
}
