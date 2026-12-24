import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => vite.close())
const { resultView, readPage } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
const { unpublishedStatuses } = await vite.ssrLoadModule('/src/shared/api/v2/types.ts')
const signal = new AbortController().signal

test('#113: polling follows personal status even when the class batch is complete', async () => {
  const { refreshResults, needsPolling } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
  for (const status of unpublishedStatuses) {
    const client = {
      myDeliveries: async () => [{ id: 'mine', status: 'COMPLETED' }],
      openAssignment: async () => ({ title: 'Sum' }),
      myResult: async () => ({ status }),
    }
    const { rows } = await readPage(client, 'mine', 1, signal)
    assert.equal(needsPolling(rows[0]), status !== 'FAILED', status)
    const calls = []
    const publish = { myResult: async id => {
      calls.push(id)
      return { status: 'PUBLISHED', final_score: 0, ai_feedback: 'Public' }
    } }
    const next = await refreshResults(publish, rows, signal, 'poll')
    const final = await refreshResults(publish, next, signal, 'poll')
    assert.deepEqual(calls, status === 'FAILED' ? [] : ['mine'], status)
    assert.equal(final[0].view.score, status === 'FAILED' ? undefined : 0)
  }
})
const deliveries = Array.from({ length: 8 }, (_, i) => ({ id: String(i), status: 'OPEN' }))
const api = {
  myDeliveries: async () => deliveries,
  openAssignment: async id => ({ title: 'Assignment ' + id, statement: 'not needed' }),
  myResult: async () => ({ status: 'SUBMITTED' }),
}

test('AC12: personal publication is independent of class progress, on the list and detail', async () => {
  for (const status of ['GRADING', 'COMPLETED']) {
    const client = { ...api, myDeliveries: async () => [{ id: 'sum', status }],
      myResult: async () => ({ status: 'PUBLISHED', proposed_score: 10, final_score: 7,
        ai_feedback: 'AI', teacher_feedback: 'Check line 2', private_reason: 'private',
        expected_answer: 'private', peer_code: 'private' }) }
    for (const id of [undefined, 'sum']) {
      const { rows } = await readPage(client, id, 1, signal)
      assert.equal(rows[0].title, 'Assignment sum')
      assert.deepEqual(rows[0].view, { label: 'Published', score: 7, ai: 'AI', teacher: 'Check line 2' })
      assert.doesNotMatch(JSON.stringify(rows), /private|proposed_score|peer_code|expected_answer/)
    }
    const pending = { ...client, myResult: async () => ({ status: 'PENDING_REVIEW' }) }
    assert.deepEqual((await readPage(pending, 'sum', 1, signal)).rows[0].view, { label: 'Pending review' })
  }
})

test('AC12: failed delivery lists are not empty results; failed personal lookups retain the title only', async () => {
  for (const status of [401, 403, 501]) {
    const fail = async () => { throw new ApiError('private trace', status) }
    await assert.rejects(readPage({ ...api, myDeliveries: fail }, undefined, 1, signal), { status })
    const { rows } = await readPage({ ...api, myResult: fail }, '2', 1, signal)
    assert.equal(rows[0].title, 'Assignment 2')
    assert.deepEqual(rows[0].view, { label: 'Result unavailable' })
  }
})

test('every unpublished status drops scores, feedback, Viva and internal reasons', () => {
  for (const status of unpublishedStatuses) {
    const result = resultView({ status, final_score: 9, ai_feedback: 'secret', teacher_feedback: 'secret',
      question: 'secret', private_reason: 'secret' })
    assert.deepEqual(Object.keys(result), ['label'])
    assert.ok(result.label)
    assert.doesNotMatch(result.label, /secret|9/)
  }
  assert.equal(resultView({status:'MEET_LECTURER'}).label, 'Meet your lecturer for an oral review.')
})

test('published zero is visible; teacher feedback never falls back to private or AI text', () => {
  const data = {status:'PUBLISHED', final_score:0, ai_feedback:'AI', private_reason:'hidden'}
  assert.deepEqual(resultView(data), {label:'Published', score:0, ai:'AI', teacher:undefined})
  assert.equal(resultView({...data,teacher_feedback:'Public'}).teacher,'Public')
})

test('deep links require membership and a refresh replaces a revoked grade', async () => {
  let calls = 0
  const client = {...api, myResult: async () => ++calls === 1
    ? {status:'PUBLISHED',final_score:7.25,ai_feedback:'AI',teacher_feedback:'Public'}
    : {status:'PENDING_REVIEW'}}
  await assert.rejects(readPage(client, 'outside', 1, signal))
  assert.equal(calls,0)
  assert.equal((await readPage(client,'2',1,signal)).rows[0].view.score,7.25)
  assert.deepEqual((await readPage(client,'2',1,signal)).rows[0].view,{label:'Pending review'})
})

