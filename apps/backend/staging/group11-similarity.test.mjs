import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import worker from './worker.mjs'
import { advanceSimilarity, syntheticSource } from './group11-similarity.mjs'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'

async function fixture(t) {
  const s = setup({ entrypoint:worker })
  t.after(s.close)
  const rev = revisionFixture(s, { approved: false })
  s.db.prepare("INSERT INTO languages VALUES (?,'python','SYNTHETIC','','[]')").run(rev)
  s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(rev)
  for (const [actor, name] of [['alice','qa_csd_stage_a'], ['bob','qa_csd_stage_b']]) {
    s.db.prepare("INSERT INTO demo_slots SELECT ?,role,lower(hex(randomblob(32))) FROM demo_slots WHERE username=?").run(name, actor)
    s.db.prepare('UPDATE demo_users SET username=? WHERE id=?').run(name, s.people[actor].id)
  }
  const room = await s.call('teacher','/classes',{ method:'POST', body:{ name:'Synthetic scan' } })
  const delivery = await s.call('teacher','/deliveries',{ method:'POST', body:schedule(s,rev,room.body.id,{student_codes:['0001','0002']}) })
  assert.equal(delivery.status,201)
  const digest = createHash('sha256').update(syntheticSource).digest('hex')
  for (const actor of ['alice','bob']) {
    s.db.prepare("INSERT INTO submissions VALUES (?,?,?,?,'python',?,?,unixepoch())")
      .run(randomUUID(),delivery.body.id,s.people[actor].id,rev,syntheticSource,digest)
  }
  const batch = randomUUID()
  s.db.prepare("INSERT INTO batches VALUES (?,?,'GRADE_NOW',unixepoch(),?,2)").run(batch,delivery.body.id,'b'.repeat(64))
  const env = { DB:s.DB, GROUP11_SYNTHETIC_BATCH:batch, GROUP11_SIMILARITY_KEY:'mock' }
  return { s, delivery:delivery.body.id, advance:request => advanceSimilarity(env,request),
    scan:() => s.db.prepare('SELECT * FROM scans WHERE batch_id=?').get(batch) }
}

for (const fault of ['503','timeout','invalid ID']) test('Similarity POST becomes unavailable after '+fault, async t => {
  const f = await fixture(t)
  let posts = 0
  const request = async () => {
    posts++
    if (fault === 'timeout') throw new DOMException('Timed out','TimeoutError')
    return fault === '503' ? new Response(null,{status:503}) : Response.json({})
  }
  await assert.rejects(f.advance(request))
  await f.advance(request)
  assert.equal(posts,1)
  assert.equal(f.scan().reason,'PROVIDER_ERROR')
  assert.equal(f.scan().availability,'UNAVAILABLE')
})

test('expired claim without scan ID is terminal, even if the original POST returns later', async t => {
  const f = await fixture(t)
  const entered = Promise.withResolvers(), ack = Promise.withResolvers()
  const post = f.advance(async () => { entered.resolve(); return ack.promise })
  await entered.promise
  const unexpected = () => assert.fail('duplicate request')
  f.s.advance(59)
  await f.advance(unexpected)
  assert.equal(f.scan().availability,'WAITING')
  f.s.advance(1)
  await f.advance(unexpected)
  ack.resolve(Response.json({scan_id:'late'}))
  await post
  assert.equal(f.scan().reason,'PROVIDER_ERROR')
  assert.equal(f.scan().external_id,null)
})

test('a saved scan ID resumes via GET and exposes the documented provider', async t => {
  const f = await fixture(t)
  let rows
  await f.advance(async (_, init) => {
    rows = JSON.parse(init.body).submissions
    return Response.json({scan_id:'synthetic'})
  })
  await assert.rejects(f.advance(async () => new Response(null,{status:503})))
  await f.advance(async (url, init) => {
    assert.ok(url.endsWith('/synthetic'))
    assert.equal(init.method ?? 'GET','GET')
    return Response.json({scan_id:'synthetic',status:'done',results:rows.map((row,i) => ({
      ...row, matched_with_submission_id:rows[1-i].submission_id, max_similarity:95, matched_lines:[{from_line:1,to_line:2}],
    }))})
  })
  assert.equal(f.scan().availability,'AVAILABLE')
  const pair = await f.s.call('teacher','/deliveries/'+f.delivery+'/submissions/'+rows[0].submission_id+'/pairs')
  assert.equal(pair.status,200)
  assert.equal(pair.body.provider,'GROUP11')
  const spec = JSON.parse(readFileSync(new URL('../../../docs/v1.4/review05/OpenAPI-v1.4.json', import.meta.url)))
  const schema = Object.values(spec.paths).find(path => path.get?.operationId === 'pairs').get.responses['200'].content['application/json'].schema
  assert.ok(schema.properties.provider.enum.includes(pair.body.provider))
})

test('GET 404 waits for visibility then settles a missing scan without reposting', async t => {
  const f = await fixture(t)
  await f.advance(async () => Response.json({scan_id:'lost'}))
  let gets = 0
  const missing = async (url, init) => {
    assert.ok(url.endsWith('/lost'))
    assert.equal(init.method ?? 'GET','GET')
    gets++
    return new Response(null,{status:404})
  }
  f.s.advance(299)
  await f.advance(missing)
  assert.equal(f.scan().availability,'WAITING')
  f.s.advance(1)
  await f.advance(missing)
  await f.advance(() => assert.fail('terminal scan contacted provider'))
  assert.equal(gets,2)
  assert.equal(f.scan().availability,'UNAVAILABLE')
  assert.equal(f.scan().reason,'PROVIDER_ERROR')
  assert.equal(f.scan().external_id,'lost')
})
