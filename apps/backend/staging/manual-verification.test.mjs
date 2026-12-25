import worker from './worker.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {setup,revisionFixture,schedule} from './v14-test-support.mjs'

test('Gemini draft review, stale edits, revocation, approval and custom delivery', async t => {
  const s = setup({entrypoint:worker})
  t.after(s.close)
  const revision = revisionFixture(s,{approved:false})
  s.db.prepare("UPDATE revisions SET statement='Custom array problem' WHERE id=?").run(revision)
  const id = crypto.randomUUID()
  s.db.prepare("INSERT INTO tests VALUES(?,?,2,'PUBLIC','3','6','GEMINI',0,0)").run(id,revision)
  s.db.prepare('UPDATE tests SET selected=0 WHERE revision_id=?').run(revision)
  const base = '/revisions/' + revision
  const path = base + '/tests/' + id
  const edit = (version, input) => s.call('teacher',path,{method:'PATCH',body:{version,input,expected_output:'7\n',visibility:'PUBLIC'}})
  const verify = version => s.call('teacher',path+'/verify',{method:'POST',body:{version}})
  const approve = () => s.call('teacher',base+'/approve',{method:'POST',body:{test_ids:[id]}})
  assert.equal((await approve()).status,422)
  assert.equal((await edit(1,'2 5')).body.test.version,2)
  assert.equal((await edit(1,'stale')).body.code,'STALE_TEST')
  const checked = (await verify(2)).body.test
  assert.equal(checked.verified_by,s.people.teacher.id)
  assert.equal(checked.verification_method,'MANUAL')
  assert.equal((await edit(3,'1')).body.code,'DUPLICATE_INPUT')
  assert.equal((await edit(3,'4')).body.test.verified,false)
  assert.equal((await approve()).status,422)
  assert.equal((await verify(4)).status,200)
  const rows = (await s.call('teacher',base+'/tests')).body.tests
  assert.equal(rows.find(row=>row.id===id).version,5)
  assert.equal((await approve()).status,200)
  assert.equal((await edit(5,'5')).body.code,'IMMUTABLE')
  const room = (await s.call('teacher','/classes',{method:'POST',body:{name:'QA'}})).body.id
  assert.equal((await s.call('teacher','/deliveries',{method:'POST',body:{
    ...schedule(s,revision,room),student_codes:['0001'],
  }})).status,201)
})
