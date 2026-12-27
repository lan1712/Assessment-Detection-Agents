import { judgeFixture } from './judge-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomBytes, createHash } from 'node:crypto'
import { stagingWorkerModule } from './staging-worker-module.mjs'
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('miniflare')
const origin = 'https://example.invalid'
const base = 'apps/backend/staging/'
const sql = (f) =>
  readFileSync(f, 'utf8')
    .replace(/^--.*$/gm, '')
    .trim()
    .split(/\n(?=(?:CREATE|DROP) )/)
const id = () => crypto.randomUUID()
test('Mock verification rejects wrong answers, changed visibility and duplicates', async () => {
  const { validatedDrafts } = await import('../../apps/backend/staging/teaching.mjs')
  const ok = { input: '1 2', expected_output: '3', visibility: 'PUBLIC' }
  assert.deepEqual(
    validatedDrafts(
      'Add two numbers.',
      [{ ...ok, expected_output: '1' }, { ...ok, visibility: 'HIDDEN' }, ok, ok],
      new Set(),
      4,
    ),
    [ok],
  )
  assert.deepEqual(validatedDrafts('Add two numbers.', [ok], new Set(['1 2']), 4), [])
})
const time = (n) => new Date(Date.now() + n * 1000).toISOString()

test('Worker, D1 migration, delivery isolation and grading', async (t) => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: 'stage',
          modules: [await stagingWorkerModule()],
          compatibilityDate: '2026-01-01',
          modulesRoot: process.cwd(),
          d1Databases: ['DB'],
          ...judgeFixture,
        },
      ],
      d1Persist: false,
      host: '127.0.0.1',
    }),
  )
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  const stmt = (q, ...args) => (args.length ? db.prepare(q).bind(...args) : db.prepare(q))
  const batch = (qs) => db.batch(qs.map((q) => stmt(q)))
  await batch(sql(base + 'schema.sql'))
  async function account(username, student = false) {
    const password = randomBytes(32).toString('hex')
    await stmt(
      'INSERT INTO demo_slots VALUES (?,?,?)',
      username,
      student ? 'STUDENT' : 'LECTURER',
      createHash('sha256').update(password).digest('hex'),
    ).run()
    const uid = id()
    await stmt(
      'INSERT INTO demo_users VALUES (?,?,?,?)',
      uid,
      username,
      'Demo',
      student ? 'DEMO0' + username.at(-1) : null,
    ).run()
    async function signIn() {
      const login = await mf.dispatchFetch(origin + '/api/v1/auth/login', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      assert.equal(login.status, 200)
      return (await login.json()).data.access_token
    }
    let token = await signIn()
    const request = async (route, value, status = 200, key = id(), method = value ? 'POST' : 'GET') => {
      const form = value instanceof FormData ? new Response(value) : null
      const r = await mf.dispatchFetch(origin + '/api/v2' + route, {
        method,
        headers: {
          Origin: origin,
          Authorization: 'Bearer ' + token,
          'Idempotency-Key': key,
          ...(form
            ? { 'Content-Type': form.headers.get('content-type') }
            : { 'Content-Type': 'application/json' }),
        },
        body: form ? new Uint8Array(await form.arrayBuffer()) : JSON.stringify(value),
      })
      const data = await r.json()
      if (Array.isArray(status)) {
        assert.ok(status.includes(r.status), JSON.stringify(data))
        return { status: r.status, data }
      }
      assert.equal(
        r.status,
        status,
        method + ' ' + route + ' ' + (data.code ?? data.error?.code ?? r.status),
      )
      return data
    }
    request.signIn = async () => { token = await signIn() }
    return request
  }
  const teacher = await account('demo_lecturer'),
    other = await account('demo_other')
  const student = await account('demo_s1', true),
    stranger = await account('demo_s2', true)
  const ddl = ['01-domain.review.sql', '02-guards.review.sql'].flatMap((f) =>
    sql('docs/v1.4/review05/' + f),
  )
  assert.deepEqual(
    sql(base + 'migrations/0001-v14.sql').map((s) => s.trim().replaceAll('\r', '')),
    ddl.map((s) => s.trim().replaceAll('\r', '')),
  )
  await assert.rejects(batch([...ddl, 'CREATE TABLE classes(id TEXT)']), /already exists/i)
  assert.equal(await stmt('SELECT count(*) n FROM demo_sessions').first('n'), 4)
  await batch(ddl)
  await batch(sql(base + 'migrations/0002-test-verifications.sql'))
  await batch(sql(base + 'migrations/0003-regrade-revoked.sql'))
  assert.deepEqual(await teacher('/classes'), [])
  await student('/classes', undefined, 403)
  // Rich content is stored by the Worker and read back from the same revision.
  const rich = {
    title: 'Formatted synthetic sum', format: 'HTML',
    statement: '<p onclick="void 0"><a href="javascript:void(0)">Tổng</a></p>' +
      '<figure class="table"><table><tr><td>Input</td><td>Output</td></tr></table></figure>' +
      '<pre><code class="language-python">if a &lt; b &amp;&amp; b &gt; 0:\n    print(a)</code></pre>' +
      '<script>discard this</script>',
    languages: [{ language: 'python', template: '', editable_lines: [] }],
    rubric: [{ key: 'correctness', description: 'Sum', max_score: 10 }],
  }
  await teacher('/revisions', { ...rich, statement: '<p>&nbsp;</p><script>discard</script>' }, 422)
  const richId = (await teacher('/revisions', rich, 201)).revision_id
  const richPath = '/revisions/' + richId
  const stored = await teacher(richPath)
  assert.equal(stored.format, 'HTML')
  assert.equal(stored.statement,
    '<p>Tổng</p><figure class="table"><table><tbody><tr><td>Input</td><td>Output</td></tr></tbody></table></figure>' +
    '<pre><code class="language-python">if a &lt; b &amp;&amp; b &gt; 0:\n    print(a)</code></pre>')
  assert.equal((await stmt('SELECT statement FROM revisions WHERE id=?', richId).first()).statement, stored.statement)
  // Seed synthetic provider proposals and verify them as Lecturer without a live provider call.
  const proposalIds = [id(), id()]
  for (const [i, testId] of proposalIds.entries()) {
    const visibility = i ? 'HIDDEN' : 'PUBLIC'
    await stmt('INSERT INTO tests VALUES(?,?,?,?,?,?,?,0,0)', testId, richId, i + 1, visibility,
      i ? 'private fixture input' : '1 2', i ? 'private fixture answer' : '3', 'GEMINI').run()
    await teacher(richPath + '/tests/' + testId + '/verify', { version: 1 })
  }
  await teacher(richPath + '/approve', { test_ids: proposalIds })
  const richClass = await teacher('/classes', { name: 'Rich statement QA' }, 201)
  const richDelivery = await teacher('/deliveries', {
    class_id: richClass.id, revision_id: richId, student_codes: ['DEMO01'], mode: 'MANUAL',
    opens_at: time(-60), deadline_at: time(600),
  }, 201)
  await student.signIn()
  const richStudent = await student('/deliveries/' + richDelivery.id)
  assert.equal(richStudent.format, 'HTML')
  assert.equal(richStudent.statement, stored.statement)
  assert.deepEqual(richStudent.public_tests, [{ input: '1 2', expected_output: '3' }])
  assert.doesNotMatch(JSON.stringify(richStudent), /private fixture/)

  const key = id(),
    body = { name: 'Demo A' }
  const c = await teacher('/classes', body, 201, key)
  assert.deepEqual(await teacher('/classes', body, 201, key), c)
  await teacher('/classes', { name: 'B' }, 409, key)
  await other('/classes/' + c.id + '/members', undefined, 404)
  const code = await teacher('/classes/' + c.id + '/join-code', {})
  await student('/classes/join', code)
  assert.equal((await teacher('/classes/' + c.id + '/members')).length, 1)
  const draft = {
    title: 'Sum',
    statement: 'Add two numbers.',
    format: 'TEXT',
    languages: ['python', 'cpp'].map((language) => ({ language, template: '', editable_lines: [] })),
    rubric: [{ key: 'correctness', description: 'Sum', max_score: 10 }],
  }
  // Simulate a response returning after a new revision was saved.
  const { query, writeContext } = await import('../../apps/backend/staging/core.mjs')
  const { revisions } = await import('../../apps/backend/staging/teaching.mjs')
  const old = await teacher('/revisions', draft, 201)
  const oldPath = '/revisions/' + old.revision_id + '/test-drafts'
  const ctx = {
    ...query(db),
    user: await stmt("SELECT id FROM demo_users WHERE username='demo_lecturer'").first(),
    body: { count: 4 },
    parts: oldPath.slice(1).split('/'),
    op: 'POST /revisions/:id/test-drafts',
  }
  await writeContext(
    ctx,
    new Request(origin + oldPath, { method: 'POST', headers: { 'Idempotency-Key': id() } }),
    oldPath,
    ctx.body,
  )
  const save = ctx.save
  ctx.save = async (...args) => {
    await teacher('/revisions', { ...draft, assessment_id: old.assessment_id }, 201)
    return save(...args)
  }
  await assert.rejects(revisions(ctx), (e) => e.status === 409)
  assert.equal((await teacher('/revisions/' + old.revision_id + '/tests')).tests.length, 0)
  const custom = await teacher(
    '/revisions',
    { ...draft, statement: 'Synthetic exercise about graphs' },
    201,
  )
  await teacher('/revisions/' + custom.revision_id + '/test-drafts', { count: 4 }, 422)
  assert.equal((await teacher('/revisions/' + custom.revision_id + '/tests')).tests.length, 0)
  const gemPath = '/revisions/' + custom.revision_id + '/test-drafts'
  const gemContext = {
    ...query(db),
    user: ctx.user,
    body: { count: 4 },
    parts: gemPath.slice(1).split('/'),
    op: 'POST /revisions/:id/test-drafts',
    gemini: {
      key: id(),
      approval: createHash('sha256').update('Synthetic exercise about graphs').digest('hex'),
      config: 'offline',
    },
  }
  await writeContext(
    gemContext,
    new Request(origin + gemPath, {
      method: 'POST',
      headers: { 'Idempotency-Key': gemContext.gemini.key },
    }),
    gemPath,
    gemContext.body,
  )
  let calls = 0
  gemContext.gemini.generate = async () => {
    calls++
    const row = { input: '3 2', expected_output: 'fake', visibility: 'PUBLIC' }
    return [row, row, { ...row, input: '7', visibility: 'HIDDEN' }]
  }
  assert.equal((await revisions(gemContext)).status, 202)
  assert.equal((await revisions(gemContext)).status, 202)
  assert.equal(calls, 1)
  const drafts = (await teacher('/revisions/' + custom.revision_id + '/tests')).tests
  assert.equal(drafts.length, 2)
  assert.ok(drafts.every((t) => !t.verified))
  await teacher(
    '/revisions/' + custom.revision_id + '/approve',
    { test_ids: drafts.map((t) => t.id) },
    422,
  )
  const { maximumStatement } = await import('../../contracts/staging-samples.mjs')
  const maxDraft = await teacher('/revisions', { ...draft, statement: maximumStatement }, 201)
  const maxPath = '/revisions/' + maxDraft.revision_id
  await teacher(maxPath + '/test-drafts', { count: 4 }, 202)
  const manual = { input: '-23 18', expected_output: '18', visibility: 'PUBLIC' }
  await teacher(maxPath + '/test-drafts', { manual: { ...manual, expected_output: '-5' } }, 422)
  const added = await teacher(maxPath + '/test-drafts', { manual }, 201)
  assert.equal(added.verified, true)
  const maxTests = (await teacher(maxPath + '/tests')).tests
  assert.equal(maxTests.length, 5)
  const savedManual = maxTests.find(t => t.id === added.id)
  assert.ok(savedManual)
  for (const [key, value] of Object.entries({ ...manual, ...added, origin: 'MANUAL' }))
    assert.equal(savedManual[key], value)
  for (const item of maxTests)
    assert.equal(item.expected_output, String(Math.max(...item.input.split(' ').map(Number))))
  await teacher(maxPath + '/approve', { test_ids: maxTests.map((t) => t.id) })
  const maxDelivery = await teacher(
    '/deliveries',
    {
      class_id: c.id,
      revision_id: maxDraft.revision_id,
      mode: 'AUTO',
      opens_at: time(-60),
      deadline_at: time(600),
    },
    201,
  )
  const { samples: sumSamples } = await import('../../contracts/staging-samples.mjs')
  await student('/deliveries/' + maxDelivery.id + '/runs',
    { mode: 'RUN_TEST', language: 'cpp', source_code: sumSamples.cpp[0] }, 422)
  const { revision_id } = await teacher('/revisions', draft, 201)
  const rev = '/revisions/' + revision_id
  await teacher(rev + '/test-drafts', { count: 4 }, 202)
  const { tests } = await teacher(rev + '/tests')
  assert.equal(tests.length, 4)
  await student(rev + '/tests', undefined, 403)
  await other(rev + '/test-drafts', { count: 2 }, 404)
  const removed = tests.pop()
  await teacher(rev + '/tests/' + removed.id, undefined, 200, id(), 'DELETE')
  await teacher(rev + '/test-drafts', { count: 2 }, 202)
  const next = (await teacher(rev + '/tests')).tests
  assert.equal(next.length, 5)
  assert.equal(new Set(next.map((t) => t.input)).size, 5)
  assert.ok(!next.some((t) => t.input === removed.input))
  await stmt("UPDATE tests SET expected_output='bad' WHERE id=?", next.at(-1).id).run()
  await teacher(rev + '/approve', { test_ids: next.map((t) => t.id) }, 422)
  assert.equal(
    await stmt('SELECT count(*) n FROM tests WHERE revision_id=? AND selected=1', revision_id).first(
      'n',
    ),
    0,
  )
  await teacher(rev + '/approve', { test_ids: tests.map((x) => x.id) })
  await teacher(rev + '/test-drafts', { count: 1 }, 409)
  assert.deepEqual((await teacher(rev + '/tests')).tests, tests.map(t => ({ ...t, selected: 1 })))
  const newer = await teacher('/revisions', { ...draft, assessment_id: custom.assessment_id }, 201)
  await teacher('/revisions/' + custom.revision_id + '/test-drafts', { count: 2 }, 409)
  assert.equal((await teacher('/revisions/' + newer.revision_id + '/tests')).tests.length, 0)
  const d = await teacher(
    '/deliveries',
    { class_id: c.id, revision_id, mode: 'MANUAL', opens_at: time(-60), deadline_at: time(600) },
    201,
  )
  const path = '/deliveries/' + d.id
  await stranger(path, undefined, 404)
  const detail = await student(path)
  assert.deepEqual(
    detail.public_tests,
    tests
      .filter((t) => t.visibility === 'PUBLIC')
      .map(({ input, expected_output }) => ({ input, expected_output })),
  )
  for (const t of next.filter((t) => t.visibility === 'HIDDEN'))
    assert.ok(!JSON.stringify(detail).includes(t.input))
  const form = new FormData()
  form.set('language', 'python')
  form.set('file', new File(['print(sum(map(int, input().split())))\n'], 'sum.py'))
  const pre = await teacher(path + '/grade-preview')
  const receipt = await student(path + '/submissions', form, 201)
  await student(path + '/submissions', form, 409)
  await teacher(path + '/grade-now', { revision: pre.revision, confirm_close: true }, 409)
  const preview = await teacher(path + '/grade-preview')
  const close = { revision: preview.revision, confirm_close: true }
  const batchKey = id(),
    result = await teacher(path + '/grade-now', close, 202, batchKey)
  assert.deepEqual(await teacher(path + '/grade-now', close, 202, batchKey), result)
  assert.equal(result.accepted_count, 1)
  assert.equal(
    (await teacher(path + '/jobs')).items.some((j) => 'lease_owner' in j),
    false,
  )
  await other(path + '/gradebook', undefined, 404)
  await stranger(path + '/result/me', undefined, 404)
  const worker = await mf.getWorker('stage')
  const tick = async () => {
    const result = await worker.scheduled({ cron: '* * * * *' })
    assert.equal(result.outcome, 'ok')
  }
  await tick()
  const endpoint = path + '/submissions/' + receipt.submission_id
  const [row] = await teacher(path + '/gradebook')
  assert.equal(row.reason, 'NO_PEER')
  assert.equal(row.status, 'PENDING_REVIEW')
  assert.deepEqual(await student(path + '/result/me'), { status: 'PENDING_REVIEW' })
  const jobs = await teacher(path + '/jobs?limit=1')
  assert.equal(jobs.items.length, 1)
  assert.ok(jobs.next_cursor)
  await teacher(path + '/jobs?limit=1&cursor=' + jobs.next_cursor)
  await teacher(endpoint + '/hold', { revision: 0, hold: true })
  assert.deepEqual(await student(path + '/result/me'), { status: 'HELD' })
  await teacher(endpoint + '/review', { decision: 'KEEP', revision: 1, viva_confirmed: false }, 409)
  await teacher(endpoint + '/hold', { revision: 1, hold: false })
  await teacher(endpoint + '/review', { decision: 'KEEP', revision: 2, viva_confirmed: false })
  assert.equal((await student(path + '/result/me')).final_score, 10)
  await teacher(endpoint + '/review', { decision: 'REVOKE', revision: 3, private_reason: 'demo' })
  await tick()
  assert.deepEqual(await student(path + '/result/me'), { status: 'PENDING_REVIEW' })
  const { samples } = await import('../../contracts/staging-samples.mjs')
  const medium = await account('demo_s3', true),
    bad = await account('demo_s4', true)
  const second = await teacher(
    '/deliveries',
    {
      class_id: c.id,
      revision_id,
      student_codes: ['DEMO02', 'DEMO03', 'DEMO04'],
      mode: 'AUTO',
      opens_at: time(-60),
      deadline_at: time(600),
    },
    201,
  )
  const route = '/deliveries/' + second.id
  for (const [i, actor] of [student, stranger, medium, bad].entries()) {
    const src = samples.cpp[i] ?? 'NOT A SAMPLE'
    const upload = new FormData()
    upload.set('language', 'cpp')
    upload.set('file', new File([src], 'sum.cpp'))
    const run = await actor(
      route + '/runs',
      { mode: 'RUN_TEST', language: 'cpp', source_code: src },
      i === 3 ? 422 : 202,
    )
    if (i < 3) assert.equal((await actor(route + '/runs/' + run.run_id)).passed, 1)
    await actor(route + '/submissions', upload, i === 3 ? 422 : 201)
  }
  await teacher(
    route + '/grade-now',
    { revision: (await teacher(route + '/grade-preview')).revision, confirm_close: true },
    202,
  )
  await tick()
  const rows = await teacher(route + '/gradebook')
  assert.deepEqual(
    rows.map((x) => x.status),
    ['WAITING_DEADLINE', 'PENDING_REVIEW', 'MEET_LECTURER'],
  )
  assert.deepEqual(await student(route + '/result/me'), { status: 'WAITING_DEADLINE' })
  const high = route + '/submissions/' + rows[2].submission_id
  // Race real D1 batches through the authenticated API. Whichever commits
  // first invalidates the other operation's preview.
  const mediumPath = route + '/submissions/' + rows[1].submission_id
  const raced = await Promise.all([
    teacher(mediumPath + '/hold', { hold: true, revision: 0 }, [200, 409]),
    teacher(mediumPath + '/review', { decision: 'KEEP', revision: 0, viva_confirmed: false }, [200, 409]),
  ])
  assert.deepEqual(raced.map(r => r.status).sort(), [200, 409])
  const mediumState = (await teacher(route + '/gradebook'))[1]
  assert.equal(mediumState.status, raced[0].status === 200 ? 'HELD' : 'PUBLISHED')
  await teacher(high + '/review', { decision: 'KEEP', revision: 0, viva_confirmed: false }, 409)
  const viva = await teacher(high + '/viva')
  assert.equal(viva.length, 2)
  const matched = await teacher(high + '/pairs')
  const ranges = matched.pairs.flatMap(p => p.left_id === rows[2].submission_id ? p.left_lines : p.right_lines)
  for (const item of viva) {
    assert.ok(item.evidence_lines.length && item.expected_answer)
    assert.ok(item.evidence_lines.every(line => ranges.some(range =>
      range.from_line <= line.from_line && range.to_line >= line.to_line)))
  }
  await stmt("UPDATE demo_sessions SET access_until=0,refresh_until=0 WHERE user_id IN (SELECT id FROM demo_users WHERE username IN ('demo_lecturer','demo_s3'))").run()
  await teacher(high + '/viva', undefined, 401)
  await medium(route + '/result/me', undefined, 401)
  await teacher.signIn()
  await medium.signIn()
  assert.deepEqual(await teacher(high + '/viva'), viva)
  assert.deepEqual(await medium(route + '/result/me'), {status:'MEET_LECTURER'})
  await other(high + '/viva', undefined, 404)
  await medium(high + '/viva', undefined, 403)
  // Apply the publication view's deadline predicate with a clock one year ahead.
  const future = Math.floor(Date.now() / 1000) + 365 * 86400
  const eligibleAt = sid => stmt(
    'SELECT count(*) n FROM auto_eligible WHERE submission_id=? AND deadline_at<=?', sid, future,
  ).first('n')
  assert.equal(await eligibleAt(rows[0].submission_id), 1)
  assert.equal(await eligibleAt(rows[2].submission_id), 0)
  const highId = rows[2].submission_id
  await stmt("UPDATE viva SET evidence_lines='[]' WHERE submission_id=? AND ordinal=1", highId).run()
  await teacher(high + '/review', { decision: 'KEEP', revision: 0, viva_confirmed: true }, 409)
  await stmt('UPDATE viva SET evidence_lines=? WHERE submission_id=? AND ordinal=1',
    JSON.stringify(viva[0].evidence_lines), highId).run()
  await teacher(high + '/review', { decision: 'ADJUST', revision: 0, final_score: 7,
    private_reason: 'Lecturer-only Viva note', viva_confirmed: true })
  const publicResult = await medium(route + '/result/me')
  assert.equal(publicResult.final_score, 7)
  for (const privateText of [viva[0].question, viva[0].expected_answer, 'Lecturer-only Viva note'])
    assert.ok(!JSON.stringify(publicResult).includes(privateText))
  assert.equal((await medium(route + '/result/me')).status, 'PUBLISHED')
  await bad(route + '/result/me', undefined, 404)
  const third = await teacher(
    '/deliveries',
    {
      class_id: c.id,
      revision_id,
      student_codes: ['DEMO02', 'DEMO03', 'DEMO04'],
      mode: 'AUTO',
      opens_at: time(-60),
      deadline_at: time(4),
    },
    201,
  )
  const due = '/deliveries/' + third.id
  for (const [i, actor] of [student, stranger, medium, bad].entries()) {
    const file = new FormData()
    file.set('language', i < 2 ? 'python' : 'cpp')
    file.set(
      'file',
      new File([i < 2 ? samples.python[i] : samples.cpp[0]], i < 2 ? 'sum.py' : 'sum.cpp'),
    )
    await actor(due + '/submissions', file, 201)
  }
  await new Promise((done) => setTimeout(done, 4100))
  await tick()
  await tick()
  const resultRows = await teacher(due + '/gradebook')
  assert.deepEqual(
    resultRows.map((r) => r.status),
    ['PUBLISHED', 'PENDING_REVIEW', 'MEET_LECTURER', 'MEET_LECTURER'],
  )
  assert.equal(resultRows[0].publication_method, 'AUTO')
  assert.equal(
    (await teacher(due + '/submissions/' + resultRows[0].submission_id + '/pairs')).pairs.length,
    1,
  )
  await teacher(due + '/submissions/' + resultRows[0].submission_id + '/review', {
    decision: 'REVOKE',
    revision: 1,
    private_reason: 'internal',
  })
  await tick()
  assert.deepEqual(await student(due + '/result/me'), { status: 'PENDING_REVIEW' })
  assert.deepEqual((await stmt('PRAGMA foreign_key_check').all()).results, [])
})
