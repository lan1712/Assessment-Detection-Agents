import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import worker from './local-v14-worker.mjs'
import { samples } from '../../../contracts/staging-samples.mjs'

// The internal Review05 pack stays outside source control. Never load a remote DB.
const reviewDir = process.env.REVIEW05_DIR
if (!reviewDir) throw new Error('Set REVIEW05_DIR to the authorized local Review05 directory.')
const schema = readFileSync(resolve(reviewDir, 'schema.sql'), 'utf8')

function setup({realClock=false, entrypoint=worker, regradeMigration=true}={}) {
  const db = new DatabaseSync(':memory:')
  let clock=Math.floor(Date.now()/1000)
  if (!realClock) db.function('unixepoch',()=>clock)
  db.exec('PRAGMA foreign_keys=ON')
  db.exec(schema)
  db.exec(readFileSync(new URL('./migrations/0002-test-verifications.sql', import.meta.url),'utf8'))
  if (regradeMigration) db.exec(readFileSync(new URL('./migrations/0003-regrade-revoked.sql', import.meta.url),'utf8'))
  const DB = {
    prepare(sql) {
      const statement = args => ({
        bind: (...values) => {
          if (values.length>100) throw new Error('D1 binding limit: 100')
          return statement(values)
        },
        first: async () => db.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }),
        execute: () => ({ results: db.prepare(sql).all(...args) }),
      })
      return statement([])
    },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const results = statements.map(statement => statement.execute())
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  const people = {}
  for (const [name, role, code] of [
    ['teacher', 'LECTURER', null], ['otherTeacher', 'LECTURER', null],
    ['alice', 'STUDENT', '0001'], ['bob', 'STUDENT', '0002'], ['outsider', 'STUDENT', '0003'],
  ]) {
    const id = randomUUID(), token = randomBytes(32).toString('hex'), password=randomBytes(32).toString('hex')
    db.prepare('INSERT INTO demo_slots VALUES (?,?,?)').run(name, role, createHash('sha256').update(password).digest('hex'))
    db.prepare('INSERT INTO demo_users VALUES (?,?,?,?)').run(id, name, 'Synthetic '+name, code)
    db.prepare('INSERT INTO demo_sessions VALUES (?,?,?,?,?)').run(id,
      createHash('sha256').update(token).digest('hex'), randomBytes(32).toString('hex'), 4102444800, 4102444800)
    people[name] = { id, token, code, password }
  }
  const call = async (actor, path, { method='GET', body, key, headers={} }={}) => {
    const request = new Request('https://local.example/api/v2'+path, {
      method, headers: { Origin: 'https://local.example', 'Content-Type': 'application/json',
        ...(people[actor] ? { Authorization: 'Bearer '+people[actor].token } : {}),
        ...(method==='POST' ? { 'Idempotency-Key': key ?? randomUUID() } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const response = await entrypoint.fetch(request, { DB })
    return { status: response.status, body: await response.json(), headers: response.headers }
  }
  return { db, DB, people, call, advance: seconds=>{clock+=seconds}, close: () => db.close() }
}

function revisionFixture(s, {owner='teacher',approved=true,statement='Synthetic statement'}={}) {
  const assessment=randomUUID(), revision=randomUUID()
  s.db.prepare('INSERT INTO assessments VALUES (?,?)').run(assessment,s.people[owner].id)
  s.db.prepare('INSERT INTO revisions VALUES (?,?,1,?,?,?,NULL)').run(revision,assessment,'Synthetic sum',statement,'TEXT')
  s.db.prepare('INSERT INTO languages VALUES (?,?,?,?,?)').run(revision,'cpp','SYNTHETIC','template','[]')
  s.db.prepare('INSERT INTO criteria VALUES (?,?,?,?,?)').run(revision,'correctness','Synthetic rubric',1000,1)
  s.db.prepare('INSERT INTO tests VALUES (?,?,1,?,?,?,?,1,1)').run(randomUUID(),revision,'PUBLIC','1','1','MOCK')
  if (approved) s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
  return revision
}

function schedule(s, revisionId, classId, overrides={}) {
  const now=s.db.prepare('SELECT unixepoch() now').get().now
  return { class_id:classId,revision_id:revisionId,mode:'MANUAL',
    opens_at:new Date((now-60)*1000).toISOString(),deadline_at:new Date((now+3600)*1000).toISOString(),...overrides }
}

async function gradedFixture(s,{peer=true,risk='low',mode='MANUAL',windowSeconds=3600,mixedLanguage=false,simulatorSamples=false}={}) {
  const rev=revisionFixture(s,{approved:!mixedLanguage,...(simulatorSamples && { statement: 'Add two numbers.' })})
  if (mixedLanguage) {
    s.db.prepare('INSERT INTO languages VALUES (?,?,?,?,?)').run(rev,'python','SYNTHETIC','template','[]')
    s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(rev)
  }
  const classroom=(await s.call('teacher','/classes',{method:'POST',body:{name:'Results'}})).body.id
  const delivery=await s.call('teacher','/deliveries',{method:'POST',body:schedule(s,rev,classroom,
    {student_codes:peer?['0001','0002']:['0001'],mode,
      deadline_at:new Date((s.db.prepare('SELECT unixepoch() now').get().now+windowSeconds)*1000).toISOString()})})
  assert.equal(delivery.status,201)
  const ids=[]
  for (const name of peer?['alice','bob']:['alice']) {
    const id=randomUUID(); ids.push(id)
    const source=simulatorSamples ? samples.cpp[name==='alice'?0:1] : 'MOCK source never executed'
    s.db.prepare(`INSERT INTO submissions VALUES (?,?,?,?,?,?,?,unixepoch())`)
      .run(id,delivery.body.id,s.people[name].id,rev,mixedLanguage && name==='alice'?'python':'cpp',source,simulatorSamples ? createHash('sha256').update(source).digest('hex') : 'a'.repeat(64))
  }
  const batch=randomUUID()
  s.db.prepare(`INSERT INTO batches VALUES (?,?,'GRADE_NOW',unixepoch(),?,?)`).run(batch,delivery.body.id,'b'.repeat(64),ids.length)
  if (peer && !mixedLanguage) s.db.prepare("UPDATE scans SET availability='AVAILABLE' WHERE batch_id=?").run(batch)
  for (const id of ids) {
    for (const stage of ['JUDGE','STATIC','ASSESS']) {
      s.db.prepare(`INSERT INTO jobs(id,job_key,generation,stage,submission_id,state,available_at,max_attempts,result_hash,provider,evidence_json)
        VALUES (?,?,1,?,?,'SUCCEEDED',unixepoch(),3,?,'MOCK','{}')`)
        .run(randomUUID(),stage+':'+id,stage,id,'c'.repeat(64))
    }
    s.db.prepare(`INSERT INTO evaluations VALUES (?,0,825,?,'Synthetic AI feedback','[]',?,1,0)`)
      .run(id,peer && !mixedLanguage?risk:null,'d'.repeat(64))
  }
  return {delivery:delivery.body.id,submission:ids[0],peer:ids[1],batch,deadline:Date.parse(delivery.body.deadline_at)/1000}
}


export { setup, revisionFixture, schedule, gradedFixture }
