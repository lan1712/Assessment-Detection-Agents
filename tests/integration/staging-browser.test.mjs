import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomBytes, createHash } from 'node:crypto'
import { resolve } from 'node:path'
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('miniflare')
const origin = 'https://example.invalid'
const base = 'apps/backend/staging/'
const sql = (f) =>
  readFileSync(f, 'utf8')
    .replace(/^--.*$/gm, '')
    .trim()
    .split(/\n(?=CREATE )/)
const id = () => crypto.randomUUID()

test('Staging SPA from delivery through publication in two browser contexts', async (t) => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: 'stage',
          modules: [
            ...['worker', 'api', 'core', 'teaching', 'gemini105', 'grading', 'simulation'].map(
              (m) => base + m + '.mjs',
            ),
            'contracts/staging-samples.mjs',
          ].map((path) => ({ type: 'ESModule', path: resolve(path) })),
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
  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch({ channel: 'msedge' })
  t.after(() => browser.close())
  await batch(sql(base + 'migrations/0001-v14.sql'))
  const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
  const see = (p, txt) => p.getByText(txt, { exact: false }).first().waitFor()
  async function login(username, student) {
    const password = randomBytes(32).toString('hex')
    await stmt(
      'INSERT INTO demo_slots VALUES (?,?,?)',
      username,
      student ? 'STUDENT' : 'LECTURER',
      createHash('sha256').update(password).digest('hex'),
    ).run()
    await stmt(
      'INSERT INTO demo_users VALUES (?,?,?,?)',
      id(),
      username,
      'Demo',
      student ? 'DEMO01' : null,
    ).run()
    const p = await browser.newPage({ viewport: { width: student ? 390 : 1280, height: 840 } })
    p.setDefaultTimeout(6000)
    p.on('dialog', (d) => d.accept())
    p.on('pageerror', (e) => console.log('Browser error', e.name, e.message.slice(0, 100)))
    await p.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url())
      if (u.origin !== origin) return route.abort()
      if (u.pathname.startsWith('/api/')) {
        const r = await mf.dispatchFetch(req.url(), {
          method: req.method(),
          headers: await req.allHeaders(),
          body: req.postDataBuffer() ? new Uint8Array(req.postDataBuffer()) : undefined,
        })
        if (r.status >= 400) console.log(req.method(), u.pathname, r.status)
        return route.fulfill({
          status: r.status,
          headers: Object.fromEntries(r.headers),
          body: await r.text(),
        })
      }
      return route.fulfill({
        path: 'apps/web/dist' + (u.pathname.startsWith('/assets/') ? u.pathname : '/index.html'),
      })
    })
    await p.goto(origin + '/login')
    await p.fill('[autocomplete=username]', username)
    await p.fill('input[type=password]', password)
    await p.click('button[type=submit]')
    await see(p, 'MOCK · Chỉ dùng')
    return p
  }
  const p = await login('demo_lecturer', false),
    s = await login('demo_s1', true)
  await p.getByLabel('Tên lớp').fill('Demo 14')
  await click(p, 'Tạo lớp')
  await p.getByLabel('MSSV').fill('DEMO01')
  await click(p, 'Thêm vào lớp')
  await see(p, 'DEMO01')
  await p.getByLabel('Nội dung đề').fill('Bài tập đồ thị synthetic')
  await click(p, 'Tạo đề nháp')
  await click(p, 'Sinh thêm test Mock')
  await see(p, 'chưa có bộ mẫu')
  await click(p, 'Sinh test bằng Gemini')
  await see(p, 'Gemini chưa được bật')
  await click(p, 'Dùng đề tổng hai số')
  await click(p, 'Tạo đề nháp')
  await p.waitForFunction(
    () => document.querySelectorAll('select[aria-label="Chọn bản đề"] option').length === 2,
  )
  await click(p, 'Sinh thêm test Mock')
  await click(p, 'Duyệt bộ test')
  await click(p, 'Giao bài cho lớp')
  await see(p, '0 bài nộp')
  await s.reload()
  await s.getByLabel('Bài mẫu').selectOption('1')
  assert.match(await s.getByLabel('Mã nguồn').inputValue(), /a, b =/)
  await click(s, 'Chạy thử Mock')
  await see(s, '2/2 test')
  await click(s, 'Nộp bài')
  await see(s, 'Đã nhận bài')
  await s.reload()
  await see(s, 'Đã nộp')
  await p.reload()
  await see(p, '1 bài nộp')
  await click(p, 'Grade Now')
  await see(p, 'Worker kiểm tra')
  await import('../../apps/backend/staging/grading.mjs').then((m) => m.tick(db))
  await click(p, 'Làm mới')
  await see(p, 'NO_PEER')
  await click(p, 'Chi tiết')
  await click(p, 'Duyệt và công bố')
  await see(p, '1 đã công bố')
  await s.reload()
  await see(s, '10 / 10')
  await p.getByLabel('Lý do nội bộ').fill('Internal only')
  await click(p, 'Thu hồi')
  await see(p, '0 đã công bố')
  await click(s, 'Làm mới')
  await see(s, 'Chờ duyệt')
  assert.equal(await s.getByText('10 / 10').count(), 0)
  assert.equal(await s.getByText('Internal only').count(), 0)
  for (const page of [p, s])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
})
