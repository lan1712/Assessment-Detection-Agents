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
async function inspectPair() {
  await click(one('[data-compare="0"]'))
  assert.ok(one('#matched-code'))
  await click(one('a.review-back'))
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
    return h(Workspace, { api, deliveries: false, evidence: location.pathname.endsWith('/similarity-viva'), jobs: view === 'jobs' })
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
  await inspectPair()
  assert.equal(reads.at(-1), base + '/submissions/' + id(1002) + '/source')
  assert.ok(button('Publish score').disabled)
  await click('Go to Viva')
  await click(one('input[type=checkbox]'))
  await click('Confirm Viva')
  await click(one('dialog [data-viva-confirm]'))
  assert.equal(one('dialog'), null)
  await click(one('a.review-back'))
  assert.equal(reads.filter(r => r === detail + '/viva').length, 1)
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

const batchPath = base + '/batch'
const readFailure = status => Response.json({ code: status === 404 ? 'NOT_FOUND' : 'FORBIDDEN' }, { status })
const unverifiedTitle = 'Unable to verify the grading batch'

for (const state of ['GRADING', 'COMPLETED']) {
  test('R4 ' + state + ' batch 404 stops polling and retries the same delivery once', async t => {
    const timer = clock(t)
    const { data, reads, writes, location } = await setup(t, { custom: {
      [path]: [{ ...delivery, status: state }, { ...delivery, id: id(9) }],
      [batchPath]: () => readFailure(404),
    } })
    const count = key => reads.filter(p => p === key).length
    assert.equal(one('[role="alert"] h2').textContent, unverifiedTitle)
    assert.equal(one('.gb-progress, progress, .submission-list'), null)
    assert.doesNotMatch(text(), /0 jobs|0 accepted|No jobs yet/i)
    assert.equal(timer.count(), 0)
    assert.deepEqual([count(book), count(batchPath), count(jobs)], [1, 1, 0])
    const pending = Promise.withResolvers()
    data[batchPath] = () => pending.promise
    await click('Reload')
    assert.equal(button('Reload'), undefined)
    assert.equal(one('.submission-list, .gb-progress'), null)
    assert.equal(timer.count(), 0)
    await act(async () => pending.resolve({ batch, status: 'COMPLETED', published: 100, blocked: 0 }))
    assert.ok(one('.gb-progress'))
    assert.equal(location().search, entry)
    assert.deepEqual([count(book), count(batchPath), count(path), count(jobs)], [2, 2, 1, 0])
    assert.equal(timer.count(), 0)
    assert.equal(writes.length, 0)
  })
}

for (const [url, status, expected] of [
  [book, 404, /This item is no longer available/],
  [batchPath, 403, /do not have permission/],
  [batchPath, 401, /session has expired/],
]) {
  test('R4 preserves the original error for ' + url.split('/').pop() + ' ' + status, async t => {
    const { writes } = await setup(t, { frozen: true, custom: { [url]: () => readFailure(status) } })
    assert.equal(one('[role="alert"] h2').textContent, 'Gradebook unavailable')
    assert.match(text(), expected)
    assert.ok(button('Try again'))
    assert.equal(writes.length, 0)
  })
}

test('R4 batch 404 during polling closes the decision and resumes only after a verified reload', async t => {
  const timer = clock(t)
  const running = { ...apiRow(3), status: 'PROCESSING' }
  const { data, reads, writes, location } = await openPublication(t, {
    custom: { [book]: [apiRow(1), apiRow(2), running] },
  })
  const query = location().search
  const submit = button(confirmPublish)
  const progress = data[batchPath]
  data[batchPath] = () => readFailure(404)
  await timer.tick()
  assert.equal(one('[role="alert"] h2').textContent, unverifiedTitle)
  assert.equal(timer.count(), 0)
  assert.ok(!dialog() && !submit.isConnected && !button('Publish score'))
  await act(async () => submit.click())
  data[batchPath] = progress
  await click('Reload')
  assert.equal(location().search, query)
  assert.ok(!dialog() && button('Publish score').disabled)
  assert.equal(timer.count(), 1)
  data[book] = [apiRow(1), apiRow(2)]
  await timer.tick()
  assert.equal(timer.count(), 0)
  assert.equal(reads.filter(p => p === book).length, 4)
  assert.equal(reads.filter(p => p === batchPath).length, 4)
  assert.equal(writes.length, 0)
})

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
    if (path === '/review') await inspectPair()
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

const confirmGrade = 'Confirm and close submissions'
const confirmPublish = 'Confirm publication'
async function online(value) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value })
  await act(async () => window.dispatchEvent(new window.Event(value ? 'online' : 'offline')))
}
async function openPublication(t, options = {}) {
  const result = await setup(t, { frozen: true, ...options })
  await click(link(0))
  await inspectPair()
  await click('Publish score')
  assert.ok(button(confirmPublish))
  return result
}

const publishedRow = { ...apiRow(1), revision: 2, status: 'PUBLISHED', publication_method: 'KEEP', final_score: 7 }
const publication = { status: 'PUBLISHED', final_score: 7, ai_feedback: 'Sample' }
const hasReceipt = message => all('[role="status"]').some(p => p.textContent.trim() === message)

async function publishFirst(t) {
  const result = await openPublication(t, { size: 2 })
  result.data[detail + '/review'] = publication
  result.data[book] = [publishedRow, apiRow(2)]
  await click(confirmPublish)
  assert.ok(hasReceipt('Score published.'))
  return result
}

