import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { createServer } from 'vite'

const dom = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true })
const { window } = dom
Object.assign(globalThis, { window, document: window.document, Element: window.Element,
  HTMLAnchorElement: window.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true })
window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
window.HTMLDialogElement.prototype.close = function () { this.open = false }
window.HTMLElement.prototype.scrollIntoView = () => {}
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: window.navigator })
const { createRoot } = await import('react-dom/client')
const vite = await createServer({
  configFile: false, envDir: false, define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(async () => { await vite.close(); window.close() })
const { default: Workspace } = await vite.ssrLoadModule('/src/features/lecturer/gradebook/V2Gradebook.tsx')
const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const room = { id: id(1), name: 'Sample room' }
const delivery = { id: id(2), class_id: room.id, revision_id: id(3), revision: 7, mode: 'MANUAL',
  status: 'OPEN', opens_at: '2025-01-01T00:00:00Z', deadline_at: '2090-01-01T00:00:00Z' }
const base = '/deliveries/' + delivery.id
const path = '/classes/' + room.id + '/deliveries'
const entry = '?class=' + room.id + '&delivery=' + delivery.id
const book = base + '/gradebook'
const jobs = base + '/jobs'
const batch = { delivery_id: delivery.id, batch_id: id(5), accepted_count: 100, closed_at: '2026-01-01T00:00:00Z' }
const apiRow = n => ({ submission_id: id(1000 + n), student_id: id(2000 + n), student_code: String(n).padStart(5, '0'),
  revision: 1, language: 'cpp', held: false, risk: 'medium', proposed_score: 7, max_similarity: 15,
  ...(n % 2 ? { status: 'PENDING_REVIEW' } : { status: 'PUBLISHED', final_score: 8.75, publication_method: 'KEEP' }) })
const source = { language: 'cpp', source_code: 'sample text' }
const range = [{ from_line: 1, to_line: 1 }]
const pair = { left_id: id(1001), right_id: id(1002), percent: 50, left_lines: range, right_lines: range }
const detail = base + '/submissions/' + id(1001)
const preview = { delivery_id: delivery.id, class_name: room.name, title: 'Exercise', revision: 7,
  eligible: 110, received: 100, will_close: true }
const one = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const text = () => document.body.textContent
const dialog = () => one('dialog[open]')
const button = name => all('button').find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === name)
async function click(el) {
  const node = typeof el === 'string' ? button(el) : el
  assert.ok(node && !node.disabled, 'missing enabled button ' + el)
  await act(async () => node.click())
}
async function change(el, value) {
  const input = typeof el === 'string' ? one(el) : el
  assert.ok(input && !input.disabled, 'missing input ' + el)
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
    input.dispatchEvent(new window.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
const rows = () => all('.submission-list tbody tr')
const code = '.submission-list input[type=search]'
const status = 'select[aria-label="Submission status"]'
const question = { question: 'Sample question', expected_answer: 'Sample response', evidence_lines: range }
const link = index => rows()[index].querySelector('a')
const menu = () => one('select[aria-label="Assignment"]')

async function setup(t, { view = 'gradebook', size = 100, mobile = false, frozen = false, query = entry, custom = {} } = {}) {
  let resize, navigate, location
  window.matchMedia = () => ({ matches: mobile, addEventListener(_, f) { resize = f }, removeEventListener() {} })
  const data = {
    '/classes': [room, { ...room, id: id(6), name: 'Next room' }],
    '/revisions': [{ assessment_id: id(4), title: 'Exercise', revision_id: id(3), version: 1, approved: true }],
    [path]: [{ ...delivery, status: frozen ? 'GRADING' : 'OPEN' }, { ...delivery, id: id(9) }],
    [book]: Array.from({ length: size }, (_, i) => apiRow(i + 1)),
    [base + '/batch']: { batch, status: 'GRADING', published: 0, blocked: 0 },
    [base + '/grade-preview']: preview,
    [base + '/grade-now']: batch,
    [detail + '/source']: source,
    [detail + '/pairs']: { availability: 'AVAILABLE', pairs: [pair] },
    [detail + '/viva']: [question, question],
    [base + '/submissions/' + id(1002) + '/source']: source,
    ...custom,
  }
  const reads = [], writes = [], signals = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const p = url.slice('/api/v2'.length)
    if (init.method === 'GET') { reads.push(p); signals.push(init.signal) }
    else writes.push({ path: p, body: JSON.parse(init.body), key: new Headers(init.headers).get('Idempotency-Key') })
    const response = typeof data[p] === 'function' ? await data[p]() : data[p]
    return response instanceof Response ? response : Response.json(response ?? [])
  })
  const api = createV2Client('synthetic')
  const root = createRoot(one('main'))
  t.after(() => act(async () => root.unmount()))
  function Screen() {
    navigate = useNavigate()
    location = useLocation()
    return h(Workspace, { api, deliveries: false, evidence: view === 'similarity-viva', jobs: view === 'jobs' })
  }
  await act(async () => root.render(h(MemoryRouter, { initialEntries: ['/lecturer/' + view + query] }, h(Screen))))
  return {
    api, data, reads, writes, signals, location: () => location,
    back: () => act(async () => { navigate(-1) }),
    resize: next => act(async () => { mobile = next; resize?.() }),
  }
}

test('pages by 20 or 10, filters student code and status across all rows with zero extra GETs', async t => {
  const { reads, resize } = await setup(t)
  assert.equal(reads.length, 4)
  assert.equal(rows().length, 20)
  await click('Next submission page')
  assert.match(rows()[0].textContent, /00021/)
  await resize(true)
  assert.equal(rows().length, 10)
  assert.match(rows()[0].textContent, /00021/)
  await change(status, 'PENDING_REVIEW')
  assert.equal(rows().length, 10)
  assert.match(rows()[0].textContent, /00001/)
  await change(code, '00099')
  assert.equal(rows().length, 1)
  assert.match(text(), /Submissions \(100\)/)
  await change(status, 'PUBLISHED')
  assert.equal(rows().length, 0)
  await click('Clear filters')
  assert.equal(rows().length, 10)
  assert.equal(reads.length, 4)
})

for (const view of ['gradebook', 'similarity-viva']) {
  test(view + ' returns from review to the same filtered row by link and browser Back', async t => {
    const { reads, location, back } = await setup(t, { view })
    await change(code, '000')
    await change(status, 'PENDING_REVIEW')
    await click('Next submission page')
    for (const useBack of [false, true]) {
      await click(link(2))
      assert.equal(location().search, entry + '&submission=' + id(1045))
      assert.match(text(), /Review · 00045/)
      if (useBack) await back()
      else await click(one('a[href$="' + entry + '"]'))
      assert.equal(one(code).value, '000')
      assert.equal(one(status).value, 'PENDING_REVIEW')
      assert.match(rows()[2].textContent, /00045/)
      assert.ok(document.activeElement === link(2))
    }
    assert.equal(reads.filter(r => r === book).length, 1)
    assert.equal(reads.filter(r => r.endsWith('/source')).length, 2)
    assert.ok(!reads.some(r => r.includes('members') || r.endsWith('/viva')))
  })
}

test('Grade Now uses every submission even when one of 100 is visible and posts once', async t => {
  const { reads, writes, data } = await setup(t)
  await change(code, '00098')
  assert.equal(rows().length, 1)
  await click('Grade Now')
  assert.match(dialog().textContent, /100 of 110 students/)
  assert.equal(reads.at(-1), base + '/grade-preview')
  assert.equal(writes.length, 0)
  data[path][0].status = 'GRADING'
  const confirm = button('Confirm and close submissions')
  await act(async () => { confirm.click(); confirm.click() })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].path, base + '/grade-now')
  assert.deepEqual(writes[0].body, { revision: 7, confirm_close: true })
  assert.ok(writes[0].key)
  assert.deepEqual(reads.slice(5), [path, book, base + '/batch'])
})

