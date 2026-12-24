import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'
import worker from './worker.mjs'
import { samples, statement } from '../../../contracts/staging-samples.mjs'

function fixture(t) {
  const s = setup()
  t.after(s.close)
  async function call(actor, path, value) {
    const origin = 'https://local.example'
    const headers = { Origin: origin }
    if (actor) headers.Authorization = 'Bearer ' + s.people[actor].token
    if (value) Object.assign(headers, { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() })
    if (value instanceof FormData) delete headers['Content-Type']
    const response = await worker.fetch(new Request(origin + '/api/v2' + path, {
      method: value ? 'POST' : 'GET', headers, body: value instanceof FormData ? value : value && JSON.stringify(value),
    }), { DB: s.DB })
    return { status: response.status, body: await response.json() }
  }
  return { ...s, request: call }
}

test('Lecturer reads the saved revision with both templates, line ranges and ordered rubric', async t => {
  const s = fixture(t)
  const body = {
    title: 'Synthetic sum', statement, format: 'TEXT',
    languages: [
      { language: 'cpp', template: '// header\n// edit', editable_lines: [{ from_line: 2, to_line: 2 }] },
      { language: 'python', template: '', editable_lines: [] },
    ],
    rubric: [
      { key: 'logic', description: 'Correct result', max_score: 7.25 },
      { key: 'clarity', description: 'Readable solution', max_score: 2.75 },
    ],
  }
  const saved = await s.request('teacher', '/revisions', body)
  assert.equal(saved.status, 201)
  const path = '/revisions/' + saved.body.revision_id
  assert.deepEqual(await s.request('teacher', path), { status: 200, body: { ...saved.body, ...body, approved: false, version: 1 } })
  assert.equal((await s.request('otherTeacher', path)).status, 404)
  assert.equal((await s.request('teacher', '/revisions/' + crypto.randomUUID())).status, 404)
  assert.equal((await s.request('alice', path)).status, 403)
  assert.equal((await s.request(null, path)).status, 401)
})

test('Student retrieves only their own Submit receipt before and after the deadline', async t => {
  const s = fixture(t)
  const rev = revisionFixture(s, { approved: false })
  s.db.prepare('UPDATE revisions SET statement=? WHERE id=?').run(statement, rev)
  s.db.prepare("UPDATE languages SET template='' WHERE revision_id=?").run(rev)
  s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(rev)
  const c = await s.call('teacher', '/classes', { method: 'POST', body: { name: 'Synthetic' } })
  const d = await s.call('teacher', '/deliveries', { method: 'POST', body: {
    ...schedule(s, rev, c.body.id), student_codes: ['0001', '0002'],
  } })
  assert.equal(d.status, 201)
  const path = '/deliveries/' + d.body.id + '/submissions'
  const upload = new FormData()
  upload.set('language', 'cpp')
  upload.set('file', new File([samples.cpp[0]], 'sum.cpp'))
  s.advance(3) // D1 can cross a second boundary while the Worker hashes the source.
  const submit = await s.request('alice', path, upload)
  assert.equal(submit.status, 201)
  assert.deepEqual(Object.keys(submit.body).sort(), ['accepted_at','language','submission_id'])
  const read = () => s.request('alice', path + '/me')
  assert.deepEqual(await read(), { status: 200, body: submit.body })
  const missing = await s.request('bob', path + '/me')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'NO_SUBMISSION')
  assert.equal((await s.request('outsider', path + '/me')).status, 404)
  assert.equal((await s.request('teacher', path + '/me')).status, 403)
  assert.equal((await s.request(null, path + '/me')).status, 401)
  const afterDeadline = Date.parse(d.body.deadline_at) + 1000
  t.mock.method(Date, 'now', () => afterDeadline)
  assert.deepEqual(await read(), { status: 200, body: submit.body })
})
