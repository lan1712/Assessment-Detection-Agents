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
test('Default simulator has no grid replay fixtures', async () => {
  const { gridFixture } = await import('../../apps/backend/staging/simulation.mjs')
  for (const [language, sample] of [['cpp', 'syn_cpp_10.cpp'], ['python', 'syn_py_10.py']]) {
    const source = readFileSync('research/datasets/synthetic/' + language + '/' + sample, 'utf8')
    assert.equal(await gridFixture('Print the minimum grid path sum moving right or down.', language, source), null)
  }
})

const time = (n) => new Date(Date.now() + n * 1000).toISOString()

test('Two isolated HIGH fixtures publish feedback without exposing Lecturer Viva after refresh', async (t) => {
  const fixtures = JSON.parse(readFileSync(new URL('./high-grid-fixtures.json', import.meta.url)))
  const built = await stagingWorkerModule({ __LOCAL_GRID_FIXTURES__: JSON.stringify(fixtures) })
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: 'stage',
          modules: [built],
          compatibilityDate: '2026-01-01',
          modulesRoot: process.cwd(),
          d1Databases: ['DB'],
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
    const request = async (
      route,
      value,
      status = 200,
      key = id(),
      method = value ? 'POST' : 'GET',
    ) => {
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
      assert.equal(
        r.status,
        status,
        method + ' ' + route + ' ' + (data.code ?? data.error?.code ?? r.status),
      )
      return data
    }
    request.signIn = async () => {
      token = await signIn()
    }
    request.password = password
    return request
  }
  const teacher = await account('demo_lecturer')
  const student = await account('demo_s1', true),
    stranger = await account('demo_s2', true)
  await batch(sql(base + 'migrations/0001-v14.sql'))
  await batch(sql(base + 'migrations/0002-test-verifications.sql'))
  await batch(sql(base + 'migrations/0003-regrade-revoked.sql'))
  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch({ channel: 'msedge' })
  t.after(() => browser.close())
  const manifest = JSON.parse(
    readFileSync('research/datasets/manifests/synthetic_w23_manifest.json'),
  )
  for (const language of ['cpp', 'python']) {
    const sample = language === 'cpp' ? 'syn_cpp_10' : 'syn_py_10'
    const source = readFileSync(
      'research/datasets/synthetic/' +
        language +
        '/' +
        sample +
        (language === 'cpp' ? '.cpp' : '.py'),
    )
    const hash = createHash('sha256').update(source).digest('hex')
    assert.equal(hash, manifest.find((x) => x.sample_id === sample).source_sha256)
    const rev = await teacher(
      '/revisions',
      {
        title: sample,
        statement: 'Print the minimum grid path sum moving right or down.',
        format: 'TEXT',
        languages: [{ language, template: '', editable_lines: [] }],
        rubric: [{ key: 'correctness', description: 'Minimum path sum', max_score: 10 }],
      },
      201,
    )
    await db.batch([
      stmt("INSERT INTO tests VALUES (?,?,1,'PUBLIC','','7','MANUAL',1,1)", id(), rev.revision_id),
      stmt('UPDATE revisions SET approved_at=unixepoch() WHERE id=?', rev.revision_id),
    ])
    const cls = await teacher('/classes', { name: 'Synthetic ' + sample }, 201)
    const d = await teacher(
      '/deliveries',
      {
        class_id: cls.id,
        revision_id: rev.revision_id,
        student_codes: ['DEMO01', 'DEMO02'],
        mode: 'MANUAL',
        opens_at: time(-60),
        deadline_at: time(3600),
      },
      201,
    )
    const base = '/deliveries/' + d.id
    const form = new FormData()
    form.set('file', new File([source], sample + (language === 'cpp' ? '.cpp' : '.py')))
    form.set('language', language)
    await student.signIn()
    const result = await student(base + '/submissions', form, 201)
    const sid = result.submission_id
    const submitted = await stmt(
      'SELECT source_sha256,source_code FROM submissions WHERE id=?',
      sid,
    ).first()
    assert.equal(submitted.source_sha256, hash)
    assert.equal(submitted.source_code, source.toString('utf8'))
    const peerForm = new FormData()
    peerForm.set('language', language)
    peerForm.set('file', new File([source, ' '], sample + (language === 'cpp' ? '.cpp' : '.py')))
    await stranger(base + '/submissions', peerForm, 422)
    peerForm.set('file', new File([source], sample + (language === 'cpp' ? '.cpp' : '.py')))
    await stranger(base + '/submissions', peerForm, 201)
    const preview = await teacher(base + '/grade-preview')
    await teacher(base + '/grade-now', { revision: preview.revision, confirm_close: true }, 202)
    assert.equal(
      (await (await mf.getWorker('stage')).scheduled({ cron: '* * * * *' })).outcome,
      'ok',
    )
    const jobs = (
      await stmt(
        'SELECT id,stage,state,provider,evidence_json FROM jobs WHERE submission_id=? ORDER BY stage',
        sid,
      ).all()
    ).results
    assert.deepEqual(
      jobs.map((j) => j.stage),
      ['ASSESS', 'JUDGE', 'STATIC', 'VIVA'],
    )
    assert.equal(new Set(jobs.map((j) => j.id)).size, 4)
    for (const j of jobs) {
      assert.equal(JSON.parse(j.evidence_json).source, hash)
      assert.equal(j.state, 'SUCCEEDED')
      assert.equal(j.provider, 'MOCK')
    }
    const detail = base + '/submissions/' + sid
    const viva = await teacher(detail + '/viva')
    assert.deepEqual(
      viva,
      fixtures[hash].viva.map(({ question, expected_answer, evidence_lines }) => ({
        question,
        expected_answer,
        evidence_lines,
      })),
    )
    await student.signIn()
    await student(detail + '/viva', undefined, 403)
    assert.deepEqual(await student(base + '/result/me'), { status: 'MEET_LECTURER' })
    await teacher(detail + '/review', { decision: 'KEEP', revision: 0, viva_confirmed: false }, 409)
    await teacher(detail + '/review', { decision: 'KEEP', revision: 0, viva_confirmed: true })
    console.log(
      sample,
      sid,
      hash,
      JSON.stringify(Object.fromEntries(jobs.map((j) => [j.stage, j.id]))),
    )
    const page = await browser.newPage()
    page.setDefaultTimeout(15000)
    const dist = 'apps/web/dist'
    await page.route('**/*', async (route) => {
      const q = route.request(),
        url = new URL(q.url())
      if (url.origin !== origin) return route.abort()
      if (!url.pathname.startsWith('/api/'))
        return route.fulfill({
          path: dist + (url.pathname.startsWith('/assets/') ? url.pathname : '/index.html'),
        })
      const res = await mf.dispatchFetch(url.href, {
        method: q.method(),
        headers: await q.allHeaders(),
        body: q.postDataBuffer() ?? undefined,
      })
      return route.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: await res.text(),
      })
    })
    await page.goto(origin + '/login')
    await page.locator('[autocomplete=username]').fill('demo_s1')
    await page.locator('input[type=password]').fill(student.password)
    await page.locator('button[type=submit]').click()
    await page.waitForURL(url => url.pathname.startsWith('/student'))
    const initial = page.waitForResponse((res) => res.url().endsWith(base + '/result/me'))
    await page.goto(origin + '/student/assignments/' + d.id + '/result')
    await initial
    await page.waitForLoadState('networkidle')
    const read = page.waitForResponse((res) => res.url().endsWith(base + '/result/me'))
    await page.reload()
    const res = await read
    console.log('Student F5', sample, res.status(), await res.text())
    assert.equal(res.status(), 200)
    const actual = await res.json()
    assert.deepEqual(actual, {
      status: 'PUBLISHED',
      final_score: 9,
      ai_feedback: 'Clarify the role of each grid index.',
    })
    await page.getByText(actual.ai_feedback, { exact: true }).first().waitFor()
    const visible = await page.locator('body').innerText()
    for (const v of viva) {
      for (const text of [v.question, v.expected_answer]) {
        assert.ok(text && !visible.includes(text) && !JSON.stringify(actual).includes(text))
      }
    }
    await page.unrouteAll({ behavior: 'wait' })
    await page.context().close()
  }
})
