import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import type { AuthUser } from '../../src/modules/auth/auth.js';

test('Register/Logout HTTP — mock repository và revocation store synthetic',async t=>{
  const rows=new Map<string,AuthUser>();const revoked=new Set<string>();let storeDown=false;
  const users={findById:async(id:string)=>rows.get(id)??null,findByUsername:async(name:string)=>[...rows.values()].find(u=>u.username===name)??null,
    async createStudent(data:AuthUser){if([...rows.values()].some(u=>u.username===data.username||u.student_code===data.student_code))return null;rows.set(data.id,data);return data;}};
  const config={jwtSecret:'synthetic-only-key-01234567890123456789012345',jwtIssuer:'tests',jwtAudience:'tests',revocations:{async isRevoked(token:string){if(storeDown)throw Error('PRIVATE-REDIS');return revoked.has(token);},async revoke(token:string,_exp:number){if(storeDown)throw Error('PRIVATE-REDIS');revoked.add(token);}}};
  const app=createApp(users,config);const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const base=`http://127.0.0.1:${addr.port}/api/v1/auth`;
  const input={username:'new_student',password:'synthetic-password-123',display_name:'Synthetic Student',student_code:'SYN-NEW'};
  const register=(body:unknown=input)=>fetch(base+'/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const login=()=>fetch(base+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:input.username,password:input.password})});
  const call=(path:string,token:string,method='GET')=>fetch(base+path,{method,headers:{Authorization:'Bearer '+token}});
  let token='';let second='';
  try{
    await t.test('Register 201 Student, bcrypt cost12, không trả hash/token',async()=>{const r=await register();assert.equal(r.status,201);const b=await r.json();assert.equal(b.data.role,'STUDENT');assert.equal('password_hash'in b.data,false);assert.equal('access_token'in b.data,false);const u=rows.get(b.data.id)!;assert.equal(await bcrypt.compare(input.password,u.password_hash),true);assert.equal(bcrypt.getRounds(u.password_hash),12);});
    await t.test('Trùng username/student code trả 409 và không ghi đè',async()=>{assert.equal((await register()).status,409);assert.equal((await register({...input,username:'other'})).status,409);assert.equal(rows.size,1);});
    for(const body of [{...input,role:'LECTURER'},{...input,is_active:true},{...input,password:'short'},{...input,password:'a'.repeat(73)},{...input,student_code:''},{...input,username:' x '},null,{}])await t.test('Register invalid/role injection trả400',async()=>{assert.equal((await register(body)).status,400);});
    await t.test('Login account mới; hai session cùng giây có token khác nhau',async()=>{const r=await login();assert.equal(r.status,200);token=(await r.json()).data.access_token;second=(await(await login()).json()).data.access_token;assert.notEqual(token,second);assert.equal((await call('/me',token)).status,200);});
    await t.test('Logout 200; token cũ 401, session khác vẫn 200',async()=>{const r=await call('/logout',token,'POST');assert.equal(r.status,200);assert.deepEqual((await r.json()).data,{logged_out:true});assert.equal((await call('/me',token)).status,401);assert.equal((await call('/me',second)).status,200);assert.equal((await call('/logout',token,'POST')).status,401);});
    await t.test('Logout không token 401',async()=>{assert.equal((await fetch(base+'/logout',{method:'POST'})).status,401);});
    await t.test('Không inject kho revocation thì protected fail-closed 503',async()=>{
      const isolated=createApp(users,{...config,revocations:undefined});const s=isolated.listen(0,'127.0.0.1');await new Promise<void>(r=>s.once('listening',r));const a=s.address();assert.ok(a&&typeof a!=='string');
      try{assert.equal((await fetch(`http://127.0.0.1:${a.port}/api/v1/auth/me`,{headers:{Authorization:'Bearer '+second}})).status,503);}
      finally{s.closeAllConnections();await new Promise<void>(r=>s.close(()=>r()));}
    });
    await t.test('Redis lỗi: protected/logout fail closed 503, không leak',async()=>{storeDown=true;try{for(const [path,method]of [['/me','GET'],['/logout','POST']]){const r=await call(path!,second,method);assert.equal(r.status,503);assert.equal(JSON.stringify(await r.json()).includes('PRIVATE-REDIS'),false);}}finally{storeDown=false;}assert.equal((await call('/me',second)).status,200);});
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
