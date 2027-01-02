import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './worker.mjs'
import { setup } from './v14-test-support.mjs'
import { reports, importQaReport } from './group11-qa-reports.mjs'
import { kadaneVivaJobKey, runKadaneVivaQa } from './kadane-viva-job.mjs'

test('Kadane QA runs once and only the owning lecturer can reopen the report', async t => {
  const fixture = setup({ entrypoint: worker })
  t.after(fixture.close)
  for (const [from, to] of Object.entries({
    teacher: 'demo_lecturer', alice: 'qa_csd_stage_a', bob: 'qa_csd_stage_b',
  })) {
    fixture.db.prepare('INSERT INTO demo_slots SELECT ?,role,lower(hex(randomblob(32))) FROM demo_slots WHERE username=?').run(to, from)
    fixture.db.prepare('UPDATE demo_users SET username=? WHERE username=?').run(to, from)
  }
  fixture.db.prepare('INSERT INTO classes(id,lecturer_id,name) VALUES(?,?,?)')
    .run('5a8c2ef2-44d3-4191-a645-4c32a25e51b1', fixture.people.teacher.id, 'QA')
  const report = reports[0]
  const results = ['a', 'b'].map((label, i) => ({
    submission_id: label + '-' + report.suffix,
    student_id: 'qa-' + label,
    matched_with_submission_id: (i === 0 ? 'b' : 'a') + '-' + report.suffix,
    max_similarity: 100, matched_lines: [{ from_line: 1, to_line: 12 }],
  }))
  await importQaReport(fixture.DB, 'qa', report, async () =>
    Response.json({ scan_id: report.scan, status: 'done', results }))
  const submission = fixture.db.prepare('SELECT id,delivery_id FROM submissions WHERE student_id=?')
    .get(fixture.people.alice.id)
  const questions = [5, 6, 7].map(line => ({
    question: 'QA ' + line, expected_answer: 'ANSWER ' + line,
    evidence_lines: [{ from_line: line, to_line: line }],
  }))
  let calls = 0
  const service = { fetch: async () => {
    calls += 1
    return Response.json({ provider: 'GEMINI', model: 'gemini-3.1-flash-lite', questions })
  } }
  await Promise.all([runKadaneVivaQa(fixture.DB, service), runKadaneVivaQa(fixture.DB, service)])
  assert.equal(calls, 1)
  const job = fixture.db.prepare('SELECT state,attempts FROM jobs WHERE job_key=?').get(kadaneVivaJobKey)
  assert.equal(job.state, 'SUCCEEDED')
  assert.equal(job.attempts, 1)

  const prefix = '/deliveries/' + submission.delivery_id
  const viva = prefix + '/submissions/' + submission.id + '/viva'
  const gradebook = await fixture.call('teacher', prefix + '/gradebook')
  assert.equal(gradebook.status, 200)
  assert.equal(gradebook.body.find(row => row.submission_id === submission.id).gemini_qa_viva, true)
  assert.equal(gradebook.body.find(row => row.student_id === fixture.people.bob.id).gemini_qa_viva, undefined)
  for (let i = 0; i < 2; i += 1) {
    const read = await fixture.call('teacher', viva)
    assert.equal(read.status, 200)
    assert.deepEqual(read.body, questions)
  }
  assert.equal((await fixture.call('alice', viva)).status, 403)
  assert.equal((await fixture.call('alice', prefix + '/gradebook')).status, 403)
  assert.equal((await fixture.call('otherTeacher', viva)).status, 404)
  const own = await fixture.call('alice', prefix + '/result/me')
  assert.equal(own.status, 200)
  assert.deepEqual(own.body, { status: 'GRADING' })
})
