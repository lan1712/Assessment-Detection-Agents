import { runKadaneVivaQa } from './kadane-viva-job.mjs'
import {api} from './api.mjs'
import {tick} from './grading.mjs'
import {error} from './core.mjs'
import {drainIdeQueue} from './ide-run-queue.mjs'
const cookieName = '__Host-codentity_stage'
const profile = 'u.id,u.username,u.display_name,u.student_code,s.role'
const users = 'demo_users u JOIN demo_slots s ON s.username=u.username'
const accessTTL = 900
const refreshTTL = 8 * 3600
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))
async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
}
function response(status, payload, cookie) {
  const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
  if (cookie !== undefined) headers['Set-Cookie'] =
    cookieName+'='+cookie+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+(cookie ? refreshTTL : 0)
  return Response.json(payload, {status,headers})
}
const fail = (status,code,message) => response(status,{success:false,error:{code,message}})
const invalid = () => fail(401,'UNAUTHORIZED','Invalid demo credentials or session.')
const denied = () => fail(403,'FORBIDDEN','Access denied.')
const bad = () => fail(400,'INVALID_INPUT','Use only the supplied synthetic demo details.')
const tokenPattern = /^[a-f0-9]{64}$/

async function issue(db, userId, previous, now) {
  const access = random(), refresh = random()
  const values = [await digest(access),await digest(refresh),now+accessTTL,now+refreshTTL]
  // One active session per demo identity. Only one concurrent refresh can consume the old cookie.
  const changed = previous
    ? await db.prepare(`UPDATE demo_sessions SET access_hash=?,refresh_hash=?,access_until=?,refresh_until=?
        WHERE refresh_hash=? AND refresh_until>? RETURNING user_id`).bind(...values,previous,now).first()
    : await db.prepare(`INSERT INTO demo_sessions VALUES (?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET access_hash=excluded.access_hash,refresh_hash=excluded.refresh_hash,
        access_until=excluded.access_until,refresh_until=excluded.refresh_until RETURNING user_id`)
        .bind(userId,...values).first()
  if (!changed) return invalid()
  const user = await db.prepare('SELECT '+profile+' FROM '+users+' WHERE u.id=?').bind(changed.user_id).first()
  if (!user) return invalid()
  return response(200,{success:true,data:{user,access_token:access,token_type:'Bearer',expires_in:accessTTL}},refresh)
}

async function handle(req,db,geminiConfig,handleV2,judge) {
  const url = new URL(req.url)
  const v2=url.pathname.startsWith('/api/v2/')
  const route = req.method+' '+url.pathname
  const now = Math.floor(Date.now()/1000)
  if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) return denied()
  if (route === 'POST /api/v1/auth/register' || route === 'POST /api/v1/auth/login') {
    if (req.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !req.body) return bad()
    let size = 0
    const bounded = req.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size > 2048) throw new Error('Body too large')
        controller.enqueue(chunk)
      }
    }))
    const input = await new Response(bounded).json().catch(()=>null)
    if (!input || typeof input.username !== 'string' || typeof input.password !== 'string' ||
        !tokenPattern.test(input.password) || 'role' in input) return bad()
    const username = input.username.trim()
    const key = await digest(input.password)
    if (route.endsWith('/register')) {
      const n = /^demo_s([1-9])$/.exec(username)?.[1]
      if (!n || input.display_name !== 'Demo '+n || input.student_code !== 'DEMO0'+n) return bad()
      const slot = await db.prepare("SELECT username FROM demo_slots WHERE username=? AND key_hash=? AND role='STUDENT'")
        .bind(username,key).first()
      if (!slot) return invalid()
      const created = await db.prepare(`INSERT INTO demo_users(id,username,display_name,student_code) VALUES (?,?,?,?)
        ON CONFLICT DO NOTHING RETURNING id,username,display_name,student_code`)
        .bind(crypto.randomUUID(),username,input.display_name,input.student_code).first()
      if (!created) return fail(409,'ALREADY_REGISTERED','Already registered. Sign in instead.')
      return response(201,{success:true,data:{...created,role:'STUDENT'}})
    }
    const user = await db.prepare('SELECT u.id FROM '+users+' WHERE s.username=? AND s.key_hash=?')
      .bind(username,key).first()
    return user ? issue(db,user.id,null,now) : invalid()
  }
  if (route === 'POST /api/v1/auth/refresh') {
    if (req.headers.get('X-Auth-Request') !== '1') return denied()
    const cookie = req.headers.get('Cookie')?.split(/;\s*/).find(v=>v.startsWith(cookieName+'='))?.split('=')[1]
    return cookie && tokenPattern.test(cookie) ? issue(db,null,await digest(cookie),now) : invalid()
  }
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('Authorization') ?? '')?.[1]
  if (!token) return v2 ? error('UNAUTHENTICATED',401) : invalid()
  const hash = await digest(token)
  const user = await db.prepare('SELECT '+profile+' FROM '+users+
    ' JOIN demo_sessions d ON d.user_id=u.id WHERE d.access_hash=? AND d.access_until>?').bind(hash,now).first()
  if (!user) return v2 ? error('UNAUTHENTICATED',401) : invalid()
  if(v2) return handleV2(req,db,user,geminiConfig,judge)
  if (route === 'GET /api/v1/auth/me') return response(200,{success:true,data:user})
  if (route === 'POST /api/v1/auth/logout') {
    if (req.headers.get('X-Auth-Request') !== '1') return denied()
    await db.prepare('DELETE FROM demo_sessions WHERE access_hash=?').bind(hash).run()
    return response(200,{success:true,data:{logged_out:true}},'')
  }
  // Legacy v1 assignment routes stay disabled. Staging uses v2.
  if (route === 'GET /api/v1/assignments') return response(200,{success:true,data:[],
    pagination:{page:1,limit:20,total:0,total_pages:0}})
  if (route === 'POST /api/v1/assignments' && user.role !== 'LECTURER') return denied()
  if (route === 'POST /api/v1/assignments/join' && user.role !== 'STUDENT') return denied()
  return fail(501,'STAGING_AUTH_ONLY','Use the staging v2 workspace.')
}

