import { ApiError, reject, json, errorResponse, requireId, text, body, priorRequest, requestInsert, eventInsert, commit } from './v14-http.mjs'
import { membership, ownedClass } from './v14-membership.mjs'
import { deliveries } from './v14-deliveries.mjs'
import { results } from './v14-results.mjs'

async function route(req,db,user) {
  const url=new URL(req.url), path=url.pathname.slice('/api/v2'.length)
  if (url.search) reject()
  const role=['/classes/join','/deliveries/me'].includes(path) || /^\/deliveries\/[^/]+\/result\/me$/.test(path) ? 'STUDENT' : 'LECTURER'
  if (user.role!==role) reject(403,'FORBIDDEN')
  const memberResult=await membership(req,db,user,path)
  if (memberResult) return memberResult
  const deliveryResult=await deliveries(req,db,user,path)
  if (deliveryResult) return deliveryResult
  const result=await results(req,db,user,path)
  if (result) return result
  if (path==='/classes' && req.method==='GET') {
    return json(200,(await db.prepare('SELECT id,name FROM classes WHERE lecturer_id=? ORDER BY id').bind(user.id).all()).results)
  }
  if (path==='/classes' && req.method==='POST') {
    const input=await body(req,['name'])
    if (!text(input.name,200)) reject()
    const normalized={name:input.name.trim()}, replay=await priorRequest(db,req,user,normalized)
    if (replay.old) return json(201,await ownedClass(db,replay.old.resource_id,user))
    const id=crypto.randomUUID()
    await commit(db,user,replay,[requestInsert(db,user,replay,id,201),
      db.prepare('INSERT INTO classes(id,lecturer_id,name) VALUES (?,?,?)').bind(id,user.id,normalized.name),
      eventInsert(db,user,id,'CLASS_CREATED',replay)])
    return json(201,await ownedClass(db,replay.old?.resource_id ?? id,user))
  }
  const match=/^\/classes\/([^/]+)$/.exec(path)
  if (match && req.method==='PATCH') {
    const id=requireId(match[1])
    await ownedClass(db,id,user)
    const input=await body(req,['name'])
    if (!text(input.name,200)) reject()
    const row=await db.prepare('UPDATE classes SET name=?,revision=revision+1 WHERE id=? AND lecturer_id=? RETURNING id,name')
      .bind(input.name.trim(),id,user.id).first()
    if (!row) reject(404,'NOT_FOUND')
    return json(200,row)
  }
  reject(404,'NOT_FOUND')
}

export async function handleV14(req,db,user) {
  try { return await route(req,db,user) }
  catch(error) {
    return error instanceof ApiError ? errorResponse(error.status,error.code) : errorResponse(503,'SERVICE_UNAVAILABLE')
  }
}
