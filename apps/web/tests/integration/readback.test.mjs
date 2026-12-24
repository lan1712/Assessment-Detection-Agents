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
  await teacher.approveTests(revision, { test_ids: [selected.id] }, crypto.randomUUID())
  assert.equal((await teacher.getRevision(revision)).approved, true)

  const room = await teacher.createClass({ name: 'Local integration' }, crypto.randomUUID())
  const { id } = await teacher.createDelivery(schedule(local, revision, room.id, {
    student_codes: [local.people.alice.code, local.people.bob.code],
  }), crypto.randomUUID())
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
