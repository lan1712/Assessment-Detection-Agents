import test from 'node:test'
import assert from 'node:assert/strict'
import { revokeBody, comparison, publishBlock, reviewBody, canHold } from '../src/features/lecturer/gradebook/reviewModel.ts'

const row = { submission_id:'a', student_id:'1', student_code:'001', language:'python', status:'MEET_LECTURER', revision:3, proposed_score:8, risk:'high', held:false }
const peer = { ...row, submission_id:'b', student_id:'2', student_code:'002' }
const line = n => ({from_line:n,to_line:n})
const pair = {left_id:'b',right_id:'a',left_lines:[line(1)],right_lines:[line(2)],percent:80}
const scan = {availability:'AVAILABLE',pairs:[pair]}
const question = {question:'Explain',expected_answer:'Sum',evidence_lines:[line(2)]}
const evidence = { source:{language:'python',source_code:'x\ny'}, scan, viva:[question,{...question,question:'Why?'}], rows:[row,peer] }
test('pairs orient both sides and reject unrelated or self comparisons',()=>{
  assert.deepEqual(comparison(row,pair,evidence.rows),{peer, own:[line(2)], other:[line(1)]})
  assert.equal(comparison(peer,pair,evidence.rows).peer,row)
  for(const left_id of ['a','unknown']) assert.equal(comparison(row,{...pair,left_id},evidence.rows),undefined)
  assert.equal(comparison({...row,submission_id:'c'},pair,evidence.rows),undefined)
})
test('high risk requires evidence and explicit Viva confirmation',()=>{
  assert.equal(publishBlock(row,evidence,true),'')
  assert.ok(publishBlock(row,evidence,false))
  for(const viva of [[],[question],Array(4).fill(question),[question,{...question,evidence_lines:[line(3)]}]])
    assert.ok(publishBlock(row,{...evidence,viva},true))
  for(const change of [{held:true},{status:'PUBLISHED'},{status:'WAITING_DEADLINE'},{blocker_code:'AI_ACCESS_UNVERIFIED'},{proposed_score:undefined}])
    assert.ok(publishBlock({...row,...change},evidence,true))
  for(const availability of ['WAITING','PARTIAL','UNAVAILABLE'])
    assert.ok(publishBlock(row,{...evidence,scan:{availability,pairs:[]}},true))
})
test('no peer is distinct from provider failure, held can be released',()=>{
  const solo={...row,status:'PENDING_REVIEW',risk:null,reason:'NO_PEER'}
  const data={...evidence,scan:{availability:'UNAVAILABLE',reason:'NO_PEER',pairs:[]},rows:[solo]}
  assert.equal(publishBlock(solo,data,false),'')
  assert.ok(publishBlock(solo,{...data,scan:{...data.scan,reason:'PROVIDER_ERROR'}},false))
  assert.ok(canHold({...row,status:'HELD',held:true}))
  assert.ok(!canHold({...row,status:'PUBLISHED'}))
})
test('KEEP never sends previous private input; ADJUST separates public feedback and reason',()=>{
  const draft={adjust:false,score:'0',reason:' private ',feedback:' good ',confirmed:true}
  assert.deepEqual(reviewBody(row,draft),{revision:3,decision:'KEEP',viva_confirmed:true,teacher_feedback:'good'})
  assert.deepEqual(reviewBody(row,{...draft,adjust:true}),{revision:3,decision:'ADJUST',viva_confirmed:true,teacher_feedback:'good',final_score:0,private_reason:'private'})
  for(const score of ['','-1','10.01','1.234','1e0',' ']) assert.throws(()=>reviewBody(row,{...draft,adjust:true,score}))
  assert.throws(()=>reviewBody(row,{...draft,adjust:true,reason:' '}))
})

test('revoke only an active publication, with no public fields or Viva in the payload', () => {
  const published = {...row,status:'PUBLISHED',revision:7,final_score:7.25}
  assert.deepEqual(revokeBody(published,' correction '),{decision:'REVOKE',revision:7,private_reason:'correction'})
  for(const reason of ['  ', 'x'.repeat(1501)]) assert.throws(()=>revokeBody(published,reason))
  assert.throws(()=>revokeBody(row,'wrong grade'))
  assert.equal(canHold({...row,status:'PENDING_REVIEW'},true),false)
})
test('published corrections require ADJUST, current revision and high-risk Viva', () => {
  const published={...row,status:'PUBLISHED',final_score:7.25,revision:5}
  const draft={adjust:true,score:'8.5',reason:'correction',feedback:'Updated',confirmed:true}
  assert.ok(publishBlock(published,evidence,false,true))
  assert.ok(publishBlock(published,{...evidence,viva:[]},true,true))
  assert.equal(publishBlock(published,evidence,true,true),'')
  assert.throws(()=>reviewBody(published,{...draft,adjust:false}))
  assert.throws(()=>reviewBody(published,{...draft,confirmed:false}))
  assert.deepEqual(reviewBody(published,draft),{decision:'ADJUST',revision:5,final_score:8.5,
    private_reason:'correction',teacher_feedback:'Updated',viva_confirmed:true})
})
