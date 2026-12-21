// Optional offline test. Supply a trusted local installation of miniflare.
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const fs=require('node:fs'),assert=require('node:assert/strict')
process.chdir(__dirname)
const read=f=>fs.readFileSync(f,'utf8').trim()
async function run(){
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'local',modules:true,script:'export default {fetch(){return new Response("local")}}',d1Databases:['DB'],}],d1Persist:false,host:'127.0.0.1'}))
 try{
 const db=await mf.getD1Database('DB')
 const query=s=>db.prepare(s)
 const write=s=>query(s).run()
 const ddl=f=>read(f).replace(/^--.*$/gm,'').trim().split(/\n(?=CREATE )/).map(s=>query(s.trim()))
 await db.batch(ddl('00-staging.sql'))
 const upgrade=()=>[...ddl('01-domain.review.sql'),...ddl('02-guards.review.sql')]
 const tables=()=>query("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").first('n')
 await write("INSERT INTO demo_slots VALUES('probe','STUDENT',hex(randomblob(32)))")
 assert.equal(await tables(),3)
 await assert.rejects(db.batch([...upgrade(),query('CREATE TABLE classes(id TEXT)')]),/already exists/i)
 assert.equal(await tables(),3)
 await db.batch(upgrade())
 assert.equal(await tables(),24)
 assert.equal(await query("SELECT role FROM demo_slots WHERE username='probe'").first('role'),'STUDENT')
 console.log('OK local D1 3 -> 24, batch rollback, auth slot preserved')
 const init=[
 "INSERT INTO demo_slots VALUES ('lect','LECTURER',hex(zeroblob(32))),('stud','STUDENT',hex(randomblob(32)))",
 "INSERT INTO demo_users VALUES('t','lect','Demo T',NULL),('s','stud','Demo S','0001')",
 "INSERT INTO classes(id,lecturer_id,name) VALUES('a','t','Demo A')",
 "INSERT INTO assessments VALUES('q','t')",
 "INSERT INTO revisions VALUES('r','q',1,'Demo','Demo','TEXT',NULL)",
 "INSERT INTO languages VALUES('r','cpp','cpp17','','[]')",
 "INSERT INTO criteria VALUES('r','test','demo',1000,1)",
 "INSERT INTO tests VALUES('p','r',1,'PUBLIC','1 2','3','MOCK',1,1)",
 "UPDATE revisions SET approved_at=unixepoch()"
 ]
 await db.batch(init.map(query))
 for(const k of ['a','b','c']){
   await write("INSERT INTO deliveries VALUES('"+k+"','a','r',unixepoch()-100,unixepoch()+600,'"+(k==='c'?'MANUAL':'AUTO')+"','OPEN',0,NULL)")
   await write("INSERT INTO recipients VALUES('"+k+"','s','CLASS')")
   await write("INSERT INTO submissions VALUES('"+k+"','"+k+"','s','r','cpp','fixture',hex(zeroblob(32)),unixepoch())")
 }
 await write("INSERT INTO demo_slots VALUES('s2','STUDENT',hex(randomblob(32)))")
 await write("INSERT INTO demo_users VALUES('s2','s2','Second','0002')")
 await write("INSERT INTO recipients VALUES('b','s2','CLASS')")
 await write("INSERT INTO submissions VALUES('b2','b','s2','r','cpp','fixture',hex(zeroblob(32)),unixepoch())")
 const close=(k,id,reason='GRADE_NOW',rev=2)=>query(read('03-close.review.sql')).bind(id,k,rev,'0'.repeat(64),reason,reason==='AUTO'?null:'t')
 assert.equal((await close('a','wrong','GRADE_NOW',1).all()).results.length,0)
 assert.equal((await close('a','early','AUTO').all()).results.length,0)
 await assert.rejects(db.batch([close('a','rollback'),query("INSERT INTO assessments VALUES('q','t')")]),/UNIQUE/i)
 assert.equal(await query("SELECT status FROM deliveries WHERE id='a'").first('status'),'OPEN')
 assert.equal(await query("SELECT count(*) n FROM frozen").first('n'),0)
 const race=await Promise.all([close('a','one').all(),close('a','two').all()])
 assert.equal(race.reduce((n,r)=>n+r.results.length,0),1)
 await write("UPDATE deliveries SET deadline_at=unixepoch()-1,revision=revision+1 WHERE id IN('b','c')")
 // Clock fixture above represents a deadline that elapsed after submission.
 await write("UPDATE deliveries SET status='CLOSED',closed_at=deadline_at WHERE id='c'")
 assert.equal((await close('c','no-auto','AUTO',3).all()).results.length,0)
 assert.equal((await close('b','auto','AUTO',5).all()).results.length,1)
 assert.equal((await close('c','manual','GRADE_NOW',3).all()).results.length,1)
 for(const t of ['batches','scans'])assert.equal(await query('SELECT count(*) n FROM '+t).first('n'),3)
 assert.equal(await query("SELECT count(*) n FROM frozen").first('n'),4)
 await write("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts) VALUES ('ja','ja',1,'JUDGE','a','QUEUED',0,3),('jb','jb',1,'STATIC','b','QUEUED',0,3),('ja2','ja',2,'JUDGE','a','QUEUED',0,3)")
 await assert.rejects(write("UPDATE jobs SET state='RUNNING',lease_until=5 WHERE id='ja2'"),/CHECK/i)
 const batchId=await query("SELECT id FROM batches WHERE delivery_id='a'").first('id')
 await query("INSERT INTO jobs(id,job_key,generation,stage,batch_id,language,state,available_at,max_attempts) VALUES ('sim','sim',1,'SIMILARITY',?,'cpp','QUEUED',0,3)").bind(batchId).run()
 const list=async (who,delivery,stage=null,after='',last='')=>(await query(read('05-jobs.review.sql')).bind(who,delivery,stage,null,null,after,last,10).all()).results.map(r=>r.job_id)
 assert.deepEqual(await list('t','a'),['ja2','sim'])
 assert.deepEqual(await list('t','a','JUDGE'),['ja2'])
 assert.deepEqual(await list('t','a',null,'JUDGE','ja2'),['sim'])
 assert.deepEqual(await list('s','a'),[])
 assert.deepEqual(await list('t','b'),['jb'])
 await write("DELETE FROM jobs WHERE id IN ('ja','jb','ja2','sim')")
 console.log('OK D1 lease, delivery scope, generation, stage, cursor, scan')
 const tick=()=>write(read('04-auto.review.sql'))
 await write("INSERT INTO evaluations VALUES('b',0,825,'low','ok','[]','hash',1,0)")
 await write("UPDATE scans SET availability='AVAILABLE' WHERE batch_id='auto'")
 const count=async n=>assert.equal(await query("SELECT count(*) n FROM decisions").first('n'),n)
 await tick();await count(0)
 for(const stage of ['JUDGE','STATIC','ASSESS']){
   await write("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,result_hash) VALUES('"+stage+"','"+stage+"',1,'"+stage+"','b','SUCCEEDED',0,3,hex(zeroblob(32)))")
 }
 await write("UPDATE scans SET availability='UNAVAILABLE',reason='PROVIDER_ERROR' WHERE batch_id='auto'")
 await tick();await count(0)
 await assert.rejects(write("INSERT INTO decisions VALUES('b','t',0,'KEEP',825,NULL,NULL,0,unixepoch())"),/REVIEW_BLOCKED/)
 await write("UPDATE scans SET availability='AVAILABLE',reason=NULL WHERE batch_id='auto'")
 for (const risk of ['medium','high']) {
   await write("UPDATE evaluations SET risk='"+risk+"'");await tick();await count(0)
 }
 await write("UPDATE evaluations SET risk='low',held=1,revision=1");await tick();await count(0)
 await write("UPDATE evaluations SET held=0,revision=2")
 await write("INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,error_code) VALUES('retry','ASSESS',2,'ASSESS','b','FAILED',0,3,'AI_OUTCOME_UNKNOWN')")
 await tick();await count(0)
 await write("UPDATE jobs SET state='SUCCEEDED',error_code=NULL,result_hash=hex(randomblob(32)) WHERE id='retry'")
 assert.equal(await query("SELECT count(*) n FROM waiting_deadline").first('n'),0)
 assert.equal(await query("SELECT count(*) n FROM publication_candidates").first('n'),1)
 await Promise.all([tick(),tick()]);await count(1)
 assert.equal(await query("SELECT decision FROM current_publications").first('decision'),'AUTO')
 const revoke="INSERT INTO decisions VALUES('b','t',3,'REVOKE',NULL,NULL,'check',0,unixepoch())"
 await assert.rejects(write(revoke.replace("'t'","'s'")),/REVIEW_BLOCKED/)
 await assert.rejects(write(revoke.replace("'check'","' '")),/CHECK/)
 await write(revoke);await tick();await count(2)
 assert.equal(await query("SELECT count(*) n FROM auto_eligible").first('n'),0)
 assert.equal(await query("SELECT count(*) n FROM current_publications").first('n'),0)
 await write("INSERT INTO decisions VALUES('b','t',4,'ADJUST',850,NULL,'review',0,unixepoch())")
 await count(3)
 assert.equal(await query("SELECT final_cents FROM current_publications").first('final_cents'),850)
 console.log('OK D1 low only, jobs, outage, held, concurrent publication, revoke, adjust')
 assert.equal((await query('PRAGMA foreign_key_check').all()).results.length,0)
 console.log('OK Miniflare local D1: schema, stale preview, premature AUTO, batch rollback, competing Grade Now, deadline close, FK')
 }finally{await mf.dispose()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
