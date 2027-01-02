import assert from 'node:assert/strict'
import test from 'node:test'
import { hash } from './core.mjs'
import { tick } from './grading.mjs'
import { generateApprovedViva } from './gemini-viva-qa.mjs'
import worker from './worker.mjs'
import { revisionFixture, schedule, setup } from './v14-test-support.mjs'

const inputs = {
  cpp: 'int positive(int x) {\n  return x > 0 ? x : 0;\n}',
  python: 'def positive(x):\n    return x if x > 0 else 0',
}
const questions = [
  { question: 'What happens for a negative input?', expected_answer: 'It returns zero.',
    evidence_lines: [{ from_line: 2, to_line: 2 }] },
  { question: 'What happens for an input of five?', expected_answer: 'It returns five.',
    evidence_lines: [{ from_line: 2, to_line: 2 }] },
]

for (const [language, source] of Object.entries(inputs)) {
  test(language + ' Grade Now persists Gemini Viva and protects the recipient answer read', async t => {
    const fixture = setup({ entrypoint: worker })
    t.after(fixture.close)
    const revision = revisionFixture(fixture, { approved: false, statement: 'Return the positive part.' })
    fixture.db.prepare('UPDATE languages SET language=?,template=? WHERE revision_id=?').run(language, '', revision)
    fixture.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
    const room = await fixture.call('teacher','/classes',{method:'POST',body:{name:'Synthetic Viva'}})
    const scheduled = await fixture.call('teacher','/deliveries',{method:'POST',
      body:schedule(fixture,revision,room.body.id,{student_codes:['0001','0002']})})
    assert.equal(scheduled.status,201)
    const delivery = scheduled.body.id
    const sample = { delivery_id: delivery, language, source_sha256: await hash(source), from_line: 2, to_line: 2 }
    const excerpt = source.split('\n')[1]
    const key = 'synthetic'
    const verifier = {
      GEMINI_VIVA_APPROVED_EXCERPTS:[{language,from_line:2,to_line:2,excerpt_sha256:await hash(excerpt)}],
      GEMINI_VIVA_PROJECT:'123456', GEMINI_VIVA_KEY_ID:'12345678-1234-1234-1234-123456789abc',
      GEMINI_VIVA_API_KEY:key,
      GEMINI_VIVA_GCP:{fetch:async url=>Response.json(url.endsWith('/billingInfo')?{billingEnabled:false}:{keyString:key})},
    }
    let externalCalls = 0
    const gemini = async (url, init) => generateApprovedViva(new Request(url,init),verifier,async (_, request) => {
      externalCalls += 1
      assert.equal(JSON.parse(request.body).contents[0].parts[0].text, '2: '+excerpt)
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(questions)}]}}]})
    })
    const env = { DB:fixture.DB,GEMINI_VIVA_APPROVED_SAMPLES:[sample],GEMINI_REGIONAL:{fetch:gemini} }
    async function submit(actor, text) {
      const origin = 'https://local.example'
      const form = new FormData()
      form.set('language',language)
      form.set('file',new File([text],language==='cpp'?'qa.cpp':'qa.py'))
      return worker.fetch(new Request(origin+'/api/v2/deliveries/'+delivery+'/submissions',{
        method:'POST',body:form,headers:{Origin:origin,Authorization:'Bearer '+fixture.people[actor].token,
          'Idempotency-Key':crypto.randomUUID()},
      }),env)
    }
    assert.equal((await submit('alice',source+'\n')).status,422)
    const submitted = await submit('alice',source)
    assert.equal(submitted.status,201)
    const { submission_id: submission } = await submitted.json()
    assert.equal((await submit('bob',source)).status,201)
    const current = fixture.db.prepare('SELECT revision FROM deliveries WHERE id=?').get(delivery)
    const path = '/deliveries/'+delivery
    assert.equal((await fixture.call('teacher',path+'/grade-now',{
      method:'POST',body:{revision:current.revision,confirm_close:true},
    })).status,202)

    await tick(fixture.DB,{viva:{samples:[sample],service:{fetch:gemini}}})
    assert.equal(externalCalls,1)
    const readiness = fixture.db.prepare('SELECT count(*) n FROM evaluations WHERE risk=? AND ready=?')
    assert.equal(readiness.get('high',0).n,1)
    await tick(fixture.DB,{viva:{samples:[sample],service:{fetch:gemini}}})
    await tick(fixture.DB,{viva:{samples:[sample],service:{fetch:gemini}}})
    assert.equal(readiness.get('high',1).n,2)
    assert.equal(externalCalls,2)

    const book = await fixture.call('teacher',path+'/gradebook')
    assert.equal(book.status,200)
    assert.deepEqual(book.body.find(row=>row.submission_id===submission).viva_source_excerpt,{from_line:2,to_line:2})
    const pairs = await fixture.call('teacher',path+'/submissions/'+submission+'/pairs')
    assert.equal(pairs.status,200)
    assert.equal(pairs.body.pairs[0].percent,100)
    const full = [{from_line:1,to_line:source.split('\n').length}]
    assert.deepEqual(pairs.body.pairs[0].left_lines,full)
    assert.deepEqual(pairs.body.pairs[0].right_lines,full)
    const viva = path+'/submissions/'+submission+'/viva'
    assert.deepEqual((await fixture.call('teacher',viva)).body,questions)
    assert.equal((await fixture.call('alice',viva)).status,403)
    assert.deepEqual((await fixture.call('alice',path+'/result/me')).body,{status:'MEET_LECTURER'})
    assert.equal(fixture.db.prepare('SELECT count(*) n FROM decisions').get().n,0)
  })
}

test('the private route refuses an unapproved excerpt before billing or generation calls', async () => {
  const result = await generateApprovedViva(new Request('https://gemini.internal/internal/viva/approved',{
    method:'POST',body:JSON.stringify({language:'python',from_line:1,to_line:1,excerpt:'unapproved'}),
  }),{GEMINI_VIVA_APPROVED_EXCERPTS:[],GEMINI_VIVA_GCP:{fetch:()=>assert.fail('unexpected billing request')}},
  ()=>assert.fail('unexpected Gemini request'))
  assert.equal(result.status,422)
})
