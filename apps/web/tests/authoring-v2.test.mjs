import test from 'node:test'
import assert from 'node:assert/strict'
import { draftBody, approvalIds, schedule } from '../src/features/lecturer/assignments/v2/model.ts'
import { matchingRubricTemplate, rubricTemplates } from '../src/features/lecturer/assignments/v2/rubricTemplates.ts'

const rubric = [{ key: ' correctness ', description: ' Sum ', points: '10.00' }]
test('staging separates mock generation from delivery and never substitutes a custom problem', async () => {
  const { statement, maximumStatement } = await import('../../../contracts/staging-samples.mjs')
  const { problemSupport } = await import('../src/features/lecturer/assignments/v2/model.ts')
  for (const text of [statement, 'Add two numbers.', ' ' + statement + '\n'])
    assert.equal(problemSupport(text), 'delivery')
  assert.equal(problemSupport(maximumStatement), 'tests')
  for (const text of ['', 'Multiply two numbers.', statement + ' Extra'])
    assert.equal(problemSupport(text), 'draft')
})

test('review guidance distinguishes missing, unverified and hidden tests', async () => {
  const { reviewHint } = await import('../src/features/lecturer/assignments/v2/model.ts')
  const pub = { id: 'a', input: '2 3', expected_output: '5', visibility: 'PUBLIC', verified: true }
  const hidden = { ...pub, id: 'b', visibility: 'HIDDEN' }
  assert.match(reviewHint([], []), /Generate Mock tests/)
  assert.match(reviewHint([{ ...pub, verified: false }], []), /verified public/i)
  assert.match(reviewHint(Array.from({ length: 10 }, (_, i) => ({ ...hidden, id: String(i) })), []), /delete/i)
  assert.match(reviewHint([pub, hidden], ['b']), /Select.*public/i)
  assert.match(reviewHint([pub, hidden], ['a']), /ready/i)
  assert.match(reviewHint([pub], ['missing']), /refresh/i)
})

test('wizard validates details independently, without requiring a finished rubric', async () => {
  const { draftDetails } = await import('../src/features/lecturer/assignments/v2/model.ts')
  assert.equal(draftDetails(' Sum ', ' Add ', configs).statement, 'Add')
  assert.throws(() => draftDetails(' ', 'Add', configs))
  assert.throws(() => draftDetails('Sum', 'Add', []))
  assert.throws(() => draftDetails('Sum', 'Add', [{ ...configs[1], ranges: '3' }]))
})

test('Review requires a current verified selection, including a public case, after reload', async () => {
  const { canReview } = await import('../src/features/lecturer/assignments/v2/model.ts')
  const rows = [{ id: 'a', input: '1 2', expected_output: '3', visibility: 'PUBLIC', verified: true },
    { id: 'b', input: '1 3', expected_output: '4', visibility: 'HIDDEN', verified: true }]
  assert.ok(canReview('DONE', rows, ['a','b']))
  for (const ids of [[], ['b'], ['a','missing'], ['a','a']]) assert.equal(canReview('DONE', rows, ids), false)
  for (const state of ['PROCESSING','FAILED',undefined]) assert.equal(canReview(state, rows, ['a']), false)
  assert.equal(canReview('DONE', [{...rows[0],verified:false}], ['a']), false)
})
const configs = [{ language: 'cpp', template: '', ranges: '' }, { language: 'python', template: '# sum\npass', ranges: '2' }]
test('rubric templates produce valid drafts and edited criteria are saved as custom values', () => {
  const expected = {
    'test-only': { correctness: 10 },
    'correctness-and-quality': { correctness: 5, style: 5 },
    'algorithm-and-efficiency': { correctness: 5, time_complexity: 2, space_complexity: 1, style: 2 },
  }
  assert.equal(rubricTemplates.length, Object.keys(expected).length)
  for (const template of rubricTemplates) {
    const rows = template.rows.map(row => ({ ...row }))
    const draft = draftBody('Sum', 'Add', configs, rows)
    assert.deepEqual(Object.fromEntries(draft.rubric.map(row => [row.key, row.max_score])), expected[template.id])
    assert.equal(matchingRubricTemplate(rows)?.id, template.id)
  }
  const template = rubricTemplates.find(item => item.id === 'correctness-and-quality')
  const edited = template.rows.map(row => ({
    ...row, points: row.key === 'correctness' ? '6' : '4',
    description: row.key === 'style' ? 'Name loop indices clearly.' : row.description,
  }))
  assert.equal(matchingRubricTemplate(edited), undefined)
  const result = draftBody('Sum', 'Add', configs, edited).rubric
  assert.deepEqual(result.map(row => row.max_score), [6, 4])
  assert.equal(result[1].description, 'Name loop indices clearly.')
  assert.deepEqual(template.rows.map(row => row.points), ['5', '5'])
})

