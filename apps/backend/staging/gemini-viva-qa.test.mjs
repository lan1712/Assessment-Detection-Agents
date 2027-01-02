import test from 'node:test'
import assert from 'node:assert/strict'
import { generateApprovedViva, generateKadaneViva } from './gemini-viva-qa.mjs'
import { hash } from './core.mjs'

const excerpt = [
  '    if not nums:',
  '        return 0',
  '    current = best = nums[0]',
  '    for x in nums[1:]:',
  '        current = max(x, current + x)',
  '        best = max(best, current)',
  '    return best',
].join('\n')
const key = 'synthetic'
const request = (text = excerpt) => new Request('https://gemini.internal/internal/viva/kadane-qa', {
  method: 'POST', body: JSON.stringify({ excerpt: text }),
})
const config = (billing, verifiedKey = key) => ({
  GEMINI_VIVA_PROJECT: '123456',
  GEMINI_VIVA_KEY_ID: '12345678-1234-1234-1234-123456789abc',
  GEMINI_VIVA_API_KEY: key,
  GEMINI_VIVA_GCP: { fetch: async url => Response.json(url.endsWith('/billingInfo') ? billing : { keyString: verifiedKey }) },
})

test('approved regression excerpts pair Gemini questions with verified C++ and Python answers', async () => {
  const cppExcerpt = [
    'int longest_run(const std::vector<int>& values) {',
    '    if (values.empty()) return 0;',
    '    int current = 1, best = 1;',
    '    for (std::size_t i = 1; i < values.size(); ++i) {',
    '        current = values[i] > values[i - 1] ? current + 1 : 1;',
    '        if (current > best) best = current;',
    '    }',
    '    return best;',
  ].join('\n')
  const fixtures = [
    {language:'cpp', from_line:4, to_line:11, excerpt:cppExcerpt, line:8,
      answer:/\b3\b.*\b4\b/, geminiLines:[5,9]},
    {language:'python', from_line:2, to_line:8, excerpt, line:6,
      answer:/x > current \+ x.*current < 0/, geminiLines:[7]},
  ]
  for (const {line, answer, geminiLines, ...payload} of fixtures) {
    const {excerpt, ...scope} = payload
    const env = {...config({billingEnabled:false}),
      GEMINI_VIVA_APPROVED_EXCERPTS:[{...scope, excerpt_sha256:await hash(excerpt)}]}
    const questions = geminiLines.map((evidence,i)=>({
      question:'Gemini question '+i+'?', expected_answer:'Gemini answer',
      evidence_lines:[{from_line:evidence,to_line:evidence}],
    }))
    const approved = () => new Request('https://gemini.internal/internal/viva/approved', {
      method:'POST', body:JSON.stringify(payload),
    })
    const respond = rows => async (_url, init) => {
      const body = JSON.parse(init.body)
      assert.equal(body.generationConfig.responseJsonSchema.minItems, questions.length)
      assert.equal(body.generationConfig.responseJsonSchema.maxItems, questions.length)
      assert.match(body.systemInstruction.parts[0].text, /Do not repeat/)
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(rows)}]}}]})
    }
    const response = await generateApprovedViva(approved(), env, respond(questions))
    assert.equal(response.status,200)
    const report = await response.json()
    assert.equal(report.questions.length,3)
    assert.deepEqual(report.questions.slice(-questions.length),questions)
    assert.deepEqual(report.questions[0].evidence_lines,[{from_line:line,to_line:line}])
    assert.match(report.questions[0].expected_answer,answer)
    if (payload.language === 'python') {
      assert.match(report.questions[1].expected_answer,/\[-5\].*trả âm vô cùng thay vì -5/)
      assert.match(report.questions[1].expected_answer,/phép cập nhật best xét cả phần tử đầu tiên/)
      assert.deepEqual(report.questions[1].evidence_lines,[{from_line:4,to_line:5},{from_line:7,to_line:8}])
    }
    const overlapping = [{...questions[0],evidence_lines:[{from_line:line,to_line:line}]},...questions.slice(1)]
    const invalid = await generateApprovedViva(approved(), env, respond(overlapping))
    assert.equal(invalid.status,502)
    assert.deepEqual(await invalid.json(),{code:'INVALID_EVIDENCE'})
  }
})

test('Kadane Viva fails closed on an unexpected source, billing or a mismatched key', async () => {
  const shouldNotGenerate = () => assert.fail('Gemini must not receive any request')
  assert.equal((await generateKadaneViva(request('out of scope'), {}, shouldNotGenerate)).status, 422)
  for (const env of [{}, config({ billingEnabled: true }), config({ billingEnabled: false, billingAccountName: 'linked' }),
    config({ billingEnabled: false }, 'other-key')]) {
    const response = await generateKadaneViva(request(), env, shouldNotGenerate)
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { code: 'FREE_TIER_UNVERIFIED' })
  }
})

test('Kadane Viva sends only verified source lines and rejects invalid output', async () => {
  const env = config({ billingEnabled: false })
  const questions = ['What is current?', 'What changes when current cannot reset?'].map(question => ({
    question, expected_answer: 'Synthetic expected answer', evidence_lines: [{ from_line: 4, to_line: 7 }],
  }))
  function respond(rows) {
    return async (url, init) => {
      assert.equal(init.headers['x-goog-api-key'], key)
      assert.match(url, /gemini-3\.1-flash-lite:generateContent$/)
      assert.equal(JSON.parse(init.body).contents[0].parts[0].text,
        excerpt.split('\n').map((line, i) => (i + 2) + ': ' + line).join('\n'))
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(rows) }] } }] })
    }
  }
  const ok = await generateKadaneViva(request(), env, respond(questions))
  assert.equal(ok.status, 200)
  assert.deepEqual((await ok.json()).questions, questions)
  for (const bad of [[questions[0], questions[0]], [questions[0], {
    ...questions[1], evidence_lines: [{ from_line: 7, to_line: 9 }],
  }]]) {
    const response = await generateKadaneViva(request(), env, respond(bad))
    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { code: 'INVALID_EVIDENCE' })
  }
})
