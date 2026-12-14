import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import * as auth from '../../src/modules/auth/auth.middleware.js';
import { publicUser } from '../../src/modules/auth/auth.js';
import type { AuthUser, AuthConfig, UserRepository } from '../../src/modules/auth/auth.js';

const config: AuthConfig = {
  jwtSecret: 'unit-test-only-key-012345678901234567890123456789',
  jwtIssuer: 'synthetic-tests', jwtAudience: 'synthetic-tests',
  revocations: { async isRevoked() { return false; }, async revoke() {} } // Mock rõ ràng; runtime dùng Redis.
};

test('HTTP auth security — repository mock synthetic, không phải DB integration', async t => {
  const student: AuthUser = {
    id: '00000000-0000-4000-8000-000000000011', username: 'synthetic_student',
    display_name: 'Synthetic Student', role: 'STUDENT', student_code: 'SYNTHETIC-011',
    is_active: true, password_hash: await bcrypt.hash('synthetic-test-only', 4)
  };
  const lecturer: AuthUser = { ...student, id:'00000000-0000-4000-8000-000000000012', username:'synthetic_lecturer', role:'LECTURER', student_code:null };
  let unavailable = false;
  const rows = new Map([student, lecturer].map(row => [row.id,row]));
  const users: UserRepository = {
    async findByUsername(name) { if (unavailable) throw new Error('PRIVATE-DB-DETAIL'); return [...rows.values()].find(row=>row.username===name) ?? null; },
    async findById(id) { if (unavailable) throw new Error('PRIVATE-DB-DETAIL'); return rows.get(id) ?? null; }
  };
  const app = createApp(users,config);
  const server = app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const address=server.address(); assert.ok(address && typeof address!=='string');
  const base=`http://127.0.0.1:${address.port}`;
  const login=(body:unknown,headers:Record<string,string>={})=>fetch(base+'/api/v1/auth/login',{
    method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)
  });
  const sign=(options:jwt.SignOptions={},payload:object={})=>jwt.sign(payload,config.jwtSecret,{
    algorithm:'HS256',subject:student.id,expiresIn:3600,issuer:config.jwtIssuer,audience:config.jwtAudience,...options
  });
  const me=(token?:string)=>fetch(base+'/api/v1/auth/me',{headers:token ? {Authorization:`Bearer ${token}`} : {}});
  async function error(response:Response,status:number,code:string) {
    assert.equal(response.status,status);
    const body=await response.json();
    assert.equal(body.success,false); assert.equal(body.error.code,code);
    assert.match(body.request_id,/^[A-Za-z0-9._-]{1,64}$/);
    assert.equal(response.headers.get('x-request-id'),body.request_id);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(JSON.stringify(body).includes('PRIVATE-DB-DETAIL'),false);
    return body;
  }
  try {
    await t.test('login sai password, không tồn tại và inactive có cùng lỗi',async()=>{
      const wrong=await error(await login({username:student.username,password:'wrong'}),401,'INVALID_CREDENTIALS');
      const missing=await error(await login({username:'not-found',password:'wrong'}),401,'INVALID_CREDENTIALS');
      student.is_active=false;
      try { const inactive=await error(await login({username:student.username,password:'synthetic-test-only'}),401,'INVALID_CREDENTIALS'); assert.equal(wrong.error.message,inactive.error.message); }
      finally { student.is_active=true; }
      assert.equal(wrong.error.message,missing.error.message);
    });
    for (const body of [{},null,[],{username:1,password:'x'},{username:student.username,password:'x',role:'LECTURER'},{username:'',password:''},{username:'x',password:'a'.repeat(73)}]) {
      await t.test('input sai bị từ chối: '+JSON.stringify(body),async()=>{await error(await login(body),400,'INVALID_REQUEST');});
    }
    await t.test('JSON malformed',async()=>{await error(await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'}),400,'INVALID_REQUEST');});
    await t.test('media type sai',async()=>{await error(await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'text/plain'},body:'synthetic'}),415,'UNSUPPORTED_MEDIA_TYPE');});
    await t.test('body quá lớn',async()=>{await error(await login({username:'x',password:'a'.repeat(20000)}),413,'REQUEST_TOO_LARGE');});
    await t.test('JWT login có exp/iss/aud/sub và header no-store/request ID',async()=>{
      const response=await login({username:lecturer.username,password:'synthetic-test-only'},{'X-Request-ID':'synthetic-request-1'});
      assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('x-request-id'),'synthetic-request-1');
      const body=await response.json(); const claims=jwt.verify(body.data.access_token,config.jwtSecret) as jwt.JwtPayload;
      assert.equal(claims.exp! - claims.iat!,3600); assert.equal(claims.sub,lecturer.id);
      assert.equal(claims.iss,config.jwtIssuer); assert.equal(claims.aud,config.jwtAudience);
      assert.deepEqual(Object.keys(body.data.user).sort(),['id','username','display_name','role','student_code'].sort());
    });
    await t.test('me với token hợp lệ trả whitelist',async()=>{
      const response=await me(sign()); assert.equal(response.status,200);
      assert.deepEqual((await response.json()).data,publicUser(student));
    });
    await t.test('thiếu token',async()=>{await error(await me(),401,'TOKEN_INVALID');});
    await t.test('token rác',async()=>{await error(await me('bad-token'),401,'TOKEN_INVALID');});
    await t.test('sai chữ ký',async()=>{await error(await me(jwt.sign({sub:student.id},'different-test-key')),401,'TOKEN_INVALID');});
    await t.test('token hết hạn',async()=>{await error(await me(sign({expiresIn:-1})),401,'TOKEN_EXPIRED');});
    await t.test('sai issuer',async()=>{await error(await me(sign({issuer:'other'})),401,'TOKEN_INVALID');});
    await t.test('sai audience',async()=>{await error(await me(sign({audience:'other'})),401,'TOKEN_INVALID');});
    await t.test('sai algorithm',async()=>{await error(await me(sign({algorithm:'HS384'})),401,'TOKEN_INVALID');});
    await t.test('token không có exp',async()=>{
      const token=jwt.sign({sub:student.id,iss:config.jwtIssuer,aud:config.jwtAudience},config.jwtSecret);
      await error(await me(token),401,'TOKEN_INVALID');
    });
    await t.test('tài khoản bị tắt sau login',async()=>{
      const token=sign(); student.is_active=false;
      try { await error(await me(token),403,'ACCESS_DENIED'); } finally { student.is_active=true; }
    });
    await t.test('user không tồn tại sau login',async()=>{
      rows.delete(student.id);
      try { await error(await me(sign()),401,'TOKEN_INVALID'); } finally { rows.set(student.id,student); }
    });
    await t.test('DB unavailable không leak lỗi ở login/me',async()=>{
      unavailable=true;
      try { await error(await login({username:student.username,password:'synthetic-test-only'}),503,'SERVICE_UNAVAILABLE'); await error(await me(sign()),503,'SERVICE_UNAVAILABLE'); }
      finally { unavailable=false; }
    });
    await t.test('RBAC route chỉ tồn tại trong test: 401/403 và lecturer 200',async()=>{
      assert.equal(typeof auth.authenticate,'function','Còn thiếu middleware xác thực');
      assert.equal(typeof auth.requireRoles,'function','Còn thiếu middleware phân quyền');
      // App riêng: route thử nghiệm không bao giờ được gắn vào entrypoint thật.
      const express=(await import('express')).default;
      const probe=express();
      probe.get('/role-probe',auth.authenticate(users,config),auth.requireRoles('LECTURER'),(_req,res)=>res.sendStatus(200));
      const probeServer=probe.listen(0,'127.0.0.1'); await new Promise<void>(r=>probeServer.once('listening',r));
      const probeAddress=probeServer.address(); assert.ok(probeAddress && typeof probeAddress!=='string');
      const url=`http://127.0.0.1:${probeAddress.port}/role-probe`;
      try {
        assert.equal((await fetch(url)).status,401);
        assert.equal((await fetch(url,{headers:{Authorization:`Bearer ${sign({}, {role:'LECTURER'})}`}})).status,403);
        const token=sign({subject:lecturer.id}); assert.equal((await fetch(url,{headers:{Authorization:`Bearer ${token}`}})).status,200);
        lecturer.role='STUDENT';
        try { assert.equal((await fetch(url,{headers:{Authorization:`Bearer ${token}`}})).status,403); } finally { lecturer.role='LECTURER'; }
      } finally { probeServer.closeAllConnections(); await new Promise<void>(r=>probeServer.close(()=>r())); }
    });
    await t.test('rate limit login trả 429/Retry-After',async()=>{
      const limited=createApp(users,{...config,loginLimit:2});
      const limitedServer=limited.listen(0,'127.0.0.1'); await new Promise<void>(r=>limitedServer.once('listening',r));
      const a=limitedServer.address(); assert.ok(a && typeof a!=='string');
      try {
        const request=()=>fetch(`http://127.0.0.1:${a.port}/api/v1/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'missing',password:'wrong'})});
        assert.equal((await request()).status,401); assert.equal((await request()).status,401);
        const response=await request(); await error(response,429,'RATE_LIMIT_EXCEEDED'); assert.ok(Number(response.headers.get('retry-after'))>0);
      } finally { limitedServer.closeAllConnections(); await new Promise<void>(r=>limitedServer.close(()=>r())); }
    });
  } finally { server.closeAllConnections(); await new Promise<void>(r=>server.close(()=>r())); }
});
