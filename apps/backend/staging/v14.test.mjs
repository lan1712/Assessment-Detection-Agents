import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash, randomBytes } from 'node:crypto'
import { setup, revisionFixture, schedule, gradedFixture } from './v14-test-support.mjs'
import worker from './local-v14-worker.mjs'
import productionWorker from './worker.mjs'

test('teacher creates, lists and renames only their own classes; POST replay has one effect', async t => {
  const s = setup(); t.after(s.close)
  const key = randomUUID()
  const first = await s.call('teacher', '/classes', { method:'POST', body:{name:'Class A'}, key })
  assert.equal(first.status, 201)
  assert.deepEqual(Object.keys(first.body).sort(), ['id','name'])
  assert.match(first.body.id, /^[a-f0-9-]{36}$/)
  assert.deepEqual((await s.call('teacher','/classes',{method:'POST',body:{name:'Class A'},key})).body,first.body)
  assert.equal(s.db.prepare('SELECT count(*) n FROM classes').get().n,1)
  assert.equal((await s.call('teacher','/classes',{method:'POST',body:{name:'Changed'},key})).status,409)
  assert.deepEqual((await s.call('otherTeacher','/classes')).body,[])
  assert.equal((await s.call('otherTeacher','/classes/'+first.body.id,{method:'PATCH',body:{name:'Stolen'}})).status,404)
  assert.equal((await s.call('teacher','/classes/'+first.body.id,{method:'PATCH',body:{name:'Renamed'}})).body.name,'Renamed')
  assert.equal((await s.call('teacher','/classes')).body[0].name,'Renamed')
})

test('v2 validates sessions, roles, queries, body fields and idempotency headers', async t => {
  const s=setup(); t.after(s.close)
  for (const [actor,path,options,status,code] of [
    ['missing','/classes',{},401,'UNAUTHENTICATED'],
    ['alice','/classes',{},403,'FORBIDDEN'],
    ['teacher','/classes?student_id='+s.people.alice.id,{},400,'INVALID_REQUEST'],
    ['teacher','/classes',{method:'POST',body:{name:' ' }},400,'INVALID_REQUEST'],
    ['teacher','/classes',{method:'POST',body:{name:'A',lecturer_id:s.people.otherTeacher.id}},400,'INVALID_REQUEST'],
    ['teacher','/classes',{method:'POST',body:{name:'A'},headers:{'Idempotency-Key':''}},400,'INVALID_REQUEST'],
    ['teacher','/classes',{method:'POST',body:{name:'A'},headers:{Origin:'https://other.example'}},403,'FORBIDDEN'],
  ]) {
    const result=await s.call(actor,path,options)
    assert.equal(result.status,status,JSON.stringify(result.body))
    assert.equal(result.body.code,code)
    assert.equal(typeof result.body.request_id,'string')
    assert.equal(result.headers.get('cache-control'),'no-store')
  }
  assert.equal(s.db.prepare('SELECT count(*) n FROM classes').get().n,0)
})



