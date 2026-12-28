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
const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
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

const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
const { StudentCatalog } = await vite.ssrLoadModule('/src/features/student/assignments/StudentCatalog.tsx')
const { verifySubmission } = await vite.ssrLoadModule('/src/features/student/submissions/loadSubmission.ts')
const list = '/deliveries/me'
const detail = n => '/deliveries/' + id(n)
const receipt = n => detail(n) + '/submissions/me'
const delivery = n => ({ id: id(n), class_id: id(110), revision_id: id(200+n), revision: 1, mode: 'MANUAL',
  status: 'OPEN', opens_at: '2025-01-01T00:00:00Z', deadline_at: '2099-01-01T00:00:00Z' })
const accepted = { submission_id: id(909), language: 'cpp', accepted_at: '2026-01-01T00:00:00Z' }
const fail = (status, code) => Response.json({ code }, { status })
const missing = () => fail(404, 'NO_SUBMISSION')
const problem = n => ({ title: n === 98 ? 'Đếm    số' : 'Task ' + n, statement: 'Private problem',
  format: 'TEXT', languages: [{ language: 'cpp', template: '', editable_lines: [] }], public_tests: [] })
const rows = () => all('tbody tr')
const input = 'input[type=search]'
const status = 'select[aria-label="Status"]'
const viewFor = { dashboard: 'overview', assignments: 'assignments', submit: 'submit' }
const waitSearch = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 285)) })

async function setup(t, { size = 100, start = 'assignments', custom = {}, transform = row => row } = {}) {
  const requests = [], signals = [], calls = []
  const data = { [list]: Array.from({ length: size }, (_, i) => transform(delivery(i+1), i+1)).reverse(), ...custom }
  let active = 0, high = 0, navigate
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.slice('/api/v2'.length)
    calls.push(init.method + ' ' + path)
    if (init.method === 'GET') { requests.push(path); signals.push(init.signal) }
    active++
    high = Math.max(high, active)
    try {
      const resource = data[init.method + ' ' + path] ?? data[path]
      const result = typeof resource === 'function' ? await resource() : resource
      if (result instanceof Response) return result
      if (result) return Response.json(result)
      if (path.endsWith('/submissions/me')) return missing()
      return Response.json(problem(Number(path.slice(-4))))
    } finally { active-- }
  })
  const api = createV2Client('synthetic')
  const root = createRoot(one('main'))
  t.after(() => act(async () => root.unmount()))
  function Screen({ client }) {
    navigate = useNavigate()
    const view = viewFor[useLocation().pathname.split('/').pop()]
    return view ? h(StudentCatalog, { api: client, view }) : null
  }
  const render = client => act(async () => root.render(h(MemoryRouter, { initialEntries: ['/student/' + start] }, h(Screen, { client }))))
  await render(api)
  return { data, api, calls, requests, signals, high: () => high, render,
    visit: name => act(async () => { navigate('/student/' + name) }) }
}

test('only hydrate the first eight sorted deliveries and retrieve an unseen page once', async t => {
  const { requests, high } = await setup(t)
  assert.equal(requests.length, 17)
  assert.equal(rows().length, 8)
  assert.equal(rows()[0].querySelector('a').textContent, 'Task 1')
  assert.ok(requests.includes(receipt(8)) && !requests.includes(detail(9)))
  assert.ok(high() <= 6)
  await click('Next')
  assert.equal(requests.length, 33)
  assert.equal(rows()[0].querySelector('a').textContent, 'Task 9')
  await click('Previous')
  assert.equal(requests.length, 33)
  assert.doesNotMatch(text(), /Private problem/)
})

test('sort before slicing, share titles by revision and never read or reveal upcoming problems', async t => {
  const { requests } = await setup(t, { transform: (row, n) => ({ ...row, revision_id: id(210),
    ...(n === 2 ? { status: 'SCHEDULED', opens_at: '2090-01-01T00:00:00Z' } : {}),
    ...(n === 99 ? { deadline_at: '2091-01-01T00:00:00Z' } : {}) }) })
  assert.equal(requests.length, 9)
  assert.equal(requests.filter(r => r.endsWith('/submissions/me')).length, 7)
  assert.ok(!requests.includes(receipt(2)))
  assert.match(rows()[0].textContent, /Task 99/)
  assert.doesNotMatch(rows()[2].textContent, /Task 99/)
  assert.ok(!rows()[2].querySelector('a'))
  await change(status, 'scheduled')
  assert.equal(rows().length, 1)
  assert.equal(requests.length, 9)
})