test('a changed preview never closes an assignment', async t => {
  const { writes, data } = await setup(t)
  for (const mismatch of [{ received: 1 }, { eligible: 99 }, { delivery_id: id(9) }, { revision: 6 }, { will_close: false }]) {
    data[base + '/grade-preview'] = { ...preview, ...mismatch }
    await click('Grade Now')
    assert.match(text(), /count or delivery changed/i)
    assert.ok(!button('Confirm and close submissions'))
  }
  assert.equal(writes.length, 0)
})

test('details load evidence only on demand and validate the selected peer', async t => {
  const { reads, data } = await setup(t)
  data[book][0].risk = 'high'
  data[book][0].status = 'MEET_LECTURER'
  await click('Refresh gradebook')
  assert.ok(!reads.some(r => /source|pairs|viva/.test(r)))
  await click(link(0))
  assert.deepEqual(reads.slice(-3), [detail + '/source', detail + '/pairs', detail + '/viva'])
  assert.ok(button('Publish score').disabled)
  await change('select[aria-label="Compare with"]', '0')
  assert.equal(reads.at(-1), base + '/submissions/' + id(1002) + '/source')
  assert.ok(button('Publish score').disabled)
  await click(one('input[type=checkbox]'))
  assert.ok(!button('Publish score').disabled)
})