test('eligible low result waits before deadline, remains private at deadline, and exposes only a current publication', async t => {
  const s=setup(); t.after(s.close)
  const f=await gradedFixture(s)
  const resultPath=`/deliveries/${f.delivery}/result/me`, gradebookPath=`/deliveries/${f.delivery}/gradebook`
  const before=await s.call('alice',resultPath)
  assert.equal(before.status,200)
  assert.deepEqual(before.body,{status:'WAITING_DEADLINE'})
  assert.equal(before.headers.get('cache-control'),'no-store')
  const waiting=(await s.call('teacher',gradebookPath)).body.find(row=>row.submission_id===f.submission)
  assert.equal(waiting.status,'WAITING_DEADLINE')
  assert.equal(waiting.risk,'low')
  assert.equal(waiting.held,false)
  assert.equal('final_score' in waiting,false)
  assert.equal('blocker_code' in waiting,false)
  const now=s.db.prepare('SELECT unixepoch() now').get().now
  s.advance(f.deadline-now-1)
  assert.deepEqual((await s.call('alice',resultPath)).body,{status:'WAITING_DEADLINE'})
  s.advance(1)
  assert.deepEqual((await s.call('alice',resultPath)).body,{status:'GRADING'})
  assert.equal(s.db.prepare('SELECT count(*) n FROM decisions').get().n,0)
  // Explicit synthetic Worker outcome: no AI, sandbox or scheduled execution occurs.
  s.db.prepare(`INSERT INTO decisions VALUES (?,NULL,0,'AUTO',825,NULL,NULL,0,unixepoch())`).run(f.submission)
  assert.deepEqual((await s.call('alice',resultPath)).body,
    {status:'PUBLISHED',final_score:8.25,ai_feedback:'Synthetic AI feedback'})
  assert.equal((await s.call('teacher',gradebookPath)).body.find(row=>row.submission_id===f.submission).final_score,8.25)
  s.db.prepare(`INSERT INTO decisions VALUES (?,?,1,'REVOKE',NULL,NULL,'PRIVATE reason',0,unixepoch())`)
    .run(f.submission,s.people.teacher.id)
  assert.deepEqual((await s.call('alice',resultPath)).body,{status:'PENDING_REVIEW'})
  assert.equal('final_score' in (await s.call('teacher',gradebookPath)).body.find(row=>row.submission_id===f.submission),false)
  s.db.prepare(`INSERT INTO decisions VALUES (?,?,2,'ADJUST',700,'Shared feedback','PRIVATE adjustment',0,unixepoch())`)
    .run(f.submission,s.people.teacher.id)
  assert.deepEqual((await s.call('alice',resultPath)).body,
    {status:'PUBLISHED',final_score:7,ai_feedback:'Synthetic AI feedback',teacher_feedback:'Shared feedback'})
  assert.equal((await s.call('outsider',resultPath)).status,404)
  assert.equal((await s.call('otherTeacher',gradebookPath)).status,404)
  assert.equal((await s.call('alice',gradebookPath)).status,403)
  assert.equal((await s.call('teacher',resultPath)).status,403)
})