test('search is global and debounced, reading only matching receipts across pages', async t => {
  const { requests } = await setup(t)
  await change(input, 'zzz')
  await change(input, 'dem so')
  assert.doesNotMatch(text(), /No matches|No assignments yet/i)
  assert.equal(requests.length, 17)
  await waitSearch()
  assert.equal(rows().length, 1)
  assert.match(text(), /Đếm/)
  assert.ok(requests.includes(receipt(98)))
  assert.equal(requests.length, 110)
  await change(input, '')
  assert.equal(rows().length, 8)
  assert.equal(requests.length, 110)
})

test('jump to the last page via URL, clamp invalid pages and never download the earlier pages', async t => {
  const { requests } = await setup(t, { start: 'assignments?page=800' })
  assert.equal(rows().length, 4)
  assert.match(rows()[0].textContent, /Task 97/)
  assert.equal(requests.length, 9)
})

test('Overview counts every receipt, reads at most three ready titles and shares the snapshot across screens', async t => {
  const { requests, visit } = await setup(t, { start: 'dashboard', custom: { [receipt(1)]: accepted } })
  assert.equal(rows().length, 3)
  assert.equal(rows()[0].querySelector('a').textContent, 'Task 2')
  assert.equal(requests.length, 104)
  assert.match(text(), /To submit99/)
  assert.match(text(), /Submitted1/)
  await visit('submit')
  assert.equal(requests.length, 109)
  await visit('assignments')
  assert.equal(requests.length, 110)
  assert.equal(requests.filter(p => p === list).length, 1)
})

test('Submit solution finds ready items after already submitted ones and stops once it knows there is a next page', async t => {
  const { requests } = await setup(t, { start: 'submit', custom: Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [receipt(i+1), accepted])) })
  assert.equal(rows().length, 8)
  assert.match(rows()[0].textContent, /Task 13/)
  assert.ok(requests.length <= 32)
  assert.ok(!requests.includes(detail(1)))
  await click('Next')
  assert.match(rows()[0].textContent, /Task 21/)
  await click('Previous')
  assert.match(rows()[0].textContent, /Task 13/)
})

test('receipts determine submitted and closed filters even when off page and deadlines repeat', async t => {
  const { requests } = await setup(t, { custom: { [receipt(96)]: accepted },
    transform: (row, n) => n > 95 ? { ...row, status: 'CLOSED' } : row })
  await change(status, 'closed')
  assert.equal(rows().length, 4)
  assert.ok(!requests.includes(receipt(40)))
  await change(status, 'submitted')
  assert.equal(rows().length, 1)
  assert.match(text(), /Task 96/)
  assert.equal(requests.filter(p => p === receipt(96)).length, 1)
})

test('a pending list displays known dates without premature empty states or an editor link', async t => {
  const wait = Promise.withResolvers()
  await setup(t, { size: 1, custom: { [receipt(1)]: () => wait.promise } })
  assert.equal(rows().length, 1)
  assert.match(text(), /2099/)
  assert.doesNotMatch(text(), /Open editor|No assignments/)
  await act(async () => wait.resolve(missing()))
  assert.match(text(), /Open editor/)
})

test('an unknown 404 never counts as unsubmitted and a failed title cannot prove a search miss', async t => {
  const { data } = await setup(t, { size: 1, custom: { [receipt(1)]: () => fail(404,'NOT_FOUND'), [detail(1)]: () => fail(503,'UNAVAILABLE') } })
  assert.doesNotMatch(text(), /Open editor/)
  await change(input, 'nonexistent')
  await waitSearch()
  assert.doesNotMatch(text(), /No matches/)
  assert.match(text(), /could not|unavailable|incomplete/i)
  delete data[detail(1)]
  delete data[receipt(1)]
  await click('Refresh')
  await waitSearch()
  assert.match(text(), /No matches/)
})

test('a rate limit stops the queue and respects retry after', async t => {
  const { requests } = await setup(t, { custom: { [receipt(1)]: () => Response.json({ code: 'LIMIT' }, {status: 429, headers: {'Retry-After':'30'}}) } })
  assert.ok(requests.length <= 7)
  assert.match(text(), /30 seconds/)
  assert.ok(button('Refresh').disabled)
  assert.doesNotMatch(text(), /Open editor/)
})

