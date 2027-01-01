import { hash } from './core.mjs'

const submission = 'ae0f75b8-d77b-45c3-8c3e-1e2078a510ac'
export const kadaneVivaJobKey = 'VIVA:KADANE:QA:1:' + submission
const terminal = new Set(['FREE_TIER_UNVERIFIED','AI_RATE_LIMIT','INVALID_EVIDENCE','SYNTHETIC_SAMPLE_REQUIRED'])

export async function runKadaneVivaQa(db, service) {
  if (!service) return
  const claim = crypto.randomUUID()
  const q = (sql,...args) => db.prepare(sql).bind(...args)
  const source = await q(`SELECT s.source_code FROM submissions s JOIN frozen f ON f.submission_id=s.id
    JOIN scans sc ON sc.batch_id=f.batch_id AND sc.language=f.language
    WHERE s.id=? AND sc.external_id='scan_966f194b1fc0' AND sc.availability='AVAILABLE'
    AND sc.provider='GROUP11' AND s.source_sha256=f.source_sha256`,submission).first()
  if (!source) return
  const claimed = await q(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,attempts,max_attempts,
      fence,lease_until,lease_owner,provider)
    VALUES(?,?,1,'VIVA',?,'RUNNING',unixepoch(),1,1,1,unixepoch()+75,?,'GEMINI')
    ON CONFLICT(job_key,generation) DO NOTHING RETURNING id`,claim,kadaneVivaJobKey,submission,claim).first()
  if (!claimed) {
    await q(`UPDATE jobs SET state='FAILED',error_code='AI_OUTCOME_UNKNOWN',lease_until=NULL,lease_owner=NULL
      WHERE job_key=? AND state='RUNNING' AND lease_until<=unixepoch()`,kadaneVivaJobKey).run()
    return
  }
  const finish = (state, error, digest, payload) => q(`UPDATE jobs SET state=?,error_code=?,result_hash=?,evidence_json=?,lease_until=NULL,lease_owner=NULL
    WHERE id=? AND state='RUNNING' AND lease_owner=?`,state,error,digest,payload,claim,claim).run()
  try {
    const response = await service.fetch('https://gemini.internal/internal/viva/kadane-qa', {
      method:'POST',redirect:'error',signal:AbortSignal.timeout(48000),headers:{'Content-Type':'application/json'},
      body:JSON.stringify({excerpt:source.source_code.split('\n').slice(1,8).join('\n')}),
    })
    const report = await response.json()
    if (!response.ok) return finish('FAILED',terminal.has(report.code)?report.code:'AI_OUTCOME_UNKNOWN',null,null)
    if (report.provider!=='GEMINI' || report.model!=='gemini-3.1-flash-lite' ||
        !Array.isArray(report.questions) || report.questions.length<2 || report.questions.length>3)
      return finish('FAILED','INVALID_EVIDENCE',null,null)
    const payload = JSON.stringify({purpose:'KADANE_QA',provider:report.provider,model:report.model,questions:report.questions})
    return finish('SUCCEEDED',null,await hash(payload),payload)
  } catch {
    return finish('FAILED','AI_OUTCOME_UNKNOWN',null,null)
  }
}
