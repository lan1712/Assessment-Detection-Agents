import { reject, json, requireId } from './v14-http.mjs'

const publicBlockers={
  JUDGE_TIMEOUT:'JUDGE_UNAVAILABLE',JUDGE_UNAVAILABLE:'JUDGE_UNAVAILABLE',STATIC_TIMEOUT:'STATIC_UNAVAILABLE',
  SIMILARITY_PROVIDER_ERROR:'SIMILARITY_UNAVAILABLE',AI_RATE_LIMIT:'AI_LIMIT_REACHED',
  FREE_TIER_UNVERIFIED:'AI_ACCESS_UNVERIFIED',AI_OUTCOME_UNKNOWN:'AI_RESULT_UNCONFIRMED',
  SYNTHETIC_SAMPLE_REQUIRED:'INPUT_REVIEW_REQUIRED',LEASE_EXPIRED:'PROCESSING_INTERRUPTED',
  INVALID_EVIDENCE:'EVIDENCE_INVALID',WORKER_STORAGE_UNAVAILABLE:'STORAGE_UNAVAILABLE',WORKER_ERROR:'PROCESSING_ERROR',
}

// These are one statement's snapshot, including the authorization and DB-clock views.
// Worker owns ready/hash validation and invalidates ready before creating a new generation.
function query(student) {
  const jobScope=`((j.submission_id=s.id AND j.stage IN('JUDGE','STATIC','ASSESS','VIVA')) OR
    (j.stage='SIMILARITY' AND j.batch_id=f.batch_id AND j.language=f.language))
    AND NOT EXISTS(SELECT 1 FROM jobs newer WHERE newer.job_key=j.job_key AND newer.generation>j.generation)`
  return `SELECT d.id delivery_id,s.id submission_id,s.language,s.student_id,u.student_code,
    e.revision evaluation_revision,e.proposed_cents,e.risk,e.ai_feedback,e.ready,e.held,
    scan.availability,scan.reason,
    pub.submission_id published,pub.final_cents,pub.teacher_feedback,pub.decision publication_method,
    last.decision last_decision,last.revision last_revision,
    wait.submission_id waiting,candidate.submission_id candidate,
    (SELECT j.error_code FROM jobs j WHERE ${jobScope} AND j.state IN('FAILED','BLOCKED')
      ORDER BY CASE j.stage WHEN 'JUDGE' THEN 1 WHEN 'STATIC' THEN 2 WHEN 'SIMILARITY' THEN 3
        WHEN 'ASSESS' THEN 4 ELSE 5 END,j.id LIMIT 1) blocker,
    EXISTS(SELECT 1 FROM jobs j WHERE ${jobScope}) has_jobs,
    EXISTS(SELECT 1 FROM jobs j WHERE ${jobScope} AND j.stage='ASSESS') has_assess,
    (SELECT max(p.percent_bp) FROM pairs p WHERE p.batch_id=f.batch_id AND p.language=f.language
      AND (p.left_id=s.id OR p.right_id=s.id)) max_similarity_bp
    FROM deliveries d JOIN classes c ON c.id=d.class_id
    LEFT JOIN submissions s ON s.delivery_id=d.id ${student?'AND s.student_id=?':''}
    LEFT JOIN demo_users u ON u.id=s.student_id
    LEFT JOIN frozen f ON f.submission_id=s.id AND f.delivery_id=d.id AND f.source_sha256=s.source_sha256
    LEFT JOIN scans scan ON scan.batch_id=f.batch_id AND scan.language=f.language
    LEFT JOIN evaluations e ON e.submission_id=f.submission_id
    LEFT JOIN current_publications pub ON pub.submission_id=e.submission_id
    LEFT JOIN decisions last ON last.submission_id=e.submission_id AND last.revision=(
      SELECT max(p.revision) FROM decisions p WHERE p.submission_id=e.submission_id)
    LEFT JOIN waiting_deadline wait ON wait.submission_id=e.submission_id
    LEFT JOIN publication_candidates candidate ON candidate.submission_id=e.submission_id
    WHERE d.id=? AND ${student?
      'EXISTS(SELECT 1 FROM recipients r WHERE r.delivery_id=d.id AND r.student_id=?)':'c.lecturer_id=?'}
    ORDER BY s.id`
}

function state(row) {
  if (row.published) return 'PUBLISHED'
  if (row.last_decision==='REVOKE') return 'PENDING_REVIEW'
  if (row.waiting) return 'WAITING_DEADLINE'
  if (row.candidate) return 'GRADING'
  if (row.blocker) return 'FAILED'
  if (row.held) return 'HELD'
  if (['WAITING','PARTIAL'].includes(row.availability) || row.reason==='PROVIDER_ERROR') return 'WAITING_SIMILARITY'
  if (row.ready && row.reason==='NO_PEER') return 'PENDING_REVIEW'
  if (row.ready && row.availability==='AVAILABLE') {
    if (row.risk==='high') return 'MEET_LECTURER'
    if (row.risk==='medium') return 'PENDING_REVIEW'
  }
  if (row.has_assess || row.ready) return 'GRADING'
  return row.has_jobs ? 'PROCESSING' : 'SUBMITTED'
}

function gradebookRow(row) {
  const status=state(row)
  const result={submission_id:row.submission_id,language:row.language,student_id:row.student_id,
    student_code:row.student_code,revision:row.last_revision===null ? row.evaluation_revision??0 : row.last_revision+1,
    status,held:row.held===1}
  if (row.proposed_cents!==null) result.proposed_score=row.proposed_cents/100
  if (row.ready!==null) result.risk=row.availability==='AVAILABLE' ? row.risk : null
  if (status==='PUBLISHED') {
    result.final_score=row.final_cents/100
    result.publication_method=row.publication_method
  } else if (row.last_decision==='REVOKE') result.publication_method='REVOKE'
  if (status==='FAILED' && row.blocker) result.blocker_code=publicBlockers[row.blocker] ?? 'PROCESSING_ERROR'
  if (row.reason && status!=='WAITING_DEADLINE') result.reason=row.reason
  if (row.availability==='AVAILABLE' && row.max_similarity_bp!==null) result.max_similarity=row.max_similarity_bp/100
  return result
}

export async function results(req,db,user,path) {
  const match=/^\/deliveries\/([^/]+)\/(result\/me|gradebook)$/.exec(path)
  if (!match || req.method!=='GET') return
  const id=requireId(match[1]), student=match[2]==='result/me'
  const args=student?[user.id,id,user.id]:[id,user.id]
  const rows=(await db.prepare(query(student)).bind(...args).all()).results
  if (!rows.length) reject(404,'NOT_FOUND')
  if (!student) return json(200,rows.filter(row=>row.submission_id!==null).map(gradebookRow))
  const row=rows[0]
  if (!row.submission_id) reject(404,'NOT_FOUND')
  const status=state(row)
  if (status!=='PUBLISHED') return json(200,{status})
  const result={status,final_score:row.final_cents/100,ai_feedback:row.ai_feedback}
  if (row.teacher_feedback) result.teacher_feedback=row.teacher_feedback
  return json(200,result)
}
