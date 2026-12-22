const Parser=require('@apidevtools/swagger-parser')
const Ajv=require('ajv')
const assert=require('node:assert/strict')
const fs=require('node:fs')
process.chdir(__dirname)
async function run(){
 const p=await Parser.validate('OpenAPI-v1.4.json')
 const ajv=new Ajv({strict:false,validateFormats:false})
 const schema={},docs=fs.readFileSync('05-API.md','utf8')
 let count=0
 for(const [path,v] of Object.entries(p.paths)){
  for(const [m,r] of Object.entries(v)){
   assert.ok(docs.includes('| '+m.toUpperCase()+' '+path+' |'),path)
   schema[r.operationId]=Object.values(r.responses)[0].content['application/json'].schema
   if(r.requestBody)schema[r.operationId+'Request']=Object.values(r.requestBody.content)[0].schema
  }
 }
 function check(name,payload,expected=true){
   const test=ajv.compile(schema[name])
   assert.equal(test(payload),expected,name+JSON.stringify(test.errors))
   count++
 }
 const sample=require('./Mock-R09.json')
 for(const example of [...Object.values(sample.responses_by_submission),sample.partial_example_A,sample.singleton_example])check('pairs',example)
 const examples=[...docs.matchAll(/```json\s*([\s\S]*?)```/g)].map(x=>JSON.parse(x[1]))
 assert.equal(examples.length,4)
 ;['previewGrade','gradeNowRequest','gradeNow','getBatch'].forEach((name,i)=>check(name,examples[i]))
 check('gradeNowRequest',{revision:9,confirm_close:false},false)
 check('myResult',{status:'MEET_LECTURER'})
 for(const field of ['question','expected_answer','proposed_score','final_score','private_reason'])check('myResult',{status:'PENDING_REVIEW',[field]:7},false)
 check('myResult',{status:'WAITING_DEADLINE'})
 for(const field of ['question','expected_answer','proposed_score','final_score','risk','ai_feedback','private_reason'])
   check('myResult',{status:'WAITING_DEADLINE',[field]:7},false)
 const waiting={submission_id:'1',student_id:'s',student_code:'s',held:false,language:'python',revision:0,status:'WAITING_DEADLINE',risk:'low'}
 check('gradebook',[waiting])
 check('gradebook',[{...waiting,final_score:8}],false)
 for(const invalid of [{risk:'medium'},{held:true},{risk:null,reason:'NO_PEER'}]) check('gradebook',[{...waiting,...invalid}],false)
 const published={status:'PUBLISHED',final_score:7,ai_feedback:'OK'}
 check('myResult',published)
 check('myResult',{...published,private_reason:'internal'},false)
 check('pairs',{availability:'UNAVAILABLE',pairs:[]},false)
 check('pairs',{availability:'UNAVAILABLE',pairs:[],reason:'PROVIDER_ERROR'})
 check('pairs',{availability:'AVAILABLE',pairs:[],reason:'NO_PEER'},false)
 check('gradebook',[{submission_id:'1',student_id:'s',student_code:'s',held:false,language:'python',revision:0,status:'PENDING_REVIEW',risk:null,reason:'NO_PEER'}])
 const revoke={decision:'REVOKE',revision:3,private_reason:'Recheck'}
 check('publishRequest',revoke)
 check('publishRequest',{...revoke,private_reason:' '},false)
 check('publishRequest',{...revoke,decision:'AUTO'},false)
 check('publish',{status:'REVOKED'})
 check('myResult',{status:'REVOKED'},false)
 const adjust={revision:1,decision:'ADJUST',final_score:7,viva_confirmed:true}
 check('publishRequest',adjust,false)
 check('publishRequest',{...adjust,private_reason:'Review'})
 check('runStatus',{status:'DONE',passed:1,total:2})
 check('runStatus',{status:'DONE',output:'3'})
 check('runStatus',{status:'DONE',passed:1,total:2,output:'3'},false)
 const mapping=require('./Job-errors.json')
 const jobOp=p.paths['/deliveries/{delivery_id}/jobs'].get
 assert.deepEqual(jobOp['x-roles'],['LECTURER'])
 assert.deepEqual([...new Set(Object.values(mapping))],p.components.schemas.JobBlocker.enum)
 const codes=fs.readFileSync('01-domain.review.sql','utf8').match(/error_code IS NULL OR error_code IN\(([^)]*)\)/)[1]
 assert.deepEqual(codes.replaceAll("'","").split(','),Object.keys(mapping))
 const page=require('./Job-examples.json'), [retry,scan,blocked]=page.items
 check('listJobs',page)
 check('listJobs',{items:[]})
 for(const field of ['lease_owner','error_code','evidence_json','source_code','expected_answer','fence'])
   check('listJobs',{items:[{...retry,[field]:'private'}]},false)
 for(const delta of [{stage:'RUN'},{state:'NEW'},{reason_code:'UNKNOWN'},{recovery_action:'CONTACT_SUPPORT'},{next_retry_at:undefined},{blocker_code:'AI_RESULT_UNCONFIRMED'}])
   check('listJobs',{items:[{...retry,...delta}]},false)
 check('listJobs',{items:[{...scan,submission_id:retry.submission_id}]},false)
 check('listJobs',{items:[{...blocked,blocker_code:'RAW'}]},false)
 assert.equal(Object.values(p.paths).flatMap(v=>Object.keys(v)).length,32)
 console.log('OK Swagger Parser, 32 documented operations, '+count+' sample/schema checks (Ajv, formats disabled)')
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