test('a revoked score cannot leak into the table or draft, and regrade is confirmed using its current revision', async t => {
  const revoked = { ...apiRow(1), final_score: 9.37, can_regrade: true }
  const { data, writes } = await setup(t, { custom: { [book]: [revoked, apiRow(2)] } })
  assert.doesNotMatch(text(), /9\.37/)
  await click(link(0))
  assert.ok(!button('Hold score'))
  await click('Regrade submission')
  await click('Cancel')
  assert.equal(writes.length, 0)
  data[detail + '/regrade'] = () => {
    data[book][0] = { ...revoked, revision: 2 }
    return { status: 'PENDING_REVIEW', revision: 2 }
  }
  await click('Regrade submission')
  await click('Confirm regrade')
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].body, { revision: 1 })
  assert.match(text(), /pending review/i)
  assert.doesNotMatch(text(), /9\.37/)
})

test('changing delivery clears the selected submission, filters and prior grade data', async t => {
  const { location, reads } = await setup(t)
  await change(status, 'PUBLISHED')
  await click(link(0))
  await change(menu(), id(9))
  assert.equal(location().search, '?class=' + room.id + '&delivery=' + id(9))
  assert.match(text(), /No submissions yet/)
  assert.doesNotMatch(text(), /Review ·/)
  assert.equal(reads.at(-1), '/deliveries/' + id(9) + '/gradebook')
})

function clock(t) {
  const set = window.setTimeout.bind(window)
  const clear = window.clearTimeout.bind(window)
  let next = 500
  const timers = new Map()
  t.mock.method(window, 'setTimeout', (callback, delay, ...args) => {
    if (delay !== 3000) return set(callback, delay, ...args)
    timers.set(++next, callback)
    return next
  })
  t.mock.method(window, 'clearTimeout', id => { if (!timers.delete(id)) clear(id) })
  return {
    count: () => timers.size,
    async tick() {
      assert.equal(timers.size, 1)
      const [[id, cb]] = timers
      timers.delete(id)
      await act(async () => { cb() })
    },
  }
}