test('changing sessions or leaving cancels pending reads and removes stale rows', async t => {
  const wait = Promise.withResolvers()
  const { render, signals, data, visit } = await setup(t, { size: 1, custom: { [detail(1)]: () => wait.promise } })
  const old = signals[1]
  data[list] = []
  await render(createV2Client('second-student'))
  assert.ok(old.aborted)
  await act(async () => wait.resolve(problem(1)))
  assert.doesNotMatch(text(), /Task 1/)
  assert.match(text(), /No assignments yet/)
  await visit('results')
  assert.equal(rows().length, 0)
})

test('offline and hidden tabs suspend requests and verify newly submitted work on return', async t => {
  const { requests, data } = await setup(t, { size: 1 })
  t.after(() => { delete navigator.onLine; delete document.hidden })
  data[receipt(1)] = accepted
  for (const online of [false, true]) {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: online })
    await act(async () => window.dispatchEvent(new window.Event(online ? 'online' : 'offline')))
    if (!online) {
      assert.doesNotMatch(text(), /Open editor/)
      assert.equal(requests.length, 3)
    }
  }
  assert.match(text(), /View receipt/)
  data[list] = []
  for (const hidden of [true, false]) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    await act(async () => document.dispatchEvent(new window.Event('visibilitychange')))
  }
  assert.match(text(), /No assignments yet/)
  assert.equal(requests.length, 7)
})

test('a late successful join and submission invalidate the mounted catalog without replaying writes', async t => {
  const { data, api, calls } = await setup(t, { size: 1 })
  data['POST /classes/join'] = { id: id(110), name: 'Practice' }
  data[list].push(delivery(2))
  await act(async () => { await api.joinClass({ join_code:'example' }, crypto.randomUUID()) })
  assert.equal(rows().length, 2)
  data['POST '+detail(1)+'/submissions'] = accepted
  data[receipt(1)] = accepted
  await act(async () => {
    await api.submit(id(1), { language:'cpp', file: new File(['demo'], 'demo.cpp') }, crypto.randomUUID())
  })
  assert.match(rows()[0].textContent, /View receipt/)
  assert.equal(calls.filter(p => p.startsWith('POST')).length, 2)
})

test('check access, revision, deadline and receipt immediately before submit', async () => {
  const row = delivery(1)
  const api = { myDeliveries: async () => [row], mySubmission: async () => { throw new ApiError('',404,'NO_SUBMISSION') } }
  const { signal } = new AbortController()
  assert.equal(await verifySubmission(api, row, signal), undefined)
  for (const other of [[], [{ ...row, status: 'CLOSED' }], [{ ...row, revision_id: id(8) }],
    [{ ...row, deadline_at: '2025-02-01T00:00:00Z' }]]) {
    await assert.rejects(verifySubmission({ ...api, myDeliveries: async () => other }, row, signal))
  }
  assert.deepEqual(await verifySubmission({ ...api, mySubmission: async () => accepted }, row, signal), accepted)
  for (const error of [new ApiError('',404,'OTHER'), new ApiError('',403), new TypeError()]) {
    await assert.rejects(verifySubmission({ ...api, mySubmission: async () => { throw error } }, row, signal))
  }
})

test('access denied for a problem takes priority over a missing receipt, even for a shared revision', async t => {
  await setup(t, { size: 2, transform: row => ({ ...row, revision_id: id(200) }),
    custom: { [detail(1)]: () => fail(403, 'FORBIDDEN') } })
  assert.doesNotMatch(text(), /Open editor|Task 1/)
  assert.match(text(), /permission|unavailable/i)
})

test('a denied receipt clears the projection and never shows a title from the same batch', async t => {
  await setup(t, { size: 10, custom: { [receipt(2)]: () => fail(403, 'FORBIDDEN') } })
  assert.equal(rows().length, 0)
  assert.match(text(), /permission/i)
})

test('a rate limit survives tab suspension without bypassing Retry-After', async t => {
  const { requests } = await setup(t, { size: 1, custom: { [list]: () => Response.json({ code: 'LIMIT' },
    {status: 429, headers: {'Retry-After':'20'}}) } })
  t.after(() => { delete document.hidden })
  for (const hidden of [true, false]) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    await act(async () => document.dispatchEvent(new window.Event('visibilitychange')))
  }
  assert.equal(requests.length, 1)
  assert.ok(button('Refresh').disabled)
})