test('publish waits for the matching readback, survives an unrelated change and disappears on revoke', async t => {
  const { data, reads, writes } = await openPublication(t, { size: 2 })
  const start = reads.length
  const pending = Promise.withResolvers()
  data[detail + '/review'] = publication
  data[book] = () => pending.promise
  await click(confirmPublish)
  assert.ok(!hasReceipt('Score published.'))
  assert.deepEqual(reads.slice(start), [book, base + '/batch'])
  await act(async () => pending.resolve([publishedRow, apiRow(2)]))
  assert.ok(hasReceipt('Score published.'))
  data[book] = [{ ...apiRow(2), revision: 3 }, publishedRow]
  const before = reads.length
  await resumeTab()
  assert.ok(hasReceipt('Score published.'))
  assert.deepEqual(reads.slice(before), [book, base + '/batch'])
  data[book] = [{ ...apiRow(1), revision: 3, can_regrade: true }, apiRow(2)]
  await resumeTab()
  assert.ok(button('Publish score'))
  assert.ok(!text().includes('Score published.'))
  assert.equal(writes.length, 1)
})

for (const [reason, patch] of [
  ['a later revision at the same score', { revision: 3 }],
  ['another score', { final_score: 8 }],
  ['a different decision', { publication_method: 'ADJUST' }],
  ['a different student', { student_id: id(9001) }],
  ['a missing submission', null],
]) {
  test('a publication receipt expires permanently after ' + reason, async t => {
    const { data, writes } = await publishFirst(t)
    data[book] = patch ? [{ ...publishedRow, ...patch }, apiRow(2)] : [apiRow(2)]
    await resumeTab()
    assert.ok(!text().includes('Score published.'))
    data[book] = [publishedRow, apiRow(2)]
    await resumeTab()
    assert.ok(!text().includes('Score published.'))
    assert.equal(writes.length, 1)
  })
}

test('another session releasing a hold removes its receipt during normal polling', async t => {
  const timer = clock(t)
  const running = { ...apiRow(3), status: 'PROCESSING' }
  const { data, writes } = await setup(t, { frozen: true, size: 2 })
  await click(link(0))
  await click('Hold score')
  data[detail + '/hold'] = { held: true, revision: 2 }
  data[book] = [{ ...apiRow(1), revision: 2, held: true, status: 'HELD' }, running]
  await click('Confirm hold')
  assert.ok(hasReceipt('Score held.'))
  const receipt = all('[role="status"]').find(node => node.textContent === 'Score held.')
  const current = data[book]
  const slow = Promise.withResolvers()
  data[book] = () => slow.promise
  await timer.tick()
  assert.ok(receipt.isConnected, 'routine polling should not remove and re-announce a matching receipt')
  assert.ok(button('Release hold').matches(':disabled'))
  await act(async () => slow.resolve(current))
  assert.ok(receipt.isConnected)
  data[book] = [{ ...apiRow(1), revision: 3 }, apiRow(2)]
  await timer.tick()
  assert.ok(button('Hold score'))
  assert.ok(!text().includes('Score held.'))
  assert.equal(writes.length, 1)
})

test('the hold release receipt expires if the score is held again while offline', async t => {
  t.after(() => { delete navigator.onLine })
  const held = { ...apiRow(1), held: true, status: 'HELD' }
  const { data, writes } = await setup(t, { frozen: true, custom: { [book]: [held, apiRow(2)] } })
  await click(link(0))
  await click('Release hold')
  data[detail + '/hold'] = { held: false, revision: 2 }
  data[book] = [{ ...apiRow(1), revision: 2 }, apiRow(2)]
  await click('Confirm release')
  assert.ok(hasReceipt('Hold released.'))
  await online(false)
  assert.ok(!hasReceipt('Hold released.'))
  data[book] = [{ ...held, revision: 3 }, apiRow(2)]
  await online(true)
  assert.ok(button('Release hold'))
  assert.ok(!text().includes('Hold released.'))
  assert.equal(writes.length, 1)
})

test('a failed readback cannot report success, including after retry', async t => {
  const { data, writes } = await openPublication(t, { size: 2 })
  data[detail + '/review'] = publication
  data[book] = Response.json({ code: 'UNAVAILABLE' }, { status: 503 })
  await click(confirmPublish)
  assert.match(text(), /Gradebook unavailable/)
  assert.ok(!text().includes('Score published.'))
  data[book] = [publishedRow, apiRow(2)]
  await click('Try again')
  assert.ok(!text().includes('Score published.'))
  assert.ok(button('Edit published score'))
  assert.equal(writes.length, 1)
})

test('leaving the review ends the receipt even when the lecturer opens the same row again', async t => {
  const { writes } = await publishFirst(t)
  await click(one('.review-back'))
  assert.ok(!text().includes('Score published.'))
  await click(link(0))
  assert.ok(button('Edit published score'))
  assert.ok(!text().includes('Score published.'))
  assert.equal(writes.length, 1)
})

test('a second decision clears the previous success even on a 409', async t => {
  const { data, writes } = await publishFirst(t)
  await click('Revoke score')
  await change('textarea', 'Synthetic reason')
  await click('Confirm revocation')
  data[detail + '/review'] = Response.json({ code: 'STALE_PREVIEW' }, { status: 409 })
  await click('Revoke now')
  assert.match(text(), /Review blocked or changed/)
  assert.ok(!text().includes('Score published.'))
  assert.equal(writes.length, 2)
})