test('a single poll uses the entire batch, pauses when hidden or offline and stops at a stable state', async t => {
  const timer = clock(t)
  const running = { ...apiRow(1), status: 'PROCESSING' }
  const { reads, data } = await setup(t, { frozen: true, custom: { [book]: [running, apiRow(2)] } })
  assert.equal(reads.length, 5)
  await change(status, 'PUBLISHED')
  await change(code, '00002')
  assert.equal(rows().length, 1)
  assert.equal(reads.length, 5)
  await timer.tick()
  assert.equal(reads.length, 7)
  for (const hidden of [true, false]) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    await act(async () => document.dispatchEvent(new window.Event('visibilitychange')))
    assert.equal(timer.count(), hidden ? 0 : 1)
  }
  delete document.hidden
  for (const online of [false, true]) {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: online })
    await act(async () => window.dispatchEvent(new window.Event(online ? 'online' : 'offline')))
    assert.equal(timer.count(), online ? 1 : 0)
  }
  delete navigator.onLine
  data[book] = [apiRow(1), apiRow(2)]
  await timer.tick()
  assert.equal(timer.count(), 0)
  assert.equal(one(status).value, 'PUBLISHED')
})

test('polling is serial and bounded to 20 follow-up reads', async t => {
  const timer = clock(t)
  const rows = [{ ...apiRow(1), status: 'GRADING' }]
  const { data, reads } = await setup(t, { frozen: true, custom: { [book]: rows } })
  const wait = Promise.withResolvers()
  data[book] = () => wait.promise
  await timer.tick()
  assert.equal(timer.count(), 0)
  data[book] = rows
  await act(async () => { wait.resolve(rows) })
  for (let i = 1; i < 20; i++) await timer.tick()
  assert.equal(timer.count(), 0)
  assert.equal(reads.filter(p => p === book).length, 21)
  assert.equal(reads.filter(p => p === base + '/batch').length, 21)
  assert.match(text(), /automatic updates paused/i)
})

test('job filters clear cursors and only request the current server page', async t => {
  const job = { job_id: id(3000), submission_id: id(1001), stage: 'JUDGE', language: 'cpp',
    state: 'SUCCEEDED', recovery_action: 'NONE', attempts: 1, max_attempts: 3, generation: 1 }
  const { reads } = await setup(t, { view: 'jobs', custom: {
    [jobs + '?limit=8']: { items: [job], next_cursor: 'page+A' },
    [jobs + '?cursor=page%2BA&limit=8']: { items: [job] },
    [jobs + '?stage=VIVA&limit=8']: { items: [] },
  } })
  assert.equal(reads.length, 4)
  await click('Next')
  assert.equal(reads.at(-1), jobs + '?cursor=page%2BA&limit=8')
  await change('select[aria-label="Stage"]', 'VIVA')
  assert.equal(reads.at(-1), jobs + '?stage=VIVA&limit=8')
  assert.equal(reads.length, 6)
  assert.match(text(), /No matching jobs/)
  assert.ok(!reads.includes(book))
})

test('invalid delivery never silently switches to another gradebook', async t => {
  const { reads } = await setup(t, { query: '?class=' + room.id + '&delivery=' + id(123) })
  assert.ok(!reads.includes(book))
  assert.match(text(), /Delivery no longer available/i)
  await change(menu(), delivery.id)
  assert.equal(reads.at(-1), book)
})

test('mismatched batch acknowledgements keep Grade Now locked until a deliberate refresh', async t => {
  const { reads, writes } = await setup(t, { custom: { [base + '/grade-now']: { ...batch, delivery_id: id(9) } } })
  await click('Grade Now')
  await click('Confirm and close submissions')
  assert.match(text(), /Update not confirmed/)
  assert.ok(button('Grade Now').matches(':disabled'))
  await click(link(0))
  await click(one('.review-back'))
  assert.match(text(), /Update not confirmed/)
  assert.ok(button('Grade Now').matches(':disabled'))
  await click('Refresh gradebook')
  assert.ok(!button('Grade Now').matches(':disabled'))
  assert.equal(reads.filter(p => p === book).length, 2)
  assert.equal(writes.length, 1)
})

