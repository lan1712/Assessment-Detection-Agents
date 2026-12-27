import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './worker.mjs'
import { setup, revisionFixture, schedule } from './v14-test-support.mjs'
import { samples } from '../../../contracts/staging-samples.mjs'

test('Student submits once and reads the receipt on staging with upload metadata columns', async t => {
  const s = setup({ entrypoint: worker })
  t.after(s.close)
  for (const column of ['uploaded_by TEXT', 'upload_mode TEXT', 'original_filename TEXT', 'byte_size INTEGER'])
    s.db.exec('ALTER TABLE submissions ADD COLUMN ' + column)
  const revision = revisionFixture(s, { approved: false, statement: 'Add two numbers.' })
  s.db.prepare("UPDATE languages SET template='', editable_lines='[]' WHERE revision_id=?").run(revision)
  s.db.prepare('UPDATE revisions SET approved_at=unixepoch() WHERE id=?').run(revision)
  const room = await s.call('teacher', '/classes', { method: 'POST', body: { name: 'QA sum' } })
  const delivery = await s.call('teacher', '/deliveries', { method: 'POST',
    body: { ...schedule(s, revision, room.body.id), student_codes: ['0001'] } })
  assert.equal(delivery.status, 201)
  const path = '/deliveries/' + delivery.body.id + '/submissions'
  const key = crypto.randomUUID()
  async function submit() {
    const body = new FormData()
    body.set('language', 'cpp')
    body.set('file', new File([samples.cpp[0]], 'solution.cpp'))
    const req = new Request('https://local.example/api/v2' + path, { method: 'POST',
      headers: { Origin: 'https://local.example', Authorization: 'Bearer ' + s.people.alice.token, 'Idempotency-Key': key }, body })
    const response = await worker.fetch(req, { DB: s.DB })
    assert.equal(response.status, 201)
    return response.json()
  }
  const receipt = await submit()
  assert.deepEqual(await submit(), receipt)
  const read = await s.call('alice', path + '/me')
  assert.equal(read.status, 200)
  assert.equal(read.body.submission_id, receipt.submission_id)
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM submissions').get().n, 1)
})