test('a correction receipt is replaced by revocation and expires after another pending revision', async t => {
  const { data, writes } = await publishFirst(t)
  await inspectPair()
  await click('Edit published score')
  await change('input[inputmode="decimal"]', '8.25')
  await change('textarea', 'Synthetic correction')
  await click('Publish correction')
  data[detail + '/review'] = { ...publication, final_score: 8.25 }
  data[book] = [{ ...publishedRow, revision: 3, publication_method: 'ADJUST', final_score: 8.25 }, apiRow(2)]
  await click(confirmPublish)
  assert.ok(!hasReceipt('Score published.'))
  assert.ok(hasReceipt('Published score updated.'))
  await click('Revoke score')
  await change('textarea', 'Synthetic withdrawal')
  await click('Confirm revocation')
  data[detail + '/review'] = { status: 'REVOKED' }
  data[book] = [{ ...apiRow(1), revision: 4, can_regrade: true }, apiRow(2)]
  await click('Revoke now')
  assert.ok(!hasReceipt('Published score updated.'))
  assert.ok(hasReceipt('Score revoked. Returned to pending review.'))
  data[book] = [{ ...apiRow(1), revision: 5, can_regrade: true }, apiRow(2)]
  await resumeTab()
  assert.ok(!text().includes('Score revoked.'))
  assert.equal(writes.length, 3)
})

test('a regrade receipt uses the acknowledged revision and expires on publication', async t => {
  const revoked = { ...apiRow(1), can_regrade: true }
  const { data, writes } = await setup(t, { frozen: true, custom: { [book]: [revoked, apiRow(2)] } })
  await click(link(0))
  await click('Regrade submission')
  data[detail + '/regrade'] = { status: 'PENDING_REVIEW', revision: 2 }
  data[book] = [{ ...revoked, revision: 2 }, apiRow(2)]
  await click('Confirm regrade')
  assert.ok(hasReceipt('Regraded. The score is pending review.'))
  data[book] = [{ ...publishedRow, revision: 3 }, apiRow(2)]
  await resumeTab()
  assert.ok(!text().includes('Regraded.'))
  assert.equal(writes.length, 1)
})

test('a slow POST can still confirm its own write after the resumed gradebook has already caught up', async t => {
  const { data, writes } = await openPublication(t, { size: 2 })
  const delayed = Promise.withResolvers()
  data[detail + '/review'] = () => delayed.promise
  await click(confirmPublish)
  data[book] = [publishedRow, apiRow(2)]
  await resumeTab()
  assert.ok(button('Edit published score'))
  assert.ok(!hasReceipt('Score published.'))
  await act(async () => delayed.resolve(publication))
  assert.ok(hasReceipt('Score published.'))
  assert.equal(writes.length, 1)
})

test('a late POST cannot restore a receipt in another visit to the same submission', async t => {
  const { data, writes } = await openPublication(t, { size: 2 })
  const delayed = Promise.withResolvers()
  data[detail + '/review'] = () => delayed.promise
  await click(confirmPublish)
  data[book] = [publishedRow, apiRow(2)]
  await resumeTab()
  await click(one('.review-back'))
  await click(link(0))
  await act(async () => delayed.resolve(publication))
  assert.ok(button('Edit published score'))
  assert.ok(!hasReceipt('Score published.'))
  assert.equal(writes.length, 1)
})

test('a concurrent update before the very first readback cannot inherit a publication receipt', async t => {
  const { data, writes } = await openPublication(t, { size: 2 })
  data[detail + '/review'] = publication
  data[book] = [{ ...publishedRow, revision: 3 }, apiRow(2)]
  await click(confirmPublish)
  assert.ok(button('Edit published score'))
  assert.ok(!text().includes('Score published.'))
  assert.equal(writes.length, 1)
})

test('Grade Now waits for the resumed roster and a matching preview before accepting one deliberate confirmation', async t => {
  const { data, writes, reads } = await setup(t)
  await click('Grade Now')
  const list = data[book]
  const resumed = Promise.withResolvers()
  const checked = Promise.withResolvers()
  data[book] = () => resumed.promise
  data[base + '/grade-preview'] = () => checked.promise
  await resumeTab()
  assert.ok(button(confirmGrade).matches(':disabled'))
  assert.ok(!button('Cancel').matches(':disabled'))
  assert.match(dialog().textContent, /checking|refreshing/i)
  await act(async () => button(confirmGrade).click())
  assert.equal(writes.length, 0)
  await act(async () => resumed.resolve(list))
  assert.ok(button(confirmGrade).matches(':disabled'))
  assert.equal(reads.filter(p => p.endsWith('/grade-preview')).length, 2)
  await act(async () => checked.resolve(preview))
  assert.equal(writes.length, 0)
  data[book] = list
  data[path][0].status = 'GRADING'
  const submit = button(confirmGrade)
  assert.ok(!submit.matches(':disabled'))
  await act(async () => { submit.click(); submit.click() })
  assert.equal(writes.length, 1)
})

test('Grade Now accepts reordered rows but rejects a different submission at the same count', async t => {
  const { data, reads, writes } = await setup(t, { size: 2, custom: {
    [base + '/grade-preview']: { ...preview, received: 2 },
  } })
  await click('Grade Now')
  data[book] = [apiRow(2), apiRow(1)]
  await resumeTab()
  assert.ok(!button(confirmGrade).matches(':disabled'))
  assert.equal(reads.filter(p => p.endsWith('/grade-preview')).length, 2)
  data[book] = [apiRow(2), apiRow(3)]
  await resumeTab()
  assert.ok(!dialog())
  assert.match(text(), /delivery changed/i)
  assert.equal(reads.filter(p => p.endsWith('/grade-preview')).length, 2)
  assert.equal(writes.length, 0)
})