for (const [name, confirm, path, response] of [
  ['Regrade submission', 'Confirm regrade', '/regrade', { status: 'PENDING_REVIEW', revision: 1 }],
  ['Hold score', 'Confirm hold', '/hold', { held: false, revision: 2 }],
  ['Publish score', 'Confirm publication', '/review', { status: 'REVOKED' }],
  ['Publish score', 'Confirm publication', '/review', { status: 'PUBLISHED', final_score: 4, ai_feedback: 'Sample' }],
]) {
  test(name + ' rejects a contradictory acknowledgement before notifying gradebook listeners ' + (response.status ?? ''), async t => {
    const { reads, writes } = await setup(t, { custom: {
      [book]: [{ ...apiRow(1), can_regrade: path === '/regrade' }, apiRow(2)],
      [detail + path]: response,
    } })
    await click(link(0))
    if (path === '/review') await change('select[aria-label="Compare with"]', '0')
    await click(name)
    await click(confirm)
    assert.equal(writes.length, 1)
    assert.match(text(), /Decision not confirmed/)
    assert.ok(button(name).matches(':disabled'))
    await click(one('.review-back'))
    await click(link(0))
    assert.match(text(), /Decision not confirmed/)
    assert.ok(button(name).matches(':disabled'))
    assert.equal(reads.filter(p => p === book).length, 1)
  })
}

test('Back through another delivery restores the original review filter and row', async t => {
  const second = '/deliveries/' + id(9) + '/gradebook'
  const { back } = await setup(t, { custom: { [second]: [apiRow(2)] } })
  await change(status, 'PENDING_REVIEW')
  await click('Next submission page')
  await click(link(2))
  await change(menu(), id(9))
  assert.equal(one(status).value, '')
  await change(status, 'PUBLISHED')
  await back()
  await click(one('a[href$="' + entry + '"]'))
  assert.equal(one(status).value, 'PENDING_REVIEW')
  assert.ok(document.activeElement === link(2))
  assert.match(rows()[2].textContent, /00045/)
})

test('visibility changes never renew the automatic polling budget', async t => {
  const timer = clock(t)
  const { reads } = await setup(t, { frozen: true, custom: { [book]: [{ ...apiRow(1), status: 'GRADING' }] } })
  t.after(() => { delete document.hidden })
  for (let i = 0; i < 19; i++) await timer.tick()
  for (const hidden of [true, false, true, false]) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    await act(async () => document.dispatchEvent(new window.Event('visibilitychange')))
  }
  if (timer.count()) await timer.tick()
  assert.equal(reads.filter(p => p === book).length, 21)
  assert.equal(timer.count(), 0)
  assert.match(text(), /automatic updates paused/i)
})

test('a late gradebook response cannot replace the next delivery or restart its polling', async t => {
  const timer = clock(t)
  const wait = Promise.withResolvers()
  const { data, signals } = await setup(t, { frozen: true, custom: { [book]: [{ ...apiRow(1), status: 'GRADING' }] } })
  data[book] = () => wait.promise
  await timer.tick()
  const pending = signals.at(-2)
  await change(menu(), id(9))
  await act(async () => wait.resolve([apiRow(2)]))
  assert.ok(pending.aborted)
  assert.match(text(), /No submissions yet/)
  assert.equal(timer.count(), 0)
})

test('Retry on a failed jobs page uses the same cursor, never the first page', async t => {
  const next = jobs + '?cursor=page%2BA&limit=8'
  const { reads, data } = await setup(t, { view: 'jobs', custom: {
    [jobs + '?limit=8']: { items: [], next_cursor: 'page+A' },
    [next]: new Response(null, { status: 503 }),
  } })
  await click('Next')
  assert.match(text(), /Jobs unavailable/)
  data[next] = { items: [] }
  await click('Retry')
  assert.deepEqual(reads.slice(-2), [next, next])
  assert.match(text(), /Page 2/)
  assert.ok(!button('Clear filters'))
})

