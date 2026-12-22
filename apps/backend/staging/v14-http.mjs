export class ApiError extends Error {
  constructor(status, code) { super(code); this.status=status; this.code=code }
}
export const reject = (status=400, code='INVALID_REQUEST') => { throw new ApiError(status,code) }
export const json = (status, body) => Response.json(body, {
  status, headers: {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},
})
export const errorResponse = (status, code) => json(status,{code,request_id:crypto.randomUUID()})
export const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
export const requireId = value => { if (!uuid(value)) reject(); return value }
export const text = (value, max) => typeof value==='string' && value.trim().length>0 && value.length<=max
export async function digest(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}
export async function body(req, required, optional=[], allowEmpty=false) {
  if (!req.body) { if (allowEmpty) return {}; reject() }
  const isJson=req.headers.get('Content-Type')?.split(';')[0].trim() === 'application/json'
  if (!isJson && !allowEmpty) reject()
  const reader=req.body.getReader(), chunks=[]
  let size=0
  try {
    for (;;) {
      const {done,value}=await reader.read()
      if (done) break
      size+=value.byteLength
      if (size>16384) { await reader.cancel(); reject(413,'PAYLOAD_TOO_LARGE') }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  if (size===0 && allowEmpty) return {}
  if (!isJson) reject()
  let input
  try { input=JSON.parse(await new Blob(chunks).text()) } catch { reject() }
  if (!input || Array.isArray(input) || typeof input!=='object' ||
      required.some(key=>!(key in input)) || Object.keys(input).some(key=>![...required,...optional].includes(key))) reject()
  return input
}

export async function priorRequest(db, req, user, input) {
  const key=requireId(req.headers.get('Idempotency-Key'))
  const methodPath=req.method+' '+new URL(req.url).pathname
  // Inputs have already been normalized by the operation before hashing.
  const hash=await digest(JSON.stringify(input))
  const old=await db.prepare('SELECT body_hash,resource_id,http_status FROM requests WHERE actor_id=? AND method_path=? AND idem_key=?')
    .bind(user.id,methodPath,key).first()
  if (old && old.body_hash!==hash) reject(409,'IDEMPOTENCY_CONFLICT')
  return {old,key,methodPath,hash}
}

export function requestInsert(db, user, replay, resourceId, status, guard='1', args=[]) {
  return db.prepare(`INSERT INTO requests(actor_id,method_path,idem_key,body_hash,resource_id,http_status,created_at)
    SELECT ?,?,?,?,?,?,unixepoch() WHERE ${guard} RETURNING resource_id`)
    .bind(user.id,replay.methodPath,replay.key,replay.hash,resourceId,status,...args)
}

export function eventInsert(db, user, resourceId, action, replay) {
  return db.prepare(`INSERT INTO events(id,actor_id,resource_id,action,occurred_at,request_id)
    SELECT ?,?,?,?,unixepoch(),? WHERE EXISTS(
      SELECT 1 FROM requests WHERE actor_id=? AND method_path=? AND idem_key=? AND resource_id=? AND body_hash=?)`)
    .bind(crypto.randomUUID(),user.id,resourceId,action,replay.key,user.id,replay.methodPath,replay.key,resourceId,replay.hash)
}

export function requestMarker(user,replay,resourceId) {
  return { sql:'EXISTS(SELECT 1 FROM requests WHERE actor_id=? AND method_path=? AND idem_key=? AND resource_id=? AND body_hash=?)',
    args:[user.id,replay.methodPath,replay.key,resourceId,replay.hash] }
}

// A duplicate first statement aborts the whole D1 batch. Reconcile only that key;
// all other storage failures remain failures and never retry the business write.
export async function commit(db, user, replay, statements) {
  try { return await db.batch(statements) }
  catch {
    const old=await db.prepare('SELECT body_hash,resource_id,http_status FROM requests WHERE actor_id=? AND method_path=? AND idem_key=?')
      .bind(user.id,replay.methodPath,replay.key).first()
    if (!old) reject(503,'SERVICE_UNAVAILABLE')
    if (old.body_hash!==replay.hash) reject(409,'IDEMPOTENCY_CONFLICT')
    replay.old=old
    return null
  }
}
