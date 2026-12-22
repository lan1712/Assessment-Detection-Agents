import { reject, json, requireId, text, body, digest, priorRequest, requestInsert, requestMarker, eventInsert, commit } from './v14-http.mjs'

export async function ownedClass(db,id,user) {
  const row=await db.prepare('SELECT id,name FROM classes WHERE id=? AND lecturer_id=?').bind(id,user.id).first()
  if (!row) reject(404,'NOT_FOUND')
  return row
}

export function studentCodes(values,minimum=0) {
  if (!Array.isArray(values) || values.length<minimum || values.length>200 || values.some(code=>!text(code,64))) reject()
  return [...new Set(values.map(code=>code.trim()))].sort()
}

export function studentsWhere(codes) {
  return {sql:`SELECT u.id FROM demo_users u JOIN demo_slots slot ON slot.username=u.username
    WHERE slot.role='STUDENT' AND u.student_code IN (SELECT value FROM json_each(?))`,args:[JSON.stringify(codes)]}
}

export async function membership(req,db,user,path) {
  if (path==='/classes/join' && req.method==='POST') {
    const input=await body(req,['join_code'])
    if (typeof input.join_code!=='string' || !/^[a-f0-9]{32}$/.test(input.join_code)) reject()
    const replay=await priorRequest(db,req,user,{join_code:input.join_code})
    const joined=async id=>{
      const row=await db.prepare(`SELECT c.id,c.name FROM classes c JOIN members m ON m.class_id=c.id
        WHERE c.id=? AND m.student_id=? AND m.active=1`).bind(id,user.id).first()
      if (!row) reject(404,'NOT_FOUND')
      return json(200,row)
    }
    if (replay.old) return joined(replay.old.resource_id)
    const hash=await digest(input.join_code)
    const classroom=await db.prepare('SELECT id FROM classes WHERE join_hash=? AND join_until>unixepoch()').bind(hash).first()
    if (!classroom) reject(404,'NOT_FOUND')
    const marker=requestMarker(user,replay,classroom.id)
    const result=await commit(db,user,replay,[
      requestInsert(db,user,replay,classroom.id,200,'EXISTS(SELECT 1 FROM classes WHERE id=? AND join_hash=? AND join_until>unixepoch())',
        [classroom.id,hash]),
      db.prepare(`INSERT INTO members(class_id,student_id,active)
        SELECT id,?,1 FROM classes WHERE id=? AND join_hash=? AND join_until>unixepoch() AND ${marker.sql}
        ON CONFLICT(class_id,student_id) DO UPDATE SET active=1 RETURNING student_id`)
        .bind(user.id,classroom.id,hash,...marker.args),
      eventInsert(db,user,classroom.id,'CLASS_JOINED',replay),
    ])
    if (result && !result[0].results.length) reject(404,'NOT_FOUND')
    return joined(replay.old?.resource_id ?? classroom.id)
  }
  const match=/^\/classes\/([^/]+)\/(members|join-code)$/.exec(path)
  if (!match) return
  const id=requireId(match[1])
  await ownedClass(db,id,user)
  if (match[2]==='members' && req.method==='GET') {
    return json(200,(await db.prepare(`SELECT u.id student_id,u.student_code,u.display_name
      FROM members m JOIN demo_users u ON u.id=m.student_id JOIN classes c ON c.id=m.class_id
      WHERE c.id=? AND c.lecturer_id=? AND m.active=1 ORDER BY u.student_code,u.id`).bind(id,user.id).all()).results)
  }
  if (match[2]==='members' && req.method==='POST') {
    const input=await body(req,['action','student_codes'])
    if (!['ADD','REMOVE'].includes(input.action)) reject()
    const codes=studentCodes(input.student_codes,1), students=studentsWhere(codes)
    const replay=await priorRequest(db,req,user,{action:input.action,student_codes:codes})
    if (!replay.old) {
      const marker=requestMarker(user,replay,id)
      const guard=`EXISTS(SELECT 1 FROM classes WHERE id=? AND lecturer_id=?) AND (SELECT count(*) FROM (${students.sql}))=?`
      const result=await commit(db,user,replay,[
        requestInsert(db,user,replay,id,200,guard,[id,user.id,...students.args,codes.length]),
        db.prepare(`INSERT INTO members(class_id,student_id,active) SELECT ?,id,? FROM (${students.sql})
          WHERE ${marker.sql} ON CONFLICT(class_id,student_id) DO UPDATE SET active=excluded.active RETURNING student_id`)
          .bind(id,input.action==='ADD'?1:0,...students.args,...marker.args),
        db.prepare(`UPDATE classes SET revision=revision+1 WHERE id=? AND lecturer_id=? AND ${marker.sql} RETURNING id`)
          .bind(id,user.id,...marker.args),
        eventInsert(db,user,id,'MEMBERS_'+input.action,replay),
      ])
      if (result && !result[0].results.length) reject(422,'INVALID_REQUEST')
    }
    await ownedClass(db,id,user)
    // Number of distinct registered students whose requested membership state is set.
    return json(200,{affected:codes.length})
  }
  if (match[2]==='join-code' && req.method==='POST') {
    await body(req,[],[],true)
    const replay=await priorRequest(db,req,user,{})
    if (replay.old) reject(409,'JOIN_CODE_ALREADY_ISSUED')
    const code=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
    const marker=requestMarker(user,replay,id)
    const result=await commit(db,user,replay,[
      requestInsert(db,user,replay,id,200,'EXISTS(SELECT 1 FROM classes WHERE id=? AND lecturer_id=?)',[id,user.id]),
      db.prepare(`UPDATE classes SET join_hash=?,join_until=unixepoch()+86400,revision=revision+1
        WHERE id=? AND lecturer_id=? AND ${marker.sql} RETURNING id`).bind(await digest(code),id,user.id,...marker.args),
      eventInsert(db,user,id,'JOIN_CODE_ISSUED',replay),
    ])
    if (replay.old) reject(409,'JOIN_CODE_ALREADY_ISSUED')
    if (!result[0].results.length) reject(404,'NOT_FOUND')
    return json(200,{join_code:code})
  }
}
