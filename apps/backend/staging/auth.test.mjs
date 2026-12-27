import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { randomBytes, createHash } from 'node:crypto'
import worker from './worker.mjs'

for (const extendedSchema of [false, true])
test('synthetic registration, both roles, rotation, logout and persistence · ' + (extendedSchema ? 'staging schema' : 'base schema'), async (t) => {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  t.after(() => db.close())
  if (extendedSchema) {
    db.exec('ALTER TABLE demo_users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1')
    db.exec('ALTER TABLE demo_users ADD COLUMN created_at INTEGER')
  }
  const DB = {prepare(sql) { return {bind(...args) {
    return { first: () => db.prepare(sql).get(...args), run: () => db.prepare(sql).run(...args) }
  }}}}
  const base = 'https://staging.example'
  const call = (path,body,headers={}) => worker.fetch(new Request(base+'/api/v1/'+path, {
    method: body ? 'POST':'GET', headers:{Origin:base,'Content-Type':'application/json','X-Auth-Request':'1',...headers},
    body:body ? JSON.stringify(body) : undefined
  }), {DB})
  for (const role of ['STUDENT','LECTURER']) {
    const student = role === 'STUDENT'
    const username = student ? 'demo_s1':'demo_lecturer'
    const password = randomBytes(32).toString('hex')
    db.prepare('INSERT INTO demo_slots VALUES (?,?,?)').run(username,role,createHash('sha256').update(password).digest('hex'))
    const login = {username,password}
    const form = {...login,display_name:'Demo 1',student_code:'DEMO01'}
    if (student) {
      assert.equal((await call('auth/login',login)).status,401)
      assert.equal((await call('auth/register',{...form,role:'LECTURER'})).status,400)
      assert.equal((await call('auth/register',form)).status,201)
      assert.equal((await call('auth/register',form)).status,409)
    } else db.exec("INSERT INTO demo_users(id,username,display_name,student_code) VALUES ('lecturer','demo_lecturer','Demo Lecturer',NULL)")
    assert.equal((await call('auth/login',login,{Origin:'https://bad.example'})).status,403)
    assert.equal((await call('auth/login',{username,password:'0'.repeat(64)})).status,401)
    const r=await call('auth/login',login)
    const cookie=r.headers.get('set-cookie').split(';')[0]
    const old={Authorization:'Bearer '+(await r.json()).data.access_token}
    const user=(await (await call('auth/me',null,old)).json()).data
    assert.equal(user.role,role)
    assert.equal((await call('assignments',{},old)).status,student?403:501)
    assert.equal((await call('assignments/join',{},old)).status,student?501:403)
    const fresh=await call('auth/refresh',{}, {cookie})
    const data=(await fresh.json()).data
    assert.equal(data.user.id,user.id)
    assert.equal((await call('auth/refresh',{}, {cookie})).status,401)
    assert.equal((await call('auth/me',null,old)).status,401)
    const current={Authorization:'Bearer '+data.access_token}
    assert.equal((await call('auth/logout',{},current)).status,200)
    assert.equal((await call('auth/me',null,current)).status,401)
    assert.equal((await call('auth/refresh',{}, {cookie:fresh.headers.get('set-cookie').split(';')[0]})).status,401)
    assert.equal((await call('auth/login',login)).status,200)
  }
})