test('the same submission count cannot keep an old schedule revision open on resume', async t => {
  const { data, writes } = await setup(t)
  await click('Grade Now')
  data[base + '/grade-preview'] = { ...preview, revision: 8 }
  await resumeTab()
  assert.ok(!dialog())
  assert.match(text(), /count or delivery changed/i)
  assert.equal(writes.length, 0)
})

test('Cancel remains usable while offline and reconnecting does not reopen or refetch a cancelled preview', async t => {
  t.after(() => { delete navigator.onLine })
  const { reads, writes } = await setup(t)
  await click('Grade Now')
  await online(false)
  assert.ok(button(confirmGrade).matches(':disabled'))
  assert.match(dialog().textContent, /offline/i)
  await click('Cancel')
  assert.ok(button('Grade Now').matches(':disabled'))
  await online(true)
  assert.ok(!button('Grade Now').matches(':disabled'))
  assert.equal(reads.filter(p => p.endsWith('/grade-preview')).length, 1)
  assert.equal(writes.length, 0)
})

test('a preview started before going offline cannot open on top of the new board', async t => {
  t.after(() => { delete navigator.onLine })
  const pending = Promise.withResolvers()
  const { writes, signals } = await setup(t, { custom: { [base + '/grade-preview']: () => pending.promise } })
  await click('Grade Now')
  const old = signals.at(-1)
  await online(false)
  await online(true)
  await act(async () => pending.resolve(preview))
  assert.ok(old.aborted)
  assert.ok(!dialog())
  assert.equal(writes.length, 0)
})

test('publication remains blocked offline and until both reads finish, then requires a new click', async t => {
  t.after(() => { delete navigator.onLine })
  const { data, writes, reads } = await openPublication(t)
  const start = reads.length
  const progress = data[base + '/batch']
  const delayed = Promise.withResolvers()
  data[base + '/batch'] = () => delayed.promise
  await online(false)
  assert.match(dialog().textContent, /offline/i)
  assert.ok(button(confirmPublish).matches(':disabled'))
  assert.ok(!button('Cancel').matches(':disabled'))
  await act(async () => button(confirmPublish).click())
  await online(true)
  assert.ok(button(confirmPublish).matches(':disabled'))
  await act(async () => button(confirmPublish).click())
  assert.deepEqual(reads.slice(start), [book, base + '/batch'])
  await act(async () => delayed.resolve(progress))
  assert.equal(writes.length, 0)
  const submit = button(confirmPublish)
  assert.ok(!submit.matches(':disabled'))
  data[detail + '/review'] = { status: 'PUBLISHED', final_score: 7, ai_feedback: 'Sample' }
  await act(async () => { submit.click(); submit.click() })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].body.revision, 1)
})

test('a new review revision dismisses the stale publication with an explanation, without sending it', async t => {
  const { data, writes } = await openPublication(t)
  const pending = Promise.withResolvers()
  data[book] = () => pending.promise
  await resumeTab()
  assert.ok(button(confirmPublish).matches(':disabled'))
  await act(async () => pending.resolve([{ ...apiRow(1), revision: 2, status: 'HELD', held: true }, apiRow(2)]))
  assert.ok(!dialog())
  assert.match(text(), /submission (has )?changed/i)
  assert.ok(button('Release hold'))
  assert.equal(writes.length, 0)
})

test('a failed refresh cannot publish or silently retry the previous confirmation', async t => {
  const { data, writes } = await openPublication(t)
  const current = data[book]
  const pending = Promise.withResolvers()
  data[book] = () => pending.promise
  await resumeTab()
  assert.ok(button(confirmPublish).matches(':disabled'))
  await act(async () => pending.resolve(Response.json({ code: 'UNAVAILABLE' }, { status: 503 })))
  assert.match(text(), /Gradebook unavailable/)
  assert.ok(!dialog())
  data[book] = current
  await click('Try again')
  assert.ok(!dialog())
  assert.equal(writes.length, 0)
})

test('a live offline check prevents both writes even before React receives the offline event', async t => {
  t.after(() => { delete navigator.onLine })
  const { writes } = await setup(t)
  await click('Grade Now')
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  await click(confirmGrade)
  assert.equal(writes.length, 0)
  delete navigator.onLine
  await click('Cancel')
  await click(link(0))
  await inspectPair()
  await click('Publish score')
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  await click(confirmPublish)
  assert.equal(writes.length, 0)
})

test('the first grade preview locks schedule edits, and a cancelled recheck cannot reopen it', async t => {
  const pending = Promise.withResolvers()
  const { data, writes, signals } = await setup(t, { custom: { [base + '/grade-preview']: () => pending.promise } })
  await click('Grade Now')
  assert.ok(one('input[type=datetime-local]').matches(':disabled'))
  assert.ok(one('select[aria-label="Grading mode"]').matches(':disabled'))
  assert.ok(button('Grade Now').matches(':disabled'))
  await act(async () => pending.resolve(preview))
  const next = Promise.withResolvers()
  data[base + '/grade-preview'] = () => next.promise
  await resumeTab()
  const signal = signals.at(-1)
  await click('Cancel')
  await act(async () => next.resolve(preview))
  assert.ok(signal.aborted)
  assert.ok(!dialog())
  assert.equal(writes.length, 0)
})

