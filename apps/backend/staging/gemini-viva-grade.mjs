import { hash, id } from './core.mjs'
import { checkedQuestions } from './gemini-viva-qa.mjs'

export function vivaSample(samples, delivery, language, digest) {
  if (!Array.isArray(samples)) return
  return samples.find(sample => sample?.delivery_id === delivery && sample.language === language &&
    sample.source_sha256 === digest && Number.isInteger(sample.from_line) &&
    Number.isInteger(sample.to_line) && sample.from_line >= 1 &&
    sample.to_line >= sample.from_line && sample.to_line - sample.from_line < 100)
}

const errors = ['FREE_TIER_UNVERIFIED', 'SYNTHETIC_SAMPLE_REQUIRED', 'INVALID_EVIDENCE', 'AI_RATE_LIMIT']
export async function dispatchGeminiViva(ctx, settings) {
  if (!settings?.service || !Array.isArray(settings.samples)) return
  const { q, one, db } = ctx
  await q(`UPDATE jobs SET state='BLOCKED',error_code='AI_OUTCOME_UNKNOWN',lease_until=NULL,lease_owner=NULL
    WHERE stage='VIVA' AND provider='GEMINI' AND state='RUNNING' AND lease_until<=unixepoch()
      AND job_key='VIVA:'||submission_id`).run()
  const lease = id()
  const job = await one(`UPDATE jobs SET state='RUNNING',attempts=1,fence=fence+1,lease_owner=?,lease_until=unixepoch()+75
    WHERE id=(SELECT id FROM jobs WHERE stage='VIVA' AND provider='GEMINI' AND state='QUEUED'
      AND attempts=0 AND available_at<=unixepoch() AND job_key='VIVA:'||submission_id ORDER BY available_at,id LIMIT 1)
    AND state='QUEUED' RETURNING *`, lease)
  if (!job) return
  const claimed = "id=? AND state='RUNNING' AND lease_owner=? AND lease_until>unixepoch()"
  const block = code => q(`UPDATE jobs SET state='BLOCKED',error_code=?,lease_until=NULL,lease_owner=NULL WHERE ${claimed}`,
    code, job.id, lease).run()
  const current = await one(`SELECT s.delivery_id,s.language,s.source_code,f.source_sha256,e.revision
    FROM frozen f JOIN submissions s ON s.id=f.submission_id JOIN evaluations e ON e.submission_id=s.id
    JOIN scans sc ON sc.batch_id=f.batch_id AND sc.language=f.language
    WHERE s.id=? AND s.source_sha256=f.source_sha256 AND e.risk='high' AND e.ready=0
    AND sc.availability='AVAILABLE' AND NOT EXISTS(
      SELECT 1 FROM jobs j WHERE j.job_key=? AND j.generation>?)`, job.submission_id, job.job_key, job.generation)
  const sample = current && vivaSample(settings.samples, current.delivery_id, current.language, current.source_sha256)
  if (!sample || await hash(current.source_code) !== current.source_sha256) return block('SYNTHETIC_SAMPLE_REQUIRED')
  const { from_line, to_line } = sample
  const pair = await one(`SELECT p.left_id,p.left_lines,p.right_lines FROM pairs p JOIN frozen f ON f.batch_id=p.batch_id AND f.language=p.language
    WHERE f.submission_id=? AND p.percent_bp=10000 AND (p.left_id=f.submission_id OR p.right_id=f.submission_id) LIMIT 1`,job.submission_id)
  if (!pair || !JSON.parse(pair.left_id===job.submission_id?pair.left_lines:pair.right_lines)
    .some(range=>range.from_line<=from_line && range.to_line>=to_line)) return block('INVALID_EVIDENCE')
  const lines = current.source_code.replaceAll('\r\n','\n').split('\n')
  if (lines.length < to_line) return block('INVALID_EVIDENCE')
  let report
  try {
    const response = await settings.service.fetch('https://gemini.internal/internal/viva/approved', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(48000),
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({language:current.language,from_line,to_line,excerpt:lines.slice(from_line-1,to_line).join('\n')}),
    })
    report = await response.json()
    if (!response.ok) return block(errors.includes(report?.code) ? report.code : 'AI_OUTCOME_UNKNOWN')
  } catch {
    return block('AI_OUTCOME_UNKNOWN')
  }
  let questions
  try {
    if (report.provider !== 'GEMINI' || report.model !== 'gemini-3.1-flash-lite') throw Error('provider')
    questions = checkedQuestions(report.questions, from_line, to_line)
  } catch {
    return block('INVALID_EVIDENCE')
  }
  const payload = JSON.stringify({
    model:report.model, source_sha256:current.source_sha256, questions:questions.length,
    source_excerpt:{from_line,to_line},
  })
  const guard = `EXISTS(SELECT 1 FROM jobs WHERE ${claimed}) AND EXISTS(
    SELECT 1 FROM evaluations WHERE submission_id=? AND revision=? AND risk='high' AND ready=0)`
  const bound = [job.id,lease,job.submission_id,current.revision]
  await db.batch([
    ...questions.map(({question,expected_answer,evidence_lines},i)=>q(
      `INSERT INTO viva(submission_id,ordinal,question,expected_answer,evidence_lines) SELECT ?,?,?,?,? WHERE ${guard}`,
      job.submission_id,i+1,question,expected_answer,JSON.stringify(evidence_lines),...bound)),
    q(`UPDATE jobs SET state='SUCCEEDED',result_hash=?,evidence_json=?,lease_until=NULL,lease_owner=NULL
      WHERE ${claimed} AND EXISTS(SELECT 1 FROM evaluations WHERE submission_id=? AND revision=? AND ready=0)`,
      await hash(JSON.stringify(questions)),payload,...bound),
    q(`UPDATE evaluations SET ready=1 WHERE submission_id=? AND revision=? AND ready=0
      AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND state='SUCCEEDED')`,job.submission_id,current.revision,job.id),
  ])
}
