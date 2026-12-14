import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import type { AssignmentRepository, AssignmentRow, NewDraft } from '../../src/modules/assignments/assignment.types.js';

test('Assignment HTTP — mock repository synthetic có ownership/membership',async t=>{
  const user={id:'00000000-0000-4000-8000-000000000024',username:'synthetic_lecturer',display_name:'Synthetic Lecturer',role:'LECTURER' as const,student_code:null,password_hash:'UNUSED_SYNTHETIC',is_active:true};
  const student={...user,id:'00000000-0000-4000-8000-000000000025',username:'synthetic_student',role:'STUDENT' as const,student_code:'SYNTHETIC-025'};
  const other={...user,id:'00000000-0000-4000-8000-000000000026',username:'other_lecturer'};
  const config={jwtSecret:'synthetic-tests-only-secret-0123456789012345',jwtIssuer:'tests',jwtAudience:'tests',revocations:{async isRevoked(){return false;},async revoke(){}}}; // Mock test, không phải fallback runtime.
  const users={findById:async(id:string)=>[user,student,other].find(row=>row.id===id)??null,findByUsername:async()=>null};
  const rows=new Map<string,AssignmentRow>();
  const members=new Set<string>();
  let unavailable=false;
  const visible=(row:AssignmentRow,actor:{id:string;role:string})=>actor.role==='LECTURER'?row.lecturer_id===actor.id:row.status!=='DRAFT'&&members.has(row.id+':'+actor.id);
  const repository:AssignmentRepository={
    async updateDraft(){throw Error('Not used in read/create tests');},
    async replaceTests(){throw Error('Not used in read/create tests');},
    async replaceRubric(){throw Error('Not used in read/create tests');},
    async open(){throw Error('Not used in read/create tests');},
    async join(){throw Error('Not used in read/create tests');},
    async createDraft(data:NewDraft){
      if(unavailable)throw new Error('PRIVATE-DB-DETAIL');
      const existing=[...rows.values()].find(row=>row.lecturer_id===data.lecturer_id&&row.creation_key===data.creation_key);
      if(existing)return {assignment:existing,created:false};
      const row={...data,status:'DRAFT' as const};rows.set(row.id,row);return {assignment:row,created:true};
    },
    async listVisible(actor,page,limit){
      if(unavailable)throw new Error('PRIVATE-DB-DETAIL');
      const found=[...rows.values()].filter(row=>visible(row,actor));
      return {rows:found.slice((page-1)*limit,page*limit),total:found.length};
    },
    async findVisibleById(id,actor){
      if(unavailable)throw new Error('PRIVATE-DB-DETAIL');
      const row=rows.get(id);if(!row||!visible(row,actor))return null;
      const cases=[{input_text:'public',expected_output:'1',is_public:true},{input_text:'PRIVATE_HIDDEN_TEST',expected_output:'2',is_public:false}];
      return {assignment:row,statement:row.statement,template_code:row.template_code,test_cases:cases.filter(c=>actor.role==='LECTURER'||c.is_public),rubric:[{criterion_key:'correctness',label:'Synthetic',description:'Synthetic',max_score:'10.00'}]};
    }
  };
  const app=createApp(users,config,repository);
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const base=`http://127.0.0.1:${address.port}/api/v1/assignments`;
  const token=(actor=user)=>jwt.sign({},config.jwtSecret,{subject:actor.id,issuer:config.jwtIssuer,audience:config.jwtAudience,expiresIn:3600,algorithm:'HS256'});
  const auth=(actor:{id:string}=user)=>({Authorization:`Bearer ${token(actor as typeof user)}`});
  const input={title:'Synthetic Assignment',statement:'Nội dung giả',language:'python'};
  const create=(body:unknown=input,key:string|undefined=randomUUID(),actor:{id:string}=user)=>fetch(base,{method:'POST',headers:{...auth(actor),'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)});
  async function expectError(response:Response,status:number,code:string){
    assert.equal(response.status,status);const body=await response.json();assert.equal(body.error.code,code);
    assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(body.request_id,response.headers.get('x-request-id'));
    assert.equal(JSON.stringify(body).includes('PRIVATE-DB-DETAIL'),false);return body;
  }
  let id='';const key=randomUUID();
  try{
    await t.test('Create DRAFT 201 và whitelist, owner lấy từ JWT',async()=>{
      const response=await create(input,key);assert.equal(response.status,201,'Scaffold còn thiếu API tạo Assignment');
      const body=await response.json();id=body.data.id;assert.equal(body.data.status,'DRAFT');
      assert.deepEqual(Object.keys(body.data).sort(),['id','title','language','status','deadline_at'].sort());
      assert.equal(rows.get(id)?.lecturer_id,user.id);
    });
    await t.test('Replay cùng key/payload trả 200 cùng ID',async()=>{
      const response=await create({...input,template_code:'',deadline_at:null},key);assert.equal(response.status,200);assert.equal((await response.json()).data.id,id);assert.equal(rows.size,1);
    });
    await t.test('Cùng key khác payload trả 409, không ghi đè',async()=>{
      await expectError(await create({...input,title:'Changed'},key),409,'IDEMPOTENCY_CONFLICT');assert.equal(rows.get(id)?.title,input.title);
    });
    await t.test('Key scoped theo owner',async()=>{assert.equal((await create(input,key,other)).status,201);});
    await t.test('Student không tạo được bài, dù body chưa hợp lệ',async()=>{await expectError(await create({},randomUUID(),student),403,'ACCESS_DENIED');});
    await t.test('Thiếu JWT cả 3 API đều 401',async()=>{
      for(const [method,url]of [['GET',base],['GET',base+'/'+randomUUID()],['POST',base]])await expectError(await fetch(url!,{method}),401,'TOKEN_INVALID');
    });
    for(const bad of [{...input,lecturer_id:other.id},{...input,status:'OPEN'},{...input,title:' '},{...input,title:'x'.repeat(256)},{...input,statement:''},{...input,statement:'a'.repeat(20001)},{...input,language:'javascript'},{...input,language:{toString:null}},{...input,template_code:42},null,[],{}]){
      await t.test('Input sai/thừa field bị từ chối',async()=>{await expectError(await create(bad),400,'INVALID_REQUEST');});
    }
    await t.test('Idempotency-Key thiếu hoặc không phải UUID',async()=>{
      await expectError(await create(input,''),400,'INVALID_REQUEST');await expectError(await create(input,'not-uuid'),400,'INVALID_REQUEST');
    });
    await t.test('Deadline sai và ngày không tồn tại bị từ chối',async()=>{
      for(const deadline_at of ['tomorrow','2026-02-30T12:00:00Z',123])await expectError(await create({...input,deadline_at}),422,'INVALID_DEADLINE');
    });
    await t.test('Deadline offset được chuẩn hóa UTC và idempotent',async()=>{
      const dateKey=randomUUID();const response=await create({...input,deadline_at:'2026-12-20T14:00:00+07:00'},dateKey);assert.equal(response.status,201);
      assert.equal((await response.json()).data.deadline_at,'2026-12-20T07:00:00.000Z');
      assert.equal((await create({...input,deadline_at:'2026-12-20T07:00:00Z'},dateKey)).status,200);
    });
    await t.test('List lecturer chỉ thấy bài mình sở hữu, có pagination',async()=>{
      const response=await fetch(base+'?page=1&limit=1',{headers:auth()});assert.equal(response.status,200);const body=await response.json();
      assert.equal(body.data.length,1);assert.equal(body.pagination.page,1);assert.equal(body.pagination.limit,1);assert.equal(body.pagination.total,[...rows.values()].filter(row=>row.lecturer_id===user.id).length);
    });
    await t.test('Get owner trả detail, rubric decimal string và cả hidden test',async()=>{
      const response=await fetch(base+'/'+id,{headers:auth()});assert.equal(response.status,200);const body=await response.json();
      assert.equal(body.data.assignment.id,id);assert.equal(body.data.test_cases.length,2);assert.equal(body.data.rubric[0].max_score,'10.00');
      assert.deepEqual(Object.keys(body.data).sort(),['assignment','statement','template_code','test_cases','rubric'].sort());
      assert.equal('lecturer_id' in body.data.assignment,false);
    });
    await t.test('Lecturer ngoài quyền và ID không tồn tại đều 404',async()=>{
      const denied=await expectError(await fetch(base+'/'+id,{headers:auth(other)}),404,'ASSIGNMENT_NOT_FOUND');
      const missing=await expectError(await fetch(base+'/'+randomUUID(),{headers:auth(other)}),404,'ASSIGNMENT_NOT_FOUND');assert.deepEqual(denied.error,missing.error);
    });
    await t.test('Student member vẫn không thấy DRAFT; OPEN chỉ thấy public tests',async()=>{
      members.add(id+':'+student.id);
      await expectError(await fetch(base+'/'+id,{headers:auth(student)}),404,'ASSIGNMENT_NOT_FOUND');
      let response=await fetch(base,{headers:auth(student)});assert.equal((await response.json()).data.length,0);
      rows.get(id)!.status='OPEN';
      response=await fetch(base+'/'+id,{headers:auth(student)});assert.equal(response.status,200);const body=await response.json();
      assert.equal(body.data.test_cases.length,1);assert.equal(JSON.stringify(body).includes('PRIVATE_HIDDEN_TEST'),false);
      const fixture = JSON.parse(readFileSync(join(__dirname, '../fixtures/assignment-student-open.json'), 'utf8'));
      assert.deepEqual(body, {
        ...fixture, data: { ...fixture.data, assignment: { ...fixture.data.assignment, id } }
      });
      response=await fetch(base,{headers:auth(student)});assert.equal((await response.json()).pagination.total,1);
      members.delete(id+':'+student.id);await expectError(await fetch(base+'/'+id,{headers:auth(student)}),404,'ASSIGNMENT_NOT_FOUND');
    });
    await t.test('Pagination hoặc ID malformed trả 400',async()=>{
      for(const query of ['?page=0','?page=1.5','?limit=101','?page=1&page=2','?unknown=1','?page=9007199254740991'])await expectError(await fetch(base+query,{headers:auth()}),400,'INVALID_REQUEST');
      await expectError(await fetch(base+'/not-uuid',{headers:auth()}),400,'INVALID_REQUEST');
    });
    await t.test('Body lớn nhưng trong giới hạn assignment được nhận; JSON/media type lỗi',async()=>{
      assert.equal((await create({...input,statement:'a'.repeat(15000)})).status,201);
      await expectError(await fetch(base,{method:'POST',headers:{...auth(),'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:'{'}),400,'INVALID_REQUEST');
      await expectError(await fetch(base,{method:'POST',headers:{...auth(),'Content-Type':'text/plain'},body:'bad'}),415,'UNSUPPORTED_MEDIA_TYPE');
      await expectError(await create({...input,template_code:'a'.repeat(1100000)}),413,'REQUEST_TOO_LARGE');
    });
    await t.test('DB lỗi trả 503 không leak',async()=>{
      unavailable=true;try{
        await expectError(await create(),503,'SERVICE_UNAVAILABLE');await expectError(await fetch(base,{headers:auth()}),503,'SERVICE_UNAVAILABLE');await expectError(await fetch(base+'/'+id,{headers:auth()}),503,'SERVICE_UNAVAILABLE');
      }finally{unavailable=false;}
    });
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