test('NO_PEER, hold, risk and incomplete/current-generation evidence never become WAITING_DEADLINE', async t => {
  for (const scenario of ['no-peer','held','medium','high','partial','missing-job-hash','new-generation','provider-error']) {
    await t.test(scenario,async t=>{
      const s=setup(); t.after(s.close)
      const f=await gradedFixture(s,{peer:scenario!=='no-peer',risk:['medium','high'].includes(scenario)?scenario:'low'})
      let expected='GRADING'
      if (scenario==='no-peer' || scenario==='medium') expected='PENDING_REVIEW'
      if (scenario==='high') expected='MEET_LECTURER'
      if (scenario==='held') {
        s.db.prepare('UPDATE evaluations SET held=1,revision=revision+1 WHERE submission_id=?').run(f.submission)
        expected='HELD'
      }
      if (scenario==='partial') {
        s.db.prepare("UPDATE scans SET availability='PARTIAL' WHERE batch_id=?").run(f.batch)
        expected='WAITING_SIMILARITY'
      }
      if (scenario==='provider-error') {
        s.db.prepare("UPDATE scans SET availability='UNAVAILABLE',reason='PROVIDER_ERROR' WHERE batch_id=?").run(f.batch)
        expected='WAITING_SIMILARITY'
      }
      if (scenario==='missing-job-hash') s.db.prepare("UPDATE jobs SET result_hash=NULL WHERE submission_id=? AND stage='STATIC'").run(f.submission)
      if (scenario==='new-generation') s.db.prepare(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,evidence_json)
        VALUES (?,?,2,'ASSESS',?,'QUEUED',unixepoch(),3,'{}')`).run(randomUUID(),'ASSESS:'+f.submission,f.submission)
      assert.deepEqual((await s.call('alice',`/deliveries/${f.delivery}/result/me`)).body,{status:expected})
      const row=(await s.call('teacher',`/deliveries/${f.delivery}/gradebook`)).body.find(row=>row.submission_id===f.submission)
      assert.equal(row.status,expected)
      assert.equal('final_score' in row,false)
      if (scenario==='no-peer') { assert.equal(row.risk,null); assert.equal(row.reason,'NO_PEER'); assert.equal('max_similarity' in row,false) }
    })
  }
})

test('one revision is delivered to two classes with distinct deadlines and deduplicated recipient snapshots', async t => {
  const s=setup(); t.after(s.close)
  const rev=revisionFixture(s)
  const a=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body.id
  const b=(await s.call('teacher','/classes',{method:'POST',body:{name:'B'}})).body.id
  await s.call('teacher',`/classes/${a}/members`,{method:'POST',body:{action:'ADD',student_codes:['0001']}})
  await s.call('teacher',`/classes/${b}/members`,{method:'POST',body:{action:'ADD',student_codes:['0002']}})
  const key=randomUUID(), payload=schedule(s,rev,a,{student_codes:['0001','0002','0002']})
  const first=await s.call('teacher','/deliveries',{method:'POST',body:payload,key})
  assert.equal(first.status,201,JSON.stringify(first.body))
  const second=await s.call('teacher','/deliveries',{method:'POST',body:schedule(s,rev,b,{deadline_at:'2099-01-02T00:00:00Z'})})
  assert.equal(second.status,201)
  assert.notEqual(first.body.id,second.body.id)
  assert.notEqual(first.body.deadline_at,second.body.deadline_at)
  assert.equal(first.body.revision_id,second.body.revision_id)
  assert.deepEqual(s.db.prepare('SELECT student_id,origin FROM recipients WHERE delivery_id=? ORDER BY student_id').all(first.body.id)
    .map(row=>({...row})),[
      {student_id:s.people.alice.id,origin:'BOTH'}, {student_id:s.people.bob.id,origin:'DIRECT'},
    ].sort((x,y)=>x.student_id.localeCompare(y.student_id)))
  assert.equal((await s.call('alice','/deliveries/me')).body.length,1)
  assert.equal((await s.call('bob','/deliveries/me')).body.length,2)
  assert.deepEqual((await s.call('outsider','/deliveries/me')).body,[])
  assert.equal((await s.call('otherTeacher',`/classes/${a}/deliveries`)).status,404)
  assert.equal((await s.call('teacher',`/classes/${a}/deliveries`)).body.length,1)
  assert.deepEqual((await s.call('teacher','/deliveries',{method:'POST',body:{...payload,student_codes:['0002','0001']},key})).body,first.body)
  await s.call('teacher',`/classes/${a}/members`,{method:'POST',body:{action:'REMOVE',student_codes:['0001']}})
  assert.equal((await s.call('alice','/deliveries/me')).body.length,1)
  assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,2)
})

test('delivery rejects draft/foreign revisions, unknown recipients, invalid or expired schedules and empty classes atomically', async t => {
  const s=setup(); t.after(s.close)
  const rev=revisionFixture(s), draft=revisionFixture(s,{approved:false}), foreign=revisionFixture(s,{owner:'otherTeacher'})
  const a=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body.id
  const base=schedule(s,rev,a,{student_codes:['0001']})
  for (const [overrides,status] of [
    [{revision_id:draft},422], [{revision_id:foreign},404], [{student_codes:['0001','missing']},422],
    [{student_codes:[]},422], [{deadline_at:base.opens_at},400], [{deadline_at:'2020-01-01T00:00:00Z'},400],
    [{opens_at:'2026-02-30T00:00:00Z'},400], [{opens_at:'2026-12-21T01:00:00'},400],
    [{deadline_at:4102444800},400], [{student_codes:[1]},400],
  ]) {
    const result=await s.call('teacher','/deliveries',{method:'POST',body:{...base,...overrides}})
    assert.equal(result.status,status,JSON.stringify(result.body))
  }
  assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM requests WHERE method_path LIKE '%deliveries'").get().n,0)
  assert.equal((await s.call('otherTeacher','/deliveries',{method:'POST',body:base})).status,404)
})

test('membership uses MSSV strings, active rows, role checks and all-or-nothing edits', async t => {
  const s=setup(); t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body
  const path='/classes/'+classroom.id+'/members'
  const added=await s.call('teacher',path,{method:'POST',body:{action:'ADD',student_codes:['0001','0001','0002']}})
  assert.equal(added.status,200)
  assert.equal(added.body.affected,2)
  const members=(await s.call('teacher',path)).body
  assert.equal(members.length,2)
  assert.equal(members.find(row=>row.student_id===s.people.alice.id).student_code,'0001')
  assert.deepEqual(Object.keys(members[0]).sort(),['display_name','student_code','student_id'])
  assert.equal((await s.call('otherTeacher',path)).status,404)
  assert.equal((await s.call('alice',path)).status,403)
  assert.equal((await s.call('teacher',path,{method:'POST',body:{action:'ADD',student_codes:['0003','unknown']}})).status,422)
  assert.equal(s.db.prepare('SELECT count(*) n FROM members').get().n,2)
  assert.equal((await s.call('teacher',path,{method:'POST',body:{action:'REMOVE',student_codes:['0001']}})).status,200)
  assert.equal((await s.call('teacher',path)).body.length,1)
})

test('join codes are hashed, rotate, expire and are returned once; duplicate joins have one membership', async t => {
  const s=setup(); t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body
  const path='/classes/'+classroom.id+'/join-code', key=randomUUID()
  const issued=await s.call('teacher',path,{method:'POST',key})
  assert.equal(issued.status,200)
  const code=issued.body.join_code
  assert.equal(typeof code,'string')
  const stored=s.db.prepare('SELECT join_hash,join_until FROM classes').get()
  assert.notEqual(stored.join_hash,code)
  assert.equal(stored.join_hash,createHash('sha256').update(code).digest('hex'))
  assert.equal((await s.call('teacher',path,{method:'POST',key})).body.code,'JOIN_CODE_ALREADY_ISSUED')
  const joined=await Promise.all([1,2].map(()=>s.call('alice','/classes/join',{method:'POST',body:{join_code:code}})))
  assert.deepEqual(joined.map(row=>row.status),[200,200])
  assert.equal(s.db.prepare('SELECT count(*) n FROM members WHERE active=1').get().n,1)
  assert.deepEqual(joined[0].body,classroom)
  await s.call('teacher',path,{method:'POST'})
  assert.equal((await s.call('bob','/classes/join',{method:'POST',body:{join_code:code}})).status,404)
  const newer=(await s.call('teacher',path,{method:'POST'})).body.join_code
  s.db.prepare('UPDATE classes SET join_until=unixepoch()-1').run()
  assert.equal((await s.call('bob','/classes/join',{method:'POST',body:{join_code:newer}})).status,404)
})

test('replaying join after membership removal cannot silently rejoin', async t => {
  const s=setup(); t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body
  const issued=await s.call('teacher','/classes/'+classroom.id+'/join-code',{method:'POST'})
  const options={method:'POST',body:{join_code:issued.body.join_code},key:randomUUID()}
  assert.equal((await s.call('alice','/classes/join',options)).status,200)
  await s.call('teacher','/classes/'+classroom.id+'/members',{method:'POST',body:{action:'REMOVE',student_codes:['0001']}})
  assert.equal((await s.call('alice','/classes/join',options)).status,404)
  assert.equal(s.db.prepare('SELECT active FROM members').get().active,0)
})

test('200 students fit the D1 parameter limit and snapshot once; larger input is rejected', async t => {
  const s=setup(); t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'Large demo'}})).body.id
  const codes=[]
  for(let i=0;i<200;i++) {
    const code=String(i).padStart(6,'0'),name='synthetic_'+code
    codes.push(code)
    s.db.prepare('INSERT INTO demo_slots VALUES (?,?,?)').run(name,'STUDENT',randomBytes(32).toString('hex'))
    s.db.prepare('INSERT INTO demo_users VALUES (?,?,?,?)').run(randomUUID(),name,'Synthetic '+i,code)
  }
  const members=await s.call('teacher',`/classes/${classroom}/members`,{method:'POST',body:{action:'ADD',student_codes:codes}})
  assert.equal(members.status,200,JSON.stringify(members.body))
  const rev=revisionFixture(s)
  const delivery=await s.call('teacher','/deliveries',{method:'POST',body:schedule(s,rev,classroom,{student_codes:codes})})
  assert.equal(delivery.status,201,JSON.stringify(delivery.body))
  assert.equal(s.db.prepare('SELECT count(*) n FROM recipients WHERE delivery_id=?').get(delivery.body.id).n,200)
  assert.equal((await s.call('teacher',`/classes/${classroom}/members`,{method:'POST',body:{action:'ADD',student_codes:[...codes,'extra']}})).status,400)
})

test('atomic delivery writes roll back on failure; concurrent replay and lost commit response do not duplicate', async t => {
  const s=setup(); t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body.id
  const revision=revisionFixture(s), payload=schedule(s,revision,classroom,{student_codes:['0001']})
  s.db.exec("CREATE TRIGGER synthetic_failure BEFORE INSERT ON recipients BEGIN SELECT RAISE(ABORT,'SYNTHETIC_FAILURE'); END;")
  const failed=await s.call('teacher','/deliveries',{method:'POST',body:payload})
  assert.equal(failed.status,503)
  assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM requests WHERE method_path='POST /api/v2/deliveries'").get().n,0)
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action='DELIVERY_CREATED'").get().n,0)
  s.db.exec('DROP TRIGGER synthetic_failure')
  const key=randomUUID()
  const results=await Promise.all([1,2].map(()=>s.call('teacher','/deliveries',{method:'POST',body:payload,key})))
  assert.deepEqual(results.map(row=>row.status),[201,201])
  assert.equal(results[0].body.id,results[1].body.id)
  assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,1)
  const batch=s.DB.batch.bind(s.DB)
  s.DB.batch=async statements=>{await batch(statements); throw new Error('SYNTHETIC_LOST_COMMIT_RESPONSE')}
  assert.equal((await s.call('teacher','/deliveries',{method:'POST',body:payload})).status,201)
  assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,2)
  assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE action='DELIVERY_CREATED'").get().n,2)
})

test('latest relevant job failure is safe and isolated to the correct delivery', async t => {
  const s=setup(); t.after(s.close)
  const f=await gradedFixture(s)
  s.db.prepare('UPDATE evaluations SET ready=0 WHERE submission_id=?').run(f.submission)
  s.db.prepare("UPDATE jobs SET state='BLOCKED',error_code='AI_OUTCOME_UNKNOWN' WHERE submission_id=? AND stage='ASSESS'").run(f.submission)
  assert.deepEqual((await s.call('alice',`/deliveries/${f.delivery}/result/me`)).body,{status:'FAILED'})
  const row=(await s.call('teacher',`/deliveries/${f.delivery}/gradebook`)).body.find(row=>row.submission_id===f.submission)
  assert.equal(row.blocker_code,'AI_RESULT_UNCONFIRMED')
  const serialized=JSON.stringify(row)
  for (const forbidden of ['AI_OUTCOME_UNKNOWN','lease_owner','source_code','evidence_json','breakdown_json']) assert.equal(serialized.includes(forbidden),false)
  assert.deepEqual((await s.call('bob',`/deliveries/${f.delivery}/result/me`)).body,{status:'WAITING_DEADLINE'})
})

test('join-code POST accepts an empty streamed body and rejects unexpected JSON', async t=>{
  const s=setup();t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body.id
  const response=await worker.fetch(new Request(`https://local.example/api/v2/classes/${classroom}/join-code`,{
    method:'POST',body:'',headers:{Origin:'https://local.example',Authorization:'Bearer '+s.people.teacher.token,
      'Content-Type':'application/json','Idempotency-Key':randomUUID()},
  }),{DB:s.DB})
  assert.equal(response.status,200)
  assert.equal((await s.call('teacher',`/classes/${classroom}/join-code`,{method:'POST',body:{AUTO:true}})).status,400)
})