const nativeJudge = env => ({group11QaReports:env.GROUP11_QA_REPORTS,group11Batch:env.GROUP11_SYNTHETIC_BATCH,group11Key:env.GROUP11_SIMILARITY_KEY,
  viva:env.GEMINI_VIVA_APPROVED_SAMPLES && {samples:env.GEMINI_VIVA_APPROVED_SAMPLES,service:env.GEMINI_REGIONAL},
  service:env.JUDGE_PRIVATE,key:env.JUDGE_API_KEY,
  runTestSession:env.QA114_RUN_TEST_SESSION,runTestKey:env.JUDGE_QA114_RUN_TEST_KEY,
  ide: env.IDE_JUDGE_PRIVATE && env.IDE_JUDGE_PRIVATE !== env.JUDGE_PRIVATE &&
    env.IDE_JUDGE_API_KEY && env.IDE_JUDGE_API_KEY !== env.JUDGE_API_KEY &&
    env.IDE_JUDGE_API_KEY !== env.JUDGE_QA114_RUN_TEST_KEY && env.IDE_RUN_CLASS_ID
    ? {service:env.IDE_JUDGE_PRIVATE,key:env.IDE_JUDGE_API_KEY,classId:env.IDE_RUN_CLASS_ID,
      capacity:String(env.IDE_RUN_CONCURRENCY) === '2' ? 2 : 1}
    : undefined,
  delivery:env.JUDGE_GRADE_DELIVERY,epoch:env.JUDGE_DEPLOYMENT_EPOCH})
export function createWorker(handleV2 = api) { return {
  async scheduled(controller,env){
    const judge = nativeJudge(env)
    await Promise.all([
      tick(env.DB, judge),
      env.GEMINI_VIVA_KADANE_QA === '1' && runKadaneVivaQa(env.DB, env.GEMINI_REGIONAL),
      judge.ide && drainIdeQueue(env.DB, judge.ide, {sweep:true}),
    ])
  },
  async fetch(request,env,execution) {
    const path = new URL(request.url).pathname
    if (!path.startsWith('/api/')) return new Response('Not found',{status:404})
    try {
      const judge = nativeJudge(env)
      if (judge.ide && execution) judge.ide.kick = () => execution.waitUntil(drainIdeQueue(env.DB,judge.ide))
      return await handle(request,env.DB,env.GEMINI_REGIONAL ?? env.GEMINI_TEST_GEN,handleV2,judge)
    }
    catch { return fail(503,'STORAGE_UNAVAILABLE','Staging authentication unavailable.') }
  }
} }
export default createWorker()