test('failed preview revalidation dismisses the old dialog and allows a fresh manual preview', async t => {
  const { data, writes } = await setup(t)
  await click('Grade Now')
  data[base + '/grade-preview'] = Response.json({ code: 'UNAVAILABLE' }, { status: 503 })
  await resumeTab()
  assert.ok(!dialog())
  assert.match(text(), /unavailable|try again/i)
  assert.equal(writes.length, 0)
  data[base + '/grade-preview'] = preview
  await click('Grade Now')
  assert.ok(!button(confirmGrade).matches(':disabled'))
})

test('a different student cannot inherit a confirmation even if the revision is unchanged', async t => {
  const { data, writes } = await openPublication(t)
  data[book] = [{ ...apiRow(1), student_code: '00007', student_id: id(2007) }, apiRow(2)]
  await resumeTab()
  assert.ok(!dialog())
  assert.match(text(), /submission (has )?changed/i)
  assert.equal(writes.length, 0)
})

test('only the latest verification after two interruptions can unlock a hold', async t => {
  t.after(() => { delete navigator.onLine })
  const { data, writes, reads, signals } = await setup(t)
  await click(link(0))
  await click('Hold score')
  const current = data[book]
  const first = Promise.withResolvers()
  const last = Promise.withResolvers()
  data[book] = () => first.promise
  await resumeTab()
  const signal = signals.at(-1)
  await online(false)
  assert.ok(signal.aborted)
  data[book] = () => last.promise
  await online(true)
  await act(async () => first.resolve(current))
  assert.ok(button('Confirm hold').matches(':disabled'))
  await act(async () => last.resolve(current))
  assert.ok(!button('Confirm hold').matches(':disabled'))
  assert.equal(reads.filter(p => p === book).length, 3)
  assert.equal(writes.length, 0)
})

test('a 409 after a lost race keeps publication locked across resume until manual refresh', async t => {
  const { data, writes } = await openPublication(t)
  data[detail + '/review'] = Response.json({ code: 'STALE_PREVIEW' }, { status: 409 })
  await click(confirmPublish)
  assert.match(text(), /Review blocked or changed/)
  await resumeTab()
  assert.ok(button('Publish score').matches(':disabled'))
  assert.equal(writes.length, 1)
})

test('interrupted initial reads stop showing loading at the limit and allow a manual retry', async t => {
  const pending = Promise.withResolvers()
  const { reads, data, writes } = await setup(t, { custom: { [book]: () => pending.promise } })
  for (let i = 0; i < 21; i++) await resumeTab()
  assert.equal(reads.filter(p => p === book).length, 21)
  assert.doesNotMatch(text(), /Loading submissions/)
  assert.match(text(), /automatic updates paused/i)
  data[book] = [apiRow(1)]
  await click('Try again')
  assert.equal(reads.filter(p => p === book).length, 22)
  assert.ok(!button('Grade Now').matches(':disabled'))
  await act(async () => pending.resolve([]))
  assert.equal(rows().length, 1)
  assert.equal(writes.length, 0)
})

test('an exhausted refresh budget cannot release an old confirmation', async t => {
  const { reads, writes } = await setup(t, { size: 1, custom: { [base + '/grade-preview']: { ...preview, received: 1 } } })
  for (let i = 0; i < 20; i++) await resumeTab()
  await click('Grade Now')
  await resumeTab()
  assert.ok(button(confirmGrade).matches(':disabled'))
  assert.match(dialog().textContent, /Refresh the gradebook/i)
  await click('Cancel')
  assert.equal(reads.filter(p => p === book).length, 21)
  await click('Refresh gradebook')
  assert.ok(!button('Grade Now').matches(':disabled'))
  assert.equal(writes.length, 0)
})

test('losing the comparison on refresh removes an invalid confirmation and shows the evidence error', async t => {
  const { data, writes } = await openPublication(t)
  data[book] = [apiRow(1)]
  await resumeTab()
  assert.ok(!dialog())
  assert.ok(button('Publish score').matches(':disabled'))
  assert.match(text(), /similarity evidence|comparison/i)
  assert.equal(writes.length, 0)
})