for (const query of ['?class=' + room.id + '&submission=' + id(1001), '?delivery=' + delivery.id + '&submission=' + id(1001)]) {
  test('incomplete review links require an explicit selection ' + query.slice(1, 6), async t => {
    const { reads } = await setup(t, { query })
    assert.ok(!reads.includes(book))
    assert.ok(!button('Grade Now'))
    assert.match(text(), /incomplete/i)
  })
}

async function resumeTab() {
  for (const hidden of [true, false]) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    await act(async () => document.dispatchEvent(new window.Event('visibilitychange')))
  }
  delete document.hidden
}

test('confirmation closes and explains when tab resume changes the full submission count', async t => {
  const { data, writes } = await setup(t)
  await click('Grade Now')
  data[book] = data[book].slice(1)
  await resumeTab()
  await click('Confirm and close submissions')
  assert.equal(writes.length, 0)
  assert.ok(!dialog())
  assert.match(text(), /count or delivery changed/i)
})

test('when the final poll is interrupted by tab suspension the pause is still visible', async t => {
  const timer = clock(t)
  const running = [{ ...apiRow(1), status: 'PROCESSING' }]
  const { reads, data } = await setup(t, { frozen: true, custom: { [book]: running } })
  for (let i = 0; i < 19; i++) await timer.tick()
  const wait = Promise.withResolvers()
  data[book] = () => wait.promise
  await timer.tick()
  await resumeTab()
  await act(async () => wait.resolve(running))
  assert.equal(reads.filter(p => p === book).length, 21)
  assert.equal(timer.count(), 0)
  assert.match(text(), /automatic updates paused/i)
})

test('a different accepted count after Grade Now requires verification of the server batch', async t => {
  const { writes } = await setup(t, { custom: { [base + '/grade-now']: { ...batch, accepted_count: 101 } } })
  await click('Grade Now')
  await click('Confirm and close submissions')
  assert.equal(writes.length, 1)
  assert.match(text(), /Update not confirmed/)
  assert.ok(button('Grade Now').matches(':disabled'))
})

test('duplicate submission IDs cannot be counted twice or open the wrong review', async t => {
  await setup(t, { custom: { [book]: [apiRow(1), { ...apiRow(2), submission_id: id(1001) }] } })
  assert.match(text(), /Gradebook unavailable/)
  assert.ok(!button('Grade Now'))
  assert.equal(rows().length, 0)
})

test('a slow job page cannot overwrite a newer filter or a different delivery', async t => {
  const page = Promise.withResolvers()
  const filter = Promise.withResolvers()
  const { reads, signals } = await setup(t, { view: 'jobs', custom: {
    [jobs + '?limit=8']: { items: [], next_cursor: 'page+A' },
    [jobs + '?cursor=page%2BA&limit=8']: () => page.promise,
    [jobs + '?stage=VIVA&limit=8']: () => filter.promise,
    ['/deliveries/' + id(9) + '/jobs?limit=8']: { items: [] },
  } })
  await click('Next')
  const oldPage = signals.at(-1)
  await change('select[aria-label="Stage"]', 'VIVA')
  const oldFilter = signals.at(-1)
  await change(menu(), id(9))
  await act(async () => {
    page.resolve({ items: [], next_cursor: 'stale' })
    filter.resolve({ items: [], next_cursor: 'stale' })
  })
  assert.equal(reads.at(-1), '/deliveries/' + id(9) + '/jobs?limit=8')
  assert.ok(oldPage.aborted && oldFilter.aborted)
  assert.equal(one('select[aria-label="Stage"]').value, '')
  assert.ok(!button('Next'))
  assert.match(text(), /No jobs yet/)
})

test('a late preview is discarded if the lecturer switches deliveries', async t => {
  const wait = Promise.withResolvers()
  const { signals, writes } = await setup(t, { custom: { [base + '/grade-preview']: () => wait.promise } })
  await click('Grade Now')
  const old = signals.at(-1)
  await change(menu(), id(9))
  await act(async () => wait.resolve(preview))
  assert.ok(old.aborted)
  assert.ok(!dialog())
  assert.equal(writes.length, 0)
})