test('TV5 draft uses plain text and maps rubric and independent editable lines', () => {
  const draft = draftBody(' Sum ', ' Add ', configs, rubric)
  assert.equal(draft.format, 'TEXT')
  assert.equal(draft.title, 'Sum')
  assert.deepEqual(draft.rubric, [{ key: 'correctness', description: 'Sum', max_score: 10 }])
  assert.deepEqual(draft.languages.map(c => c.editable_lines), [[], [{ from_line: 2, to_line: 2 }]])
  assert.throws(() => draftBody('Sum', 'Add', [], rubric))
  assert.throws(() => draftBody('Sum', 'Add', [{ ...configs[1], ranges: '3' }], rubric))
  assert.throws(() => draftBody('Sum', 'Add', configs, [{ ...rubric[0], points: '9' }]))
})

test('approval requires current verified tests including a public case, never stale IDs', () => {
  const tests = [{ id: 'a', verified: true, visibility: 'PUBLIC' }, { id: 'b', verified: true, visibility: 'HIDDEN' },
    { id: 'c', verified: false, visibility: 'PUBLIC' }].map(row => ({ ...row, input: row.id, expected_output: '1' }))
  assert.throws(() => approvalIds([{ ...tests[0], expected_output: ' ' }], ['a']))
  assert.deepEqual(approvalIds(tests, ['a','b']), ['a','b'])
  for (const ids of [[], ['b'], ['a','c'], ['a','unknown'], ['a','a']]) assert.throws(() => approvalIds(tests, ids))
})

test('explicit display zone maps wall time to one UTC instant, including fractional offsets', () => {
  const start = '2032-01-01T07:00', end = '2032-01-01T08:30'
  assert.deepEqual(schedule(start, end, 0, 'Asia/Kathmandu'), {
    opens_at: '2032-01-01T01:15:00.000Z', deadline_at: '2032-01-01T02:45:00.000Z',
  })
  assert.equal(schedule('2032-01-01T01:00:00Z', end, 0, 'Asia/Kathmandu').opens_at, '2032-01-01T01:00:00.000Z')
})

test('scheduled wall time rejects DST gaps and overlaps instead of silently moving a deadline', () => {
  for (const end of ['2027-03-14T02:30', '2027-11-07T01:30']) {
    assert.throws(() => schedule('2027-01-01T00:00Z', end, 0, 'America/New_York'))
  }
})

test('delivery uses UTC seconds and requires a future deadline after opening', () => {
  const start = '2032-01-01T07:00', end = '2032-01-01T08:30'
  assert.deepEqual(schedule(start, end, 0), { opens_at: new Date(start).toISOString(), deadline_at: new Date(end).toISOString() })
  assert.throws(() => schedule(end, start, 0))
  assert.throws(() => schedule(start, end, Date.parse(end)))
  assert.throws(() => schedule('', end, 0))
})