test('scheduled work is not opened; only explicit NOT_FOUND means no submission; failures are isolated', async () => {
  const seen = []
  const client = {...api, myDeliveries:async()=>[{id:'future', status:'SCHEDULED'}, ...deliveries],
    openAssignment:async id=>{seen.push(id); return api.openAssignment(id)},
    myResult: async id=>{
      if (id==='0') throw new ApiError('hidden',404,'NOT_FOUND')
      if (id==='1') throw new ApiError('hidden',403,'FORBIDDEN')
      return api.myResult()
    }}
  const page = await readPage(client,undefined,1,signal)
  assert.equal(page.rows.length,5)
  assert.equal(page.pages,2)
  assert.equal(seen.includes('future'),false)
  assert.deepEqual(page.rows.map(r=>r.view.label),['Not open yet','Not submitted','Result unavailable','Submitted','Submitted'])
  assert.doesNotMatch(JSON.stringify(page),/hidden|not needed/)
  assert.equal((await readPage(client,undefined,2,signal)).rows.length,4)
})

test('explicit result checks update corrections, drop revoked feedback and isolate errors',async()=>{
  const { refreshResults } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
  const rows=['a','b','c'].map(id=>({id,title:id,view:{label:'Published',score:9,ai:'old',teacher:'old'}}))
  const updated=await refreshResults({myResult:async id=>{
    if(id==='a')return {status:'PUBLISHED',final_score:0,ai_feedback:'new'}
    if(id==='b')return {status:'PENDING_REVIEW',final_score:9,teacher_feedback:'old'}
    throw new ApiError('internal',403)
  }},rows,signal)
  assert.equal(updated[0].view.score,0)
  assert.deepEqual(updated[1].view,{label:'Pending review'})
  assert.deepEqual(updated[2].view,{label:'Result unavailable'})
  assert.doesNotMatch(JSON.stringify(updated),/old|internal/)
  await assert.rejects(refreshResults(api,rows,AbortSignal.abort()))
})

test('poll only unfinished rows and stop after publication, including zero scores', async () => {
  const { refreshResults, needsPolling } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
  const statuses = ['PUBLISHED', 'FAILED', 'GRADING', 'WAITING_DEADLINE']
  const client = { ...api, myDeliveries: async () => [...deliveries.slice(0, 4), {id:'4',status:'SCHEDULED'}],
    myResult: async id => ({status: statuses[id], final_score: 0, ai_feedback: 'Public'}) }
  const { rows } = await readPage(client, undefined, 1, signal)
  const seen = []
  const updated = await refreshResults({myResult: async id => {
    seen.push(id)
    return {status:'PUBLISHED', final_score:7, ai_feedback:'AI'}
  }}, rows, signal, 'poll')
  assert.deepEqual(seen, ['2', '3'])
  assert.equal(updated.some(needsPolling), false)
  assert.equal(updated[0].view.score, 0)
})

test('AC12: only pending submissions are polled after a mixed result lookup', async () => {
  const { refreshResults, needsPolling } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
  const errors = [new ApiError('', 404, 'NOT_FOUND'), new ApiError('', 403), new ApiError('', 401), new ApiError('', 501)]
  const client = { ...api, myResult: async id => {
    if (errors[id]) throw errors[id]
    return { status: 'GRADING' }
  } }
  const { rows } = await readPage(client, undefined, 1, signal)
  assert.deepEqual(rows.map(needsPolling), [false, false, false, false, true])
  const calls = []
  const retry = { myResult: async id => {
    calls.push(id)
    return { status: 'PUBLISHED', final_score: 8, ai_feedback: 'Public' }
  } }
  const updated = await refreshResults(retry, rows, signal, 'poll')
  assert.deepEqual(calls, ['4'])
  assert.equal(updated.some(needsPolling), false)
  calls.length = 0
  assert.equal(updated[0].error, undefined)
  assert.match(updated[1].error, /permission/)
  const recovered = await refreshResults(retry, updated, signal)
  assert.equal(recovered.some(row => row.error), false)
  assert.deepEqual(calls, ['0', '1', '2', '3', '4'])
})

test('AC12: a late result is discarded after the page or account changes', async () => {
  const { refreshResults } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
  const controller = new AbortController()
  const pending = Promise.withResolvers()
  const read = refreshResults({ myResult: () => pending.promise },
    [{ id: 'a', view: { label: 'Submitted' } }], controller.signal, 'poll')
  controller.abort()
  pending.resolve({ status: 'PUBLISHED', final_score: 7, ai_feedback: 'Old user' })
  await assert.rejects(read, { name: 'AbortError' })
})
