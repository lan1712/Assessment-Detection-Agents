import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import worker from '../../../backend/staging/worker.mjs'
import { setup, schedule } from '../../../backend/staging/v14-test-support.mjs'
import { samples, statement } from '../../../../contracts/staging-samples.mjs'

test('API v2 client and local Worker preserve saved revisions and individual receipts', async t => {
  const local = setup()
  t.after(local.close)
  const vite = await createServer({
    root: fileURLToPath(new URL('../../', import.meta.url)),
    configFile: false, envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
  const { loadSubmission } = await vite.ssrLoadModule('/src/features/student/submissions/loadSubmission.ts')

  // Route the browser transport directly to the staging entrypoint. No external requests.
  const origin = 'https://local.example'
  let submits = 0
  t.mock.method(globalThis, 'fetch', (path, init) => {
    assert.ok(path.startsWith('/api/v2/'))
    const request = new Request(origin + path, init)
    request.headers.set('Origin', origin)
    if (request.method === 'POST' && path.endsWith('/submissions')) submits++
    return worker.fetch(request, { DB: local.DB })
  })
  const client = actor => createV2Client(local.people[actor].token)
  const teacher = client('teacher')
  const alice = client('alice')
  const bob = client('bob')
  const draft = {
    title: 'Sum', format: 'TEXT', statement,
    languages: [
      { language: 'cpp', template: '', editable_lines: [] },
      { language: 'python', template: '# input\n# edit', editable_lines: [{ from_line: 2, to_line: 2 }] },
    ],
    rubric: [
      { key: 'logic', description: 'Correctness', max_score: 7.25 },
      { key: 'clarity', description: 'Readability', max_score: 2.75 },
    ],
  }
  const saved = await teacher.createRevision(draft, crypto.randomUUID())
  const revision = saved.revision_id
  assert.deepEqual(await client('teacher').getRevision(revision), { ...saved, ...draft, version: 1, approved: false })
  await assert.rejects(alice.getRevision(revision), { status: 403 })
  await assert.rejects(client('otherTeacher').getRevision(revision), { status: 404 })

  await teacher.generateTests(revision, { count: 4 }, crypto.randomUUID())
  const { tests } = await teacher.listTests(revision)
  const selected = tests.find(row => row.verified && row.visibility === 'PUBLIC')
  assert.ok(selected)
  const manual = { input: '19 23', expected_output: '42', visibility: 'PUBLIC' }
  const add = (data, key = crypto.randomUUID()) => teacher.createManualTest(revision, data, key)
  await assert.rejects(alice.createManualTest(revision, manual, crypto.randomUUID()), { status: 403 })
  await assert.rejects(client('otherTeacher').createManualTest(revision, manual, crypto.randomUUID()), { status: 404 })
  await assert.rejects(add({ ...manual, expected_output: '41' }), { code: 'INCORRECT_OUTPUT' })
  await assert.rejects(add({ ...manual, verified: true }))
  await assert.rejects(add({ ...manual, input: '1 2 3' }), { code: 'INVALID_SAMPLE_INPUT' })
  const key = crypto.randomUUID()
  const pub = await add(manual, key)
  assert.equal(pub.verified, true)
  assert.deepEqual(await add(manual, key), pub)
  await assert.rejects(add({ ...manual, input: '19\n23' }), { code: 'DUPLICATE_TEST' })
  const hidden = await add({ input: '17 24', expected_output: '41', visibility: 'HIDDEN' })
  await teacher.generateTests(revision, { count: 4 }, crypto.randomUUID())
  await assert.rejects(add({ ...manual, input: '20 22' }), { code: 'LIMIT_REACHED' })
  const reread = await client('teacher').listTests(revision)
  assert.equal(reread.tests.length, 10)
  // Sample checks can set verified without recording a lecturer verification.
  const initialManualMetadata = {
    origin: 'MANUAL', version: 1, verified_by: null, verified_at: null, verification_method: null,
  }
  assert.deepEqual(reread.tests.find(row => row.id === pub.id), { ...manual, ...pub, ...initialManualMetadata })
  await teacher.approveTests(revision, { test_ids: [pub.id, hidden.id] }, crypto.randomUUID())
  await assert.rejects(add(manual), { code: 'IMMUTABLE' })
  assert.equal((await teacher.getRevision(revision)).approved, true)

  const custom = await teacher.createRevision({ ...draft, statement: 'Multiply two numbers.' }, crypto.randomUUID())
  const multi = { input: '2\n 3\n', expected_output: '6\n', visibility: 'PUBLIC' }
  const proposal = await teacher.createManualTest(custom.revision_id, multi, crypto.randomUUID())
  assert.equal(proposal.verified, false)
  assert.deepEqual((await teacher.listTests(custom.revision_id)).tests, [
    { ...multi, ...proposal, ...initialManualMetadata },
  ])
  await assert.rejects(teacher.approveTests(custom.revision_id, { test_ids: [proposal.id] }, crypto.randomUUID()),
    { code: 'INVALID_TEST_SET' })
  await teacher.dropTest(custom.revision_id, proposal.id)
  assert.deepEqual((await teacher.listTests(custom.revision_id)).tests, [])

  const room = await teacher.createClass({ name: 'Local integration' }, crypto.randomUUID())
  const { id } = await teacher.createDelivery(schedule(local, revision, room.id, {
    student_codes: [local.people.alice.code, local.people.bob.code],
  }), crypto.randomUUID())
  const raw = await worker.fetch(new Request(origin + '/api/v2/deliveries/' + id, {
    headers: { Authorization: 'Bearer ' + local.people.alice.token, Origin: origin },
  }), { DB: local.DB })
  assert.equal(raw.status, 200)
  assert.doesNotMatch(await raw.text(), /17 24|HIDDEN|MANUAL/)
  const assignment = await alice.openAssignment(id)
  assert.deepEqual(assignment.public_tests, [{ input: '19 23', expected_output: '42' }])
  const open = actor => loadSubmission(client(actor), id, new AbortController().signal)
  assert.equal((await open('alice')).submitted, false)
  const file = new File([samples.cpp[0]], 'sum.cpp')
  const receipt = await alice.submit(id, { language: 'cpp', file }, crypto.randomUUID())
  const restored = await open('alice')
  assert.equal(restored.submitted, true)
  assert.deepEqual(restored.receipt, receipt)
  assert.equal(submits, 1)
  await assert.rejects(bob.mySubmission(id), { status: 404, code: 'NO_SUBMISSION' })
  assert.equal((await open('bob')).submitted, false)
  await assert.rejects(client('outsider').mySubmission(id), { status: 404, code: 'NOT_FOUND' })
  await assert.rejects(teacher.mySubmission(id), { status: 403 })
})