test('explicit null recipient list is invalid rather than silently selecting the class', async t=>{
  const s=setup();t.after(s.close)
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'A'}})).body.id
  await s.call('teacher',`/classes/${classroom}/members`,{method:'POST',body:{action:'ADD',student_codes:['0001']}})
  const revision=revisionFixture(s)
  assert.equal((await s.call('teacher','/deliveries',{method:'POST',body:schedule(s,revision,classroom,{student_codes:null})})).status,400)
  assert.equal(s.db.prepare('SELECT count(*) n FROM deliveries').get().n,0)
})

test('default staging supports v2 classes, and rejected local requests do not create extra classes',async t=>{
  const s=setup();t.after(s.close)
  const request=body=>new Request('https://local.example/api/v2/classes',{method:'POST',body,
    headers:{Origin:'https://local.example',Authorization:'Bearer '+s.people.teacher.token,
      'Content-Type':'application/json','Idempotency-Key':randomUUID()}})
  assert.equal((await productionWorker.fetch(request('{"name":"A"}'),{DB:s.DB})).status,201)
  assert.equal(typeof productionWorker.scheduled,'function')
  assert.equal((await worker.fetch(request('{invalid'),{DB:s.DB})).status,400)
  assert.equal((await worker.fetch(request(JSON.stringify({name:'x'.repeat(17000)})),{DB:s.DB})).status,413)
  assert.equal(s.db.prepare('SELECT count(*) n FROM classes').get().n,1)
  assert.deepEqual(Object.keys((await s.call('teacher','/classes/not-an-id',{method:'PATCH',body:{name:'A'}})).body).sort(),['code','request_id'])
})

