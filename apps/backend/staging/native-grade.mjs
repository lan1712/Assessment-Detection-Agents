import { hash, id } from './core.mjs'
import { variant } from './simulation.mjs'

// Persist the job in the freeze transaction. No cron can see a native batch without its jobs.
export function reserveGrades(q, batch, list) {
  return list.map((row) =>
    q(
      `INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,provider)
     SELECT ?,?,1,'JUDGE',submission_id,'QUEUED',unixepoch(),1,'NATIVE'
     FROM frozen WHERE batch_id=? AND submission_id=? AND source_sha256=?`,
      id(),
      'JUDGE:' + row.id,
      batch,
      row.id,
      row.source_sha256,
    ),
  )
}

export async function gradePayload(ctx, job, epoch) {
  const row = await ctx.one(
    `SELECT s.language,s.source_code,s.revision_id,f.source_sha256,r.statement
    FROM frozen f JOIN submissions s ON s.id=f.submission_id JOIN revisions r ON r.id=s.revision_id
    WHERE f.submission_id=? AND r.approved_at IS NOT NULL AND s.source_sha256=f.source_sha256`,
    job.submission_id,
  )
  if (
    !row ||
    variant(row.statement, row.language, row.source_code) < 0 ||
    (await hash(row.source_code)) !== row.source_sha256
  )
    throw Error('Invalid frozen submission')
  const cases = await ctx.all(
    `SELECT id test_case_id,input,expected_output,'1.00' weight
    FROM tests WHERE revision_id=? AND selected=1 AND verified=1 ORDER BY ordinal LIMIT 31`,
    row.revision_id,
  )
  if (!cases.length || cases.length > 30) throw Error('Invalid test set')
  return {
    schema_version: '1.1',
    job_id: job.id,
    submission_id: job.submission_id,
    generation: job.generation,
    fencing_token: String(job.fence),
    deployment_epoch: epoch,
    source_sha256: row.source_sha256,
    test_set_hash: await hash(JSON.stringify(cases)),
    language: row.language,
    source_code: row.source_code,
    resource_profile: row.language + '-v1',
    test_cases: cases,
  }
}

function verifiedSummary(p, result) {
  const data = result?.data
  if (result?.success !== true || !data) return
  for (const k of [
    'schema_version',
    'job_id',
    'submission_id',
    'generation',
    'fencing_token',
    'deployment_epoch',
    'source_sha256',
    'test_set_hash',
    'resource_profile',
  ])
    if (data[k] !== p[k]) return
  const total = p.test_cases.length
  const tests = data.test_results
  if (!Array.isArray(tests) || tests.length !== total || data.total_tests !== total) return
  const ce = data.compilation_status === 'CE'
  if (!ce && data.compilation_status !== 'SUCCESS') return
  let passed = 0,
    overall = ce ? 'CE' : 'AC'
  for (const [i, t] of tests.entries()) {
    if (t?.test_case_id !== p.test_cases[i].test_case_id) return
    if (ce ? t.verdict !== 'NOT_RUN' : !['AC', 'WA', 'TLE', 'MLE', 'RE', 'OLE'].includes(t.verdict))
      return
    if (t.verdict === 'AC') passed++
    else if (overall === 'AC') overall = t.verdict
  }
  if (
    data.overall_verdict !== overall ||
    data.passed_tests !== passed ||
    data.passed_weight !== passed.toFixed(2) ||
    data.total_weight !== total.toFixed(2)
  )
    return
  return {
    overall_verdict: overall,
    passed_tests: passed,
    total_tests: total,
    test_set_hash: p.test_set_hash,
  }
}

// One attempt only. An ambiguous timeout must never launch a second sandbox.
export async function dispatchGrade(ctx, judge, requestId = id()) {
  const delivery = judge?.delivery
  if (!delivery) return
  const scope = 'SELECT submission_id FROM frozen WHERE delivery_id=?'
  await ctx
    .q(
      `UPDATE jobs SET state='BLOCKED',error_code='LEASE_EXPIRED',lease_owner=NULL,lease_until=NULL
    WHERE provider='NATIVE' AND stage='JUDGE' AND state='RUNNING' AND lease_until<=unixepoch()
    AND submission_id IN (${scope})`,
      delivery,
    )
    .run()
  const job = await ctx.one(
    `UPDATE jobs SET state='RUNNING',lease_owner=?,lease_until=unixepoch()+120,
    attempts=attempts+1,fence=fence+1 WHERE id=(SELECT id FROM jobs WHERE provider='NATIVE'
    AND stage='JUDGE' AND state='QUEUED' AND attempts=0 AND submission_id IN (${scope})
    ORDER BY available_at,id LIMIT 1) AND state='QUEUED' RETURNING *`,
    requestId,
    delivery,
  )
  if (!job) return
  let failure = 'JUDGE_UNAVAILABLE',
    summary
  if (
    judge.service &&
    judge.key &&
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(judge.epoch)
  ) {
    try {
      failure = 'INVALID_EVIDENCE'
      const payload = await gradePayload(ctx, job, judge.epoch)
      const body = JSON.stringify(payload)
      if (new TextEncoder().encode(body).length > 4194304) throw Error('Too large')
      failure = 'JUDGE_TIMEOUT'
      const res = await judge.service.fetch('http://judge.internal/internal/v1/judge', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(90000),
        headers: {
          'Content-Type': 'application/json',
          'X-Request-ID': requestId,
          'X-Internal-API-Key': judge.key,
        },
        body,
      })
      failure = res.status === 200 ? 'INVALID_EVIDENCE' : 'JUDGE_UNAVAILABLE'
      if (res.status === 200) summary = verifiedSummary(payload, await res.json())
    } catch {
      /* Never persist source, raw responses or exception text. */
    }
  }
  const evidence = JSON.stringify({
    request_id: requestId,
    job_id: job.id,
    submission_id: job.submission_id,
    ...summary,
  })
  await ctx
    .q(
      `UPDATE jobs SET state=?,error_code=?,result_hash=?,evidence_json=?,lease_owner=NULL,lease_until=NULL
    WHERE id=? AND generation=? AND fence=? AND state='RUNNING' AND lease_owner=? AND lease_until>unixepoch()`,
      summary ? 'SUCCEEDED' : 'BLOCKED',
      summary ? null : failure,
      summary ? await hash(evidence) : null,
      evidence,
      job.id,
      job.generation,
      job.fence,
      requestId,
    )
    .run()
}