test('confirmation closes and explains when tab resume changes the full submission count', async t => {
  const { data, writes } = await setup(t)
  await click('Grade Now')
  data[book] = data[book].slice(1)
  const stale = button(confirmGrade)
  await resumeTab()
  assert.ok(!dialog(), 'close immediately when the new count arrives')
  await act(async () => stale.click())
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

test('gradebook separates maximum from actions and filters without reading evidence', async t => {
  const { reads } = await setup(t)
  const before = reads.length
  assert.match(one('.submission-list thead').textContent, /Max observed similarity/i)
  assert.equal(link(0).textContent.trim(), 'Review')
  await click(one('[data-filter="PUBLISHED"]'))
  assert.equal(rows().length, 20)
  assert.equal(one(status).value, 'PUBLISHED')
  assert.equal(reads.length, before)
})

test('evidence tabs isolate searches, never offer batch grading and open Viva on demand', async t => {
  const { reads } = await setup(t, { view: 'similarity-viva', custom: {
    [book]: [{ ...apiRow(1), risk: 'high', status: 'MEET_LECTURER' }, apiRow(2)]
  } })
  assert.ok(!button('Grade Now'))
  await change(code, '00002')
  await click(one('[data-view="viva"]'))
  assert.equal(rows().length, 1)
  assert.ok(!reads.some(r => r.endsWith('/pairs')))
  await click(link(0))
  assert.match(text(), /Sample question/)
  assert.ok(!one('.v2-question details').open)
  assert.ok(!button('Publish score'))
  await click('Open in Gradebook')
  assert.ok(button('Publish score').disabled)
  assert.equal(reads.filter(r => r.endsWith('/pairs')).length, 1)
})

test('browser Back closes a pending decision and preserves unsent feedback across Compare', async t => {
  const { back, writes, reads } = await setup(t, { view: 'similarity-viva' })
  await click(link(0))
  await click(one('[data-compare="0"]'))
  assert.ok(one('a[data-peer-grade]')?.href.endsWith('submission=' + id(1002)))
  await click('Open in Gradebook')
  await change('textarea', 'Synthetic feedback')
  await click('Publish score')
  assert.ok(dialog())
  await back()
  assert.ok(!dialog())
  assert.ok(one('#peer-code'))
  await click('Open in Gradebook')
  assert.equal(one('textarea').value, 'Synthetic feedback')
  assert.equal(reads.filter(r => r.endsWith('/source')).length, 2)
  assert.equal(writes.length, 0)
})

test('pair search, threshold, and revisiting a peer reuse scoped evidence', async t => {
  const third = base + '/submissions/' + id(1003) + '/source'
  const { reads, back } = await setup(t, { view: 'similarity-viva', custom: {
    [third]: source,
    [detail + '/pairs']: { availability: 'AVAILABLE', pairs: [pair, { ...pair, right_id: id(1003), percent: 81 }] }
  } })
  await click(link(0))
  await change('.gb-tools select', '80')
  assert.equal(all('[data-compare]').length, 1)
  await click(one('[data-compare="1"]'))
  await back()
  await change('.gb-tools select', '0')
  await click(one('[data-compare="0"]'))
  await back()
  await click(one('[data-compare="1"]'))
  await click('Next pair')
  assert.match(one('.gb-heading').textContent, /00002/)
  await back()
  assert.equal(one('.gb-tools select').value, '0')
  assert.equal(reads.filter(r => r === third).length, 1)
  assert.equal(reads.filter(r => r.endsWith('/pairs')).length, 1)
})

test('Dashboard Viva queue matches the gradebook status and excludes held submissions with high risk', async t => {
  const { reads, back } = await setup(t, { view: 'similarity-viva', query: entry + '&queue=viva', custom: {
    [book]: [{ ...apiRow(1), status: 'MEET_LECTURER', risk: 'high' },
      { ...apiRow(2), status: 'HELD', risk: 'high', held: true, final_score: undefined, publication_method: undefined }]
  } })
  assert.equal(one('[data-view=viva]').getAttribute('aria-pressed'), 'true')
  assert.equal(rows().length, 1)
  assert.equal(reads.filter(s => s.endsWith('/pairs')).length, 0)
  await click(link(0))
  assert.ok(one('.v2-question'))
  await back()
  assert.equal(one('[data-view=viva]').getAttribute('aria-pressed'), 'true')
  await click(one('[data-view=pairs]'))
  assert.equal(rows().length, 2)
  assert.equal(reads.filter(s => s === book).length, 1)
})

test('Dashboard opens the pending queue and restores the chosen filter after review', async t => {
  const { back, reads } = await setup(t, { query: entry + '&queue=review', size: 4 })
  assert.equal(one(status).value, 'PENDING_REVIEW')
  assert.equal(rows().length, 2)
  await click(one('[data-filter=PUBLISHED]'))
  await click(link(0))
  await back()
  assert.equal(one(status).value, 'PUBLISHED')
  assert.equal(reads.filter(s => s === book).length, 1)
})

test('v2 navigation keeps the scope across assessment screens without copying review details', async () => {
  const { WorkspaceNavigation } = await vite.ssrLoadModule('/src/layouts/WorkspaceNavigation.tsx')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const links = ['/lecturer/deliveries', '/lecturer/gradebook', '/lecturer/similarity-viva', '/lecturer/assignments']
  function paths(from) {
    const html = renderToStaticMarkup(h(MemoryRouter, { initialEntries: [from] },
      h(WorkspaceNavigation, { close() {}, groups: [{ label: 'Assessment', items: links.map(to => ({ to, label: to })) }] })))
    return [...JSDOM.fragment(html).querySelectorAll('a')].map(a => a.getAttribute('href'))
  }
  assert.deepEqual(paths(links[1] + entry + '&submission=' + id(1001) + '#compare'),
    [links[0] + '?class=' + room.id, links[1] + entry, links[2] + entry, links[3]])
  assert.equal(paths(links[2] + entry)[1], links[1] + entry)
  assert.equal(paths(links[0] + '?class=' + room.id)[1], links[1] + '?class=' + room.id)
  assert.deepEqual(paths(links[2] + '?class=invalid&delivery=' + delivery.id), links)
})

test('observed similarity keeps mixed rows, zero, null and absent values without extra reads', async t => {
  const missing = apiRow(3)
  delete missing.max_similarity
  const { reads, resize } = await setup(t, { custom: { [book]: [
    { ...apiRow(1), max_similarity: 0 }, { ...apiRow(2), max_similarity: null }, missing,
    { ...apiRow(4), max_similarity: 42 }, { ...apiRow(5), risk: null, reason: 'NO_PEER', max_similarity: null },
  ] } })
  const cells = () => rows().map(row => row.cells[3].querySelector('.cell-value').textContent)
  assert.deepEqual(cells(), ['0%', '—', '—', '42%', '—'])
  assert.equal(reads.filter(path => path === book).length, 1)
  assert.equal(reads.some(path => path.includes('/submissions/')), false)
  const before = reads.length
  await resize(true)
  await change(status, 'PUBLISHED')
  assert.deepEqual(cells(), ['—', '42%'])
  assert.equal(reads.length, before)
})

test('observed similarity rejects malformed values and inconsistent NO_PEER data', async () => {
  const { gradebookRows } = await vite.ssrLoadModule('/src/shared/api/v2/response.ts')
  for (const max_similarity of [-1, 101, '0', false, NaN, Infinity]) {
    assert.throws(() => gradebookRows([{ ...apiRow(1), max_similarity }]), { code: 'INVALID_RESPONSE' })
  }
  assert.throws(() => gradebookRows([{ ...apiRow(1), reason: 'NO_PEER', risk: null, max_similarity: 0 }]),
    { code: 'INVALID_RESPONSE' })
})

for (const [availability, reason, message] of [
  ['WAITING', undefined, 'Waiting for the scan.'],
  ['UNAVAILABLE', 'NO_PEER', 'No other submission in this language.'],
  ['UNAVAILABLE', 'PROVIDER_ERROR', 'Similarity provider failed.'],
]) {
  test('observed similarity detail explains ' + (reason ?? availability), async t => {
    const { reads } = await setup(t, { custom: {
      [book]: [{ ...apiRow(1), max_similarity: null, risk: null, reason }],
      [detail + '/pairs']: { availability, reason, pairs: [] },
    } })
    await click(link(0))
    assert.ok(one('.gb-evidence').textContent.includes(message))
    assert.equal(one('.gb-evidence .gb-percent'), null)
    assert.equal(one('[data-compare]'), null)
    assert.deepEqual(reads.filter(path => path.endsWith('/pairs')), [detail + '/pairs'])
  })
}

test('observed similarity PARTIAL keeps the 42% pair and marks both review and comparison', async t => {
  const { reads, writes } = await setup(t, { custom: {
    [book]: [1, 2].map(n => ({ ...apiRow(n), max_similarity: 42 })),
    [detail + '/pairs']: { availability: 'PARTIAL', pairs: [{ ...pair, percent: 42 }] },
  } })
  assert.equal(reads.some(path => path.endsWith('/pairs')), false)
  await click(link(0))
  assert.match(one('.gb-evidence .gb-stats').textContent, /42% · Partial result/)
  assert.equal(all('[data-compare]').length, 1)
  await click(one('[data-compare]'))
  assert.match(one('.gb-heading').textContent, /42% · Partial result/)
  await click(one('a.review-back'))
  assert.deepEqual(reads.filter(path => path.endsWith('/pairs')), [detail + '/pairs'])
  assert.equal(reads.filter(path => path.endsWith('/source')).length, 2)
  assert.equal(writes.length, 0)
})

for (const provider of ['GROUP11', undefined]) {
  test('similarity provenance in review and comparison: ' + (provider ?? 'simulated'), async t => {
    const { reads } = await setup(t, { custom: {
      [detail + '/pairs']: { availability: 'AVAILABLE', provider, pairs: [pair] },
    } })
    assert.doesNotMatch(text(), /similarity percentages are simulated/i)
    assert.equal(reads.some(path => path.endsWith('/pairs')), false)
    await click(link(0))
    function checkSource(node) {
      assert.equal(node.textContent.includes('Source: Group 1.1 Similarity API'), !!provider)
      assert.equal(node.textContent.includes('highlighted lines are simulated'), !provider)
      assert.match(node.textContent, /do not establish misconduct/)
    }
    checkSource(one('.gb-evidence'))
    await click(one('[data-compare]'))
    checkSource(one('.v2-comparison + p'))
    assert.equal(reads.filter(path => path.endsWith('/pairs')).length, 1)
  })
}

const peerSource = n => base + '/submissions/' + id(1000 + n) + '/source'
const withPeers = count => ({
  [detail + '/pairs']: { availability: 'AVAILABLE', pairs: Array.from({ length: count }, (_, i) =>
    ({ ...pair, right_id: id(1002 + i), percent: 90 - i })) },
  ...Object.fromEntries(Array.from({ length: count }, (_, i) =>
    [peerSource(i + 2), { ...source, source_code: 'peer ' + (i + 2) }])),
})

test('R3 six peers keep the five most recently viewed sources, then clear on leaving review', async t => {
  const { reads } = await setup(t, { view: 'similarity-viva', custom: withPeers(6) })
  await click(link(0))
  for (const n of [2, 3, 4, 5, 6, 2, 7, 2, 3]) {
    await click(one('[data-compare="' + (n - 2) + '"]'))
    assert.match(one('#peer-code').textContent, new RegExp('peer ' + n))
    await click(one('a.review-back'))
  }
  const times = path => reads.filter(r => r === path).length
  assert.equal(times(peerSource(2)), 1)
  assert.equal(times(peerSource(3)), 2)
  assert.equal(times(detail + '/pairs'), 1)
  await click(one('a.review-back'))
  await click(link(0))
  await click(one('[data-compare="0"]'))
  assert.equal(times(peerSource(2)), 2)
})

test('R3 stale source cannot overwrite a reversed peer after rapid navigation', async t => {
  const late = Promise.withResolvers()
  const second = [{ from_line: 2, to_line: 2 }]
  const custom = withPeers(3)
  custom[peerSource(3)] = () => late.promise
  custom[detail + '/source'] = { ...source, source_code: 'first\nsecond' }
  custom[detail + '/pairs'].pairs[2] = { ...pair, percent: 88, left_id: id(1004),
    right_id: id(1001), right_lines: second }
  const { reads, signals } = await setup(t, { custom })
  await click(link(0))
  await click(one('[data-compare="0"]'))
  await click('Next pair')
  assert.equal(one('#peer-code'), null)
  await click('Next pair')
  assert.ok(signals[reads.indexOf(peerSource(3))].aborted)
  await act(async () => late.resolve({ ...source, source_code: 'stale' }))
  assert.match(one('#matched-code .is-matched').textContent, /second/)
  assert.match(one('#peer-code .is-matched').textContent, /peer 4/)
  assert.doesNotMatch(text(), /stale/)
  assert.equal(reads.filter(path => path.endsWith('/pairs')).length, 1)
})

test('R3 reversed peer with no line data never borrows ranges from the other side', async t => {
  await setup(t, { view: 'similarity-viva', custom: {
    [detail + '/pairs']: { availability: 'AVAILABLE', pairs: [
      { ...pair, left_id: id(1002), right_id: id(1001), right_lines: [] },
    ] },
  } })
  await click(link(0))
  assert.match(one('.gb-pair:not(.gb-columns)').textContent, /— ↔ 1/)
  await click(one('[data-compare]'))
  assert.equal(one('#matched-code .is-matched'), null)
  assert.ok(one('#peer-code .is-matched'))
})

for (const [label, override] of [
  ['denied peer', { [peerSource(2)]: Response.json({ code: 'FORBIDDEN', private_reason: 'PRIVATE' }, { status: 403 }) }],
  ['out-of-range peer', { [detail + '/pairs']: { availability: 'AVAILABLE',
    pairs: [{ ...pair, right_lines: [{ from_line: 3, to_line: 3 }] }] } }],
  ['partial scan', { [detail + '/pairs']: { availability: 'PARTIAL', pairs: [pair] } }],
  ['incomplete Viva', { [book]: [{ ...apiRow(1), risk: 'high', status: 'MEET_LECTURER' }, apiRow(2)],
    [detail + '/viva']: [question] }],
]) {
  test('R3 blocks publication after comparison with ' + label, async t => {
    const { writes } = await setup(t, { custom: override })
    await click(link(0))
    await inspectPair()
    assert.doesNotMatch(text(), /PRIVATE/)
    assert.ok(button('Publish score').matches(':disabled'))
    assert.equal(writes.length, 0)
  })
}

for (const decision of ['KEEP', 'ADJUST']) {
  test('R3 Viva Back preserves draft but only explicit confirmation enables ' + decision, async t => {
    const { back, writes, reads } = await setup(t, { custom: {
      [book]: [{ ...apiRow(1), risk: 'high', status: 'MEET_LECTURER' }, apiRow(2)],
      [detail + '/review']: { ...publication, final_score: decision === 'KEEP' ? 7 : 8 },
    } })
    await click(link(0))
    await inspectPair()
    if (decision === 'ADJUST') {
      await change('select[aria-label="Decision"]', decision)
      await change('input[inputmode="decimal"]', '8')
      await change('textarea', 'Synthetic justification')
    }
    await click('Go to Viva')
    await click(one('.gb-check input'))
    await back()
    assert.ok(button('Publish score').disabled)
    await click('Go to Viva')
    assert.equal(one('.gb-check input').checked, false)
    await click(one('.gb-check input'))
    await click('Confirm Viva')
    await click(one('[data-viva-confirm]'))
    await click(one('a.review-back'))
    assert.equal(writes.length, 0)
    assert.equal(reads.filter(p => p.endsWith('/viva')).length, 1)
    await click('Publish score')
    await click(confirmPublish)
    assert.equal(writes.length, 1)
    assert.equal(writes[0].body.decision, decision)
    assert.equal(writes[0].body.viva_confirmed, true)
    assert.equal(writes[0].body.private_reason, decision === 'KEEP' ? undefined : 'Synthetic justification')
  })
}

test('reversed duplicate pairs use the same highest match and oriented evidence in list and comparison', async t => {
  const second = [{ from_line: 2, to_line: 2 }]
  const { reads } = await setup(t, { custom: {
    [detail + '/source']: { ...source, source_code: 'first\nsecond' },
    [detail + '/pairs']: { availability: 'AVAILABLE', pairs: [pair,
      { left_id: pair.right_id, right_id: pair.left_id, percent: 90, left_lines: range, right_lines: second }] }
  } })
  await click(link(0))
  assert.equal(all('[data-compare]').length, 1)
  assert.match(one('.gb-pair:not(.gb-columns)').textContent, /90%/)
  await click(one('[data-compare]'))
  assert.match(one('.gb-heading').textContent, /90%/)
  assert.match(one('#matched-code .is-matched').textContent, /second/)
  assert.equal(one('#peer-code .is-matched .line-number').textContent, '1')
  await click(one('a.review-back'))
  assert.equal(one('.gb-stats strong').textContent, '1')
  assert.equal(reads.filter(s => s.endsWith('/source')).length, 2)
})