test('two languages in one delivery do not become peers, even after deadline',async t=>{
  const s=setup();t.after(s.close)
  const f=await gradedFixture(s,{mixedLanguage:true})
  for (const actor of ['alice','bob']) assert.deepEqual((await s.call(actor,`/deliveries/${f.delivery}/result/me`)).body,{status:'PENDING_REVIEW'})
  s.advance(3600)
  const gradebook=(await s.call('teacher',`/deliveries/${f.delivery}/gradebook`)).body
  assert.deepEqual(gradebook.map(row=>row.language).sort(),['cpp','python'])
  for (const row of gradebook) {
    assert.equal(row.status,'PENDING_REVIEW');assert.equal(row.risk,null);assert.equal(row.reason,'NO_PEER')
    assert.equal('max_similarity' in row,false);assert.equal('final_score' in row,false)
  }
  assert.equal(s.db.prepare('SELECT count(*) n FROM decisions').get().n,0)
})

test('empty gradebook and missing submission are distinct from foreign resources; Lecturer codes cannot be members',async t=>{
  const s=setup();t.after(s.close)
  const revision=revisionFixture(s),classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'Empty result'}})).body.id
  const delivery=(await s.call('teacher','/deliveries',{method:'POST',body:schedule(s,revision,classroom,{student_codes:['0001']})})).body.id
  assert.deepEqual((await s.call('teacher',`/deliveries/${delivery}/gradebook`)).body,[])
  assert.equal((await s.call('alice',`/deliveries/${delivery}/result/me`)).status,404)
  assert.equal((await s.call('outsider',`/deliveries/${delivery}/result/me`)).status,404)
  s.db.prepare('UPDATE demo_users SET student_code=? WHERE id=?').run('LECTURER_CODE',s.people.otherTeacher.id)
  assert.equal((await s.call('teacher',`/classes/${classroom}/members`,{method:'POST',body:{action:'ADD',student_codes:['LECTURER_CODE']}})).status,422)
  assert.equal(s.db.prepare('SELECT count(*) n FROM members').get().n,0)
})