test('lecturer selection adds, merges and removes editable lines without changing other ranges', async () => {
  const { markLines, selectedLines } = await import('../src/features/lecturer/assignments/v2/model.ts')
  assert.equal(typeof markLines, 'function')
  const template = 'a\nb\nc\nd\ne'
  assert.deepEqual(selectedLines(2, 4, 1), [2, 3])
  assert.deepEqual(selectedLines(2, 2, 1), [2, 2])
  assert.equal(markLines(template, '1, 4-5', [2, 4], true), '1-5')
  assert.equal(markLines(template, '1-5', [2, 4], false), '1, 5')
  assert.equal(markLines(template, '1-5', [1, 5], false), '')
  assert.equal(markLines(template, '', [3, 3], true), '3')
  assert.throws(() => markLines(template, 'bad', [1, 2], true))
  assert.throws(() => markLines(template, '', [1, 6], true))
})

test('oversized Monaco templates cannot be saved', () => {
  assert.throws(() => draftBody('Sum', 'Add', [{ ...configs[1], template: 'x'.repeat(20001), ranges: '1' }], rubric), /20,000/)
})

test('lecturer verification uses the server flag independently of the source', async () => {
  const { sourceLabel, canEditTest, reviewHint } = await import('../src/features/lecturer/assignments/v2/model.ts')
  const pub = { id: '1', version: 1, origin: 'GEMINI', input: '1', expected_output: '2', visibility: 'PUBLIC', verified: false }
  const verified = { ...pub, verified: true }
  assert.equal(sourceLabel(pub), 'Gemini \u00b7 Unverified')
  assert.equal(sourceLabel(verified), 'Gemini \u00b7 Verified')
  assert.equal(sourceLabel({ ...verified, origin: 'MOCK' }), 'Mock \u00b7 Verified')
  assert.equal(canEditTest(pub, false), true)
  assert.equal(canEditTest(verified, true), false)
  assert.equal(canEditTest({ ...pub, origin: 'MOCK' }, false), false)
  assert.equal(canEditTest({ ...pub, origin: 'MANUAL' }, false), false)
  assert.equal(canEditTest({ ...pub, version: undefined }, false), false)
  assert.equal(canEditTest({ ...pub, origin: undefined }, false), false)
  assert.match(reviewHint([pub], [], true), /verify/i)
  assert.throws(() => approvalIds([pub], ['1']))
  assert.deepEqual(approvalIds([verified], ['1']), ['1'])
  assert.throws(() => approvalIds([{ ...verified, visibility: 'HIDDEN' }], ['1']))
})

test('editing any test field blocks Verify until the exact saved test is reloaded', async () => {
  const { testActions } = await import('../src/features/lecturer/assignments/v2/model.ts')
  const row = { origin: 'GEMINI', input: '1', expected_output: '2', visibility: 'HIDDEN', verified: false }
  assert.deepEqual(testActions(row, row), { save: false, verify: true })
  for (const change of [{ input: '1 ' }, { expected_output: '3' }, { visibility: 'PUBLIC' }])
    assert.deepEqual(testActions(row, { ...row, ...change }), { save: true, verify: false })
  assert.equal(testActions(row, { ...row, input: ' ' }).save, false)
  assert.equal(testActions(row, { ...row, expected_output: ' ' }).save, false)
  assert.equal(testActions({ ...row, verified: true }, row).verify, false)
})

test('sum delivery requires a sample that fits each enabled starter', async () => {
  const { draftDetails } = await import('../src/features/lecturer/assignments/v2/model.ts')
  const python = { language: 'python', template: 'a, b = map(int, input().split())\n\n# Write your code here', ranges: '3' }
  assert.throws(() => draftDetails('Sum', 'Add two numbers.', [configs[0], python]), /python: no supported sum sample/)
  const compatible = { ...python, template: 'a, b = map(int, input().split())\npass', ranges: '2' }
  assert.equal(draftDetails('Sum', 'Add two numbers.', [compatible]).languages.length, 1)
  assert.equal(draftDetails('Custom', 'Another problem', [python]).languages.length, 1)
})
