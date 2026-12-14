import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import * as auth from '../../src/modules/auth/seed.js';
import type { AuthUser } from '../../src/modules/auth/auth.js';

test('seed bcrypt/idempotent và không ghi đè tài khoản ngoài PoC',async()=>{
  assert.equal(typeof auth.seedSyntheticUsers,'function','Còn thiếu chức năng seed tài khoản synthetic');
  const rows=new Map<string,AuthUser>();
  const store={
    async findById(id:string){return rows.get(id)??null;},
    async findByUsername(name:string){return [...rows.values()].find(row=>row.username===name)??null;},
    async save(row:AuthUser){rows.set(row.id,row);}
  };
  const password='synthetic-test-seed-only';
  await auth.seedSyntheticUsers(store,password);
  assert.equal(rows.size,2);
  for(const row of rows.values()){
    assert.equal(await bcrypt.compare(password,row.password_hash),true);
    assert.notEqual(password,row.password_hash);
    assert.equal(bcrypt.getRounds(row.password_hash),12);
  }
  const before=[...rows.values()].map(row=>row.password_hash);
  await auth.seedSyntheticUsers(store,password);
  assert.equal(rows.size,2);
  assert.deepEqual([...rows.values()].map(row=>row.password_hash),before);
  const [first]=rows.values(); assert.ok(first);
  rows.delete(first.id); rows.set('outside',{...first,id:'outside'});
  const snapshot=JSON.stringify([...rows.values()]);
  await assert.rejects(auth.seedSyntheticUsers(store,password),/xung đột/i);
  assert.equal(JSON.stringify([...rows.values()]),snapshot);
  await assert.rejects(auth.seedSyntheticUsers(store,'short'),/mật khẩu/i);
});
