export const id = () => crypto.randomUUID()
export const now = () => Math.floor(Date.now() / 1000)
export const iso = (n) => new Date(n * 1000).toISOString()
export const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
export const error = (code, status) => json({ code, request_id: id() }, status)
export function check(ok, code = 'INVALID_REQUEST', status = 400) {
  if (!ok) throw error(code, status)
}
export function found(row) {
  check(row, 'NOT_FOUND', 404)
  return row
}
export function text(v, n = 160) {
  check(typeof v === 'string' && v.trim() && v.length <= n)
  return v.trim()
}
export function date(v) {
  check(typeof v === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)))
  return Math.floor(Date.parse(v) / 1000)
}
export async function hash(s) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, '0')).join('')
}
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v
export function query(db) {
  const q = (s, ...a) => (a.length ? db.prepare(s).bind(...a) : db.prepare(s))
  return { db, q, one: (...a) => q(...a).first(), all: async (...a) => (await q(...a).all()).results }
}
export async function input(req, file) {
  if (!req.body) return {}
  const reader = req.body.getReader(),
    chunks = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    check(size <= 300 * 1024, 'LIMIT_REACHED', 413)
    chunks.push(value)
  }
  const raw = new Response(new Blob(chunks), {
    headers: { 'content-type': req.headers.get('content-type') || '' },
  })
  try {
    if (file) {
      const form = await raw.formData(),
        language = form.get('language'),
        upload = form.get('file')
      check(
        [...form.keys()].length === 2 &&
          upload instanceof File &&
          upload.size > 0 &&
          upload.size <= 262144,
      )
      check(
        (language === 'python' && upload.name.endsWith('.py')) ||
          (language === 'cpp' && upload.name.endsWith('.cpp')),
        'LANGUAGE_MISMATCH',
        422,
      )
      return {
        language,
        source_code: new TextDecoder('utf8', { fatal: true, ignoreBOM: typeof __LOCAL_GRID_FIXTURES__ !== 'undefined' }).decode(await upload.arrayBuffer()),
      }
    }
    check(req.headers.get('content-type')?.split(';')[0] === 'application/json')
    const body = await raw.json()
    check(body && typeof body === 'object' && !Array.isArray(body))
    return body
  } catch (e) {
    if (e instanceof Response) throw e
    throw error('INVALID_REQUEST', 400)
  }
}
export function fields(body, keys) {
  check(Object.keys(body).every((k) => keys.split(' ').includes(k)))
}
export async function writeContext(ctx, req, path, body) {
  const { one, q, db, user } = ctx
  const key = req.headers.get('Idempotency-Key')
  const post = req.method === 'POST'
  if (post) check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key))
  const scope = [user.id, req.method + ' ' + path, key]
  const digest = post
    ? await hash(JSON.stringify(canonical(ctx.gemini ? { approval: ctx.gemini.approval, body } : body)))
    : null
  const replay = async () => {
    if (!post) return
    const row = await one(
      'SELECT * FROM requests WHERE actor_id=? AND method_path=? AND idem_key=?',
      ...scope,
    )
    if (!row) return
    check(row.body_hash === digest, 'IDEMPOTENCY_CONFLICT', 409)
    check(!path.endsWith('/join-code'), 'CODE_ALREADY_ISSUED', 409)
    check(!path.endsWith('/review'), 'ALREADY_REVIEWED', 409)
    return json(JSON.parse(row.resource_id), row.http_status)
  }
  ctx.replay = replay
  ctx.save = async (statements, result, status = 200, resource = user.id) => {
    const saved = path.endsWith('/join-code') || path.endsWith('/review') ? { id: resource } : result
    // A zero-row final write invalidates the whole batch, including the idempotency record.
    const event = id()
    const ops = [
      ...statements,
      q(
        'INSERT INTO events VALUES (?, ?, CASE WHEN changes()>0 THEN ? END, ?, unixepoch(), ?)',
        event,
        user.id,
        resource,
        req.method + ' ' + path,
        event,
      ),
    ]
    const receipt = post && path.endsWith('/submissions')
    if (receipt) {
      // Bind the idempotent response to the timestamp accepted by D1's submit_guard.
      ops.push(q(
        `INSERT INTO requests SELECT ?,?,?,?,
         json_object('submission_id',id,'accepted_at',strftime('%Y-%m-%dT%H:%M:%fZ',accepted_at,'unixepoch'),'language',language),
         ?,unixepoch() FROM submissions WHERE id=? AND student_id=? RETURNING resource_id`,
        ...scope, digest, status, resource, user.id,
      ))
    } else if (post)
      ops.push(
        q(
          'INSERT INTO requests VALUES (?,?,?,?,?,?,unixepoch())',
          ...scope,
          digest,
          JSON.stringify(saved),
          status,
        ),
      )
    try {
      const writes = await db.batch(ops)
      if (receipt) return json(JSON.parse(writes.at(-1).results[0].resource_id), status)
    } catch (e) {
      const prior = await replay()
      if (prior) return prior
      const msg = String(e)
      if (msg.includes('submissions.delivery_id')) throw error('DUPLICATE_SUBMISSION', 409)
      if (
        /constraint|IMMUTABLE|INVALID_|STALE_|WINDOW_CLOSED|REVIEW_BLOCKED|ALREADY_|DRAFT_REQUIRED/i.test(
          msg,
        )
      )
        throw error('STALE_PREVIEW', 409)
      throw e
    }
    return json(result, status)
  }
}
