import { reject, json, requireId, body, priorRequest, requestInsert, requestMarker, eventInsert, commit } from './v14-http.mjs'
import { ownedClass, studentCodes, studentsWhere } from './v14-membership.mjs'

function unixTime(value) {
  if (typeof value!=='string') reject()
  const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.0{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value)
  if (!parts) reject()
  const [,year,month,day,hour,minute,second,zone]=parts
  if (+month<1 || +month>12 || +day<1 || +day>new Date(Date.UTC(+year,+month,0)).getUTCDate() ||
      +hour>23 || +minute>59 || +second>59 || (zone!=='Z' && (+zone.slice(1,3)>23 || +zone.slice(4)>59))) reject()
  const result=Date.parse(value)/1000
  if (!Number.isSafeInteger(result) || result<0) reject()
  return result
}

const deliveryColumns=`d.id,d.class_id,d.revision_id,d.revision,d.mode,d.opens_at,d.deadline_at,
  CASE WHEN d.status IN('SCHEDULED','OPEN') THEN
    CASE WHEN unixepoch()>=d.deadline_at THEN 'CLOSED' WHEN unixepoch()>=d.opens_at THEN 'OPEN' ELSE 'SCHEDULED' END
    ELSE d.status END status`
function dto(row) {
  return {id:row.id,class_id:row.class_id,revision_id:row.revision_id,revision:row.revision,status:row.status,
    opens_at:new Date(row.opens_at*1000).toISOString(),deadline_at:new Date(row.deadline_at*1000).toISOString(),mode:row.mode}
}
async function ownedDelivery(db,id,user) {
  const row=await db.prepare(`SELECT ${deliveryColumns} FROM deliveries d JOIN classes c ON c.id=d.class_id
    WHERE d.id=? AND c.lecturer_id=?`).bind(id,user.id).first()
  if (!row) reject(404,'NOT_FOUND')
  return dto(row)
}

export async function deliveries(req,db,user,path) {
  const match=/^\/classes\/([^/]+)\/deliveries$/.exec(path)
  if (match && req.method==='GET') {
    const id=requireId(match[1])
    await ownedClass(db,id,user)
    const rows=await db.prepare(`SELECT ${deliveryColumns} FROM deliveries d JOIN classes c ON c.id=d.class_id
      WHERE c.id=? AND c.lecturer_id=? ORDER BY d.opens_at,d.id`).bind(id,user.id).all()
    return json(200,rows.results.map(dto))
  }
  if (path==='/deliveries/me' && req.method==='GET') {
    const rows=await db.prepare(`SELECT ${deliveryColumns} FROM deliveries d JOIN recipients r ON r.delivery_id=d.id
      WHERE r.student_id=? ORDER BY d.opens_at,d.id`).bind(user.id).all()
    return json(200,rows.results.map(dto))
  }
  if (path!=='/deliveries' || req.method!=='POST') return
  const input=await body(req,['class_id','revision_id','mode','opens_at','deadline_at'],['student_codes'])
  const classId=requireId(input.class_id), revisionId=requireId(input.revision_id)
  await ownedClass(db,classId,user)
  const revision=await db.prepare(`SELECT r.approved_at FROM revisions r JOIN assessments a ON a.id=r.assessment_id
    WHERE r.id=? AND a.lecturer_id=?`).bind(revisionId,user.id).first()
  if (!revision) reject(404,'NOT_FOUND')
  if (revision.approved_at===null) reject(422,'TEST_NOT_APPROVED')
  if (!['AUTO','MANUAL'].includes(input.mode)) reject()
  const opens=unixTime(input.opens_at), deadline=unixTime(input.deadline_at)
  if (opens>=deadline) reject()
  const codes=studentCodes(input.student_codes === undefined ? [] : input.student_codes), students=studentsWhere(codes)
  const normalized={class_id:classId,revision_id:revisionId,mode:input.mode,opens_at:opens,deadline_at:deadline,student_codes:codes}
  const replay=await priorRequest(db,req,user,normalized)
  if (replay.old) return json(201,await ownedDelivery(db,replay.old.resource_id,user))
  if (!(await db.prepare('SELECT unixepoch()<? valid').bind(deadline).first()).valid) reject()
  const id=crypto.randomUUID(), marker=requestMarker(user,replay,id)
  // Read membership and direct recipients in the write transaction, not in an earlier snapshot.
  const recipients=`SELECT u.id,
    CASE WHEN EXISTS(SELECT 1 FROM members m WHERE m.class_id=? AND m.student_id=u.id AND m.active=1)
      THEN CASE WHEN u.id IN (${students.sql}) THEN 'BOTH' ELSE 'CLASS' END ELSE 'DIRECT' END origin
    FROM demo_users u JOIN demo_slots slot ON slot.username=u.username WHERE slot.role='STUDENT'
      AND (EXISTS(SELECT 1 FROM members m WHERE m.class_id=? AND m.student_id=u.id AND m.active=1)
      OR u.id IN (${students.sql}))`
  const recipientArgs=[classId,...students.args,classId,...students.args]
  const guard=`EXISTS(SELECT 1 FROM classes c JOIN revisions r ON r.id=? JOIN assessments a ON a.id=r.assessment_id
    WHERE c.id=? AND c.lecturer_id=? AND a.lecturer_id=c.lecturer_id AND r.approved_at IS NOT NULL)
    AND unixepoch()<? AND (SELECT count(*) FROM (${students.sql}))=? AND EXISTS(${recipients})`
  const guardArgs=[revisionId,classId,user.id,deadline,...students.args,codes.length,...recipientArgs]
  const result=await commit(db,user,replay,[
    requestInsert(db,user,replay,id,201,guard,guardArgs),
    db.prepare(`INSERT INTO deliveries(id,class_id,revision_id,opens_at,deadline_at,mode,status)
      SELECT ?,?,?,?,?,?,CASE WHEN unixepoch()>=? THEN 'OPEN' ELSE 'SCHEDULED' END WHERE ${marker.sql} RETURNING id`)
      .bind(id,classId,revisionId,opens,deadline,input.mode,opens,...marker.args),
    db.prepare(`INSERT INTO recipients(delivery_id,student_id,origin)
      SELECT ?,target.id,target.origin FROM (${recipients}) target WHERE ${marker.sql} RETURNING student_id`)
      .bind(id,...recipientArgs,...marker.args),
    eventInsert(db,user,id,'DELIVERY_CREATED',replay),
  ])
  if (result && !result[0].results.length) reject(422,'INVALID_REQUEST')
  return json(201,await ownedDelivery(db,replay.old?.resource_id ?? id,user))
}