test('do not offer the editor without a verified title, then retry a failed read after switching views', async t => {
  const { data, visit } = await setup(t, { size: 1, custom: { [detail(1)]: () => fail(503, 'UNAVAILABLE') } })
  assert.doesNotMatch(text(), /Open editor/)
  delete data[detail(1)]
  await visit('submit')
  assert.match(text(), /Task 1/)
  assert.match(text(), /Open editor/)
})

test('an overlapping route switch does not reissue the same pending receipt', async t => {
  const wait = Promise.withResolvers()
  const { visit, requests } = await setup(t, { size: 1, custom: { [receipt(1)]: () => wait.promise } })
  await visit('submit')
  await act(async () => wait.resolve(missing()))
  assert.equal(requests.filter(r => r === receipt(1)).length, 1)
  assert.match(text(), /Open editor/)
})

test('do not poll or load hidden scheduled assignments and recheck at open and at deadline', async t => {
  let now = Date.parse('2027-01-01T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const timers = new Map()
  let index = 1
  const set = window.setTimeout.bind(window)
  const clear = window.clearTimeout.bind(window)
  t.mock.method(window, 'setTimeout', (fn, delay, ...args) => {
    if (delay !== 1001) return set(fn, delay, ...args)
    timers.set(++index, fn)
    return index
  })
  t.mock.method(window, 'clearTimeout', id => { if (!timers.delete(id)) clear(id) })
  const tick = async () => {
    assert.equal(timers.size, 1)
    const [[id, cb]] = timers
    timers.delete(id)
    now += 1000
    await act(async () => cb())
  }
  const { data, requests } = await setup(t, { size: 1, transform: row => ({ ...row, status:'SCHEDULED',
    opens_at: new Date(now+1000).toISOString(), deadline_at: new Date(now+2000).toISOString() }) })
  assert.equal(requests.length, 1)
  assert.match(text(), /Upcoming/)
  data[list][0].status = 'OPEN'
  await tick()
  assert.match(text(), /Open editor/)
  assert.equal(requests.length, 4)
  await tick()
  assert.doesNotMatch(text(), /Open editor/)
  assert.equal(requests.length, 7)
  assert.equal(timers.size, 0)
})

test('refresh after snapshot expiry on screen change discovers revoked access', async t => {
  let now = Date.parse('2027-01-01T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const { visit, requests, data } = await setup(t, { size: 1 })
  now += 16000
  data[list] = []
  await visit('submit')
  assert.equal(requests.filter(r => r === list).length, 2)
  assert.doesNotMatch(text(), /Open editor|Task 1/)
})

test('a late search cannot replace the newest filter or continue its queue', async t => {
  const wait = Promise.withResolvers()
  const { requests, signals } = await setup(t, { size: 12, custom: { [detail(10)]: () => wait.promise } })
  await change(input, 'Task 10')
  await waitSearch()
  const stale = signals[requests.indexOf(detail(10))]
  await change(input, '')
  await act(async () => wait.resolve(problem(10)))
  assert.ok(stale.aborted)
  assert.equal(rows().length, 8)
  assert.ok(!requests.includes(receipt(10)))
})

test('the last ready page reports the real total and no empty state while earlier receipts are pending', async t => {
  const wait = Promise.withResolvers()
  const { requests } = await setup(t, { size: 10, start: 'submit?page=2', custom: { [receipt(1)]: () => wait.promise } })
  assert.doesNotMatch(text(), /No assignments|No matches/)
  await act(async () => wait.resolve(accepted))
  assert.equal(rows().length, 1)
  assert.match(text(), /9 of 9/)
  assert.ok(button('Next').disabled)
  assert.equal(requests.length, 12)
})

test('duplicate delivery IDs cannot pass the upload preflight', async () => {
  const row = delivery(1)
  const api = { myDeliveries: async () => [row, { ...row, status: 'CLOSED' }],
    mySubmission: async () => { throw new ApiError('', 404, 'NO_SUBMISSION') } }
  await assert.rejects(verifySubmission(api, row, new AbortController().signal))
})

test('late submission replaces an in-flight receipt once without triggering a second catalog reload', async t => {
  const wait = Promise.withResolvers()
  const { api, data, requests } = await setup(t, { size: 1, custom: { [receipt(1)]: () => wait.promise } })
  data['POST '+detail(1)+'/submissions'] = accepted
  data[receipt(1)] = accepted
  await act(async () => {
    await api.submit(id(1), { language:'cpp', file: new File(['demo'], 'demo.cpp') }, crypto.randomUUID())
    wait.resolve(missing())
  })
  assert.equal(requests.filter(p => p === receipt(1)).length, 2)
  assert.match(text(), /View receipt/)
})

test('receipt errors are retried after a route change instead of being treated as a permanent status', async t => {
  const { data, visit } = await setup(t, { size: 1, custom: { [receipt(1)]: () => fail(503, 'UNAVAILABLE') } })
  delete data[receipt(1)]
  await visit('submit')
  assert.match(text(), /Open editor/)
})

test('a deferred title must resolve before an editor action appears', async t => {
  const wait = Promise.withResolvers()
  await setup(t, { size: 1, start: 'submit', custom: { [detail(1)]: () => wait.promise } })
  assert.doesNotMatch(text(), /Open editor/)
  await act(async () => wait.resolve(problem(1)))
  assert.match(text(), /Open editor/)
})

test('typing after the list expires keeps the search input focused while access is rechecked', async t => {
  let now = Date.parse('2027-01-01T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const { requests } = await setup(t, { size: 2 })
  now += 16000
  one(input).focus()
  await change(input, 'Task 1')
  assert.ok(document.activeElement === one(input))
  assert.equal(requests.filter(r => r === list).length, 2)
  await waitSearch()
  assert.equal(rows().length, 1)
})

test('Worker NOT_FOUND for a recipient prevents a shared revision from revealing a previously read title', async t => {
  const { data } = await setup(t, { size: 9, transform: row => ({ ...row, revision_id: id(200) }) })
  data[receipt(9)] = () => fail(404, 'NOT_FOUND')
  await click('Next')
  assert.match(text(), /Assignments unavailable/)
  assert.doesNotMatch(text(), /Task 1|Open editor|View receipt/)
})

test('a new query after an uncertain title never counts a denied delivery as ready', async t => {
  await setup(t, { size: 1, start: 'dashboard', custom: { [detail(1)]: () => fail(404, 'NOT_FOUND') } })
  assert.doesNotMatch(text(), /To submit1|Open editor/)
  assert.match(text(), /Assignments unavailable/)
})

test('a failed title cannot prove a search miss even if the receipt is valid', async t => {
  await setup(t, { size: 1, custom: { [detail(1)]: () => fail(503, 'TEMPORARY') } })
  await change(input, 'nonexistent')
  await waitSearch()
  assert.match(text(), /could not be verified/)
  assert.doesNotMatch(text(), /No matches|Open editor/)
})

test('never offer a closed or changed delivery to the upload after a slow verification', async t => {
  let now = Date.parse('2027-05-01T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const row = { ...delivery(1), deadline_at: new Date(now + 10).toISOString() }
  const api = { myDeliveries: async () => [row], mySubmission: async () => {
    now += 11
    throw new ApiError('',404,'NO_SUBMISSION')
  } }
  await assert.rejects(verifySubmission(api, row, new AbortController().signal), { code:'WINDOW_CLOSED' })
})

test('an active Retry-After belongs to the API session even when leaving the catalog', async t => {
  const { data, requests, visit, render } = await setup(t, { size: 1, custom: { [list]: () => Response.json({ code: 'LIMIT' },
    { status: 429, headers: { 'Retry-After': '30' } }) } })
  await visit('classes')
  data[list] = [delivery(1)]
  await visit('assignments')
  assert.equal(requests.length, 1)
  assert.ok(button('Refresh').disabled)
  await render(createV2Client('different-session'))
  assert.equal(requests.length, 4)
  assert.match(text(), /Open editor/)
})

test('the Overview can show its first three tasks before its counts, without displaying an incomplete total', async t => {
  const wait = Promise.withResolvers()
  await setup(t, { size: 8, start: 'dashboard', custom: { [receipt(4)]: () => wait.promise } })
  assert.equal(rows().length, 3)
  assert.match(one('.metric-grid').textContent, /Checking/)
  assert.doesNotMatch(one('.metric-grid').textContent, /To submit[0-9]/)
  await act(async () => wait.resolve(accepted))
  assert.match(one('.metric-grid').textContent, /To submit7/)
  assert.match(one('.metric-grid').textContent, /Submitted1/)
})
