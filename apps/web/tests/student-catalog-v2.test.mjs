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

async function setup(t, { size = 100, start = 'assignments', custom = {}, transform = row => row, localize = false } = {}) {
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
  const { LanguageProvider, LanguagePicker } = await vite.ssrLoadModule('/src/i18n/LanguageProvider.tsx')
  const render = client => act(async () => root.render(h(MemoryRouter, { initialEntries: ['/student/' + start] },
    localize ? h(LanguageProvider, null, h(LanguagePicker), h(Screen, { client })) : h(Screen, { client }))))
  await render(api)
  return { data, api, calls, requests, signals, high: () => high, render,
    visit: name => act(async () => { navigate('/student/' + name) }) }
}

test('receipt and result links identify the delivery without repeating a generic accessible name', async t => {
  await setup(t, { size: 1, custom: { [receipt(1)]: accepted } })
  const links = rows()[0].querySelectorAll('.student-receipt-links a')
  assert.equal(links.length, 2)
  for (const link of links) {
    const label = link.getAttribute('aria-label') ?? ''
    assert.ok(label.startsWith(link.textContent))
    assert.match(label, /Task 1/)
    assert.ok(label.includes(rows()[0].querySelector('.table-subtext').textContent.split(' · ').at(-1)))
  }
})

test('switch catalog language without translating a lecturer title or sending another request', async t => {
  t.after(() => window.localStorage.removeItem('codentity:language'))
  const { calls } = await setup(t, { size: 1, localize: true, custom: {
    [detail(1)]: { ...problem(1), title: 'My assignments' },
  } })
  const before = [...calls]
  await change('.language-picker select', 'vi')
  assert.equal(one('h1').textContent, 'Bài tập')
  assert.equal(rows()[0].querySelector('a').textContent, 'My assignments')
  assert.doesNotMatch(document.body.textContent, /của tôi/i)
  await change('.language-picker select', 'en')
  assert.equal(one('h1').textContent, 'My assignments')
  assert.deepEqual(calls, before)
})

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

for (const status of [403, 404]) {
  test('page two rejects access immediately despite a pending sibling GET ' + status, async t => {
    const late = Promise.withResolvers()
    const { requests, signals } = await setup(t, { size: 10, custom: {
      [receipt(9)]: () => fail(status, status === 403 ? 'FORBIDDEN' : 'NOT_FOUND'),
      [detail(10)]: () => late.promise,
    } })
    await click('Next')
    assert.match(text(), /Assignments unavailable/)
    assert.equal(signals[requests.indexOf(detail(10))].aborted, true)
    await act(async () => late.resolve(problem(10)))
    assert.equal(rows().length, 0)
    assert.doesNotMatch(text(), /Task 10|Open editor|View receipt/)
  })
}

const alreadySent = count => Object.fromEntries(Array.from({ length: count }, (_, i) => [receipt(i + 1), accepted]))

for (const count of [0, 99, 100]) {
  test('returning to Submit solution reloads access but skips confirmed submissions: ' + count, async t => {
    const { requests, visit, high } = await setup(t, { start: 'submit', custom: alreadySent(count) })
    assert.equal(requests.length, count === 0 ? 18 : count === 99 ? 102 : 101)
    assert.ok(high() <= 6)
    await visit('classes')
    const before = requests.length
    await visit('submit')
    assert.equal(requests[before], list)
    assert.equal(requests.length - before, count === 0 ? 18 : count === 99 ? 3 : 1)
    if (count === 99) assert.match(rows()[0].textContent, /Task 100/)
    if (count === 100) assert.match(text(), /No assignments ready to submit/)
  })
}

test('positive receipt history is scoped to the current client and unchanged authorized deliveries', async t => {
  const { data, visit, requests, render } = await setup(t, { start: 'dashboard', size: 5, custom: alreadySent(5) })
  await visit('classes')
  data[list] = [delivery(1), { ...delivery(2), revision_id: id(899) }, { ...delivery(3), class_id: id(401) },
    { ...delivery(4), revision: 2 }]
  const before = requests.length
  await visit('dashboard')
  assert.deepEqual(requests.slice(before).sort(), [list, receipt(2), receipt(3), receipt(4)].sort())
  assert.match(text(), /Submitted4/)
  await visit('classes')
  data[list] = [delivery(1), delivery(5)]
  delete data[receipt(5)]
  await visit('submit')
  assert.match(rows()[0].textContent, /Task 5/)
  delete data[receipt(1)]
  await render(createV2Client('different-student'))
  assert.equal(rows().length, 2)
})

test('manual refresh and failed authorization discard earlier confirmations', async t => {
  const { data, visit, requests } = await setup(t, { start: 'dashboard', size: 2, custom: alreadySent(1) })
  data[receipt(1)] = () => fail(403, 'FORBIDDEN')
  await click('Refresh')
  assert.match(text(), /Assignments unavailable/)
  await visit('classes')
  delete data[receipt(1)]
  await visit('submit')
  assert.equal(rows().length, 2)
  assert.equal(requests.filter(p => p === receipt(1)).length, 3)
})

test('broad searches fetch only a page plus lookahead and can reach the final match', async t => {
  const { requests } = await setup(t, { size: 23 })
  await change(input, 'task')
  await waitSearch()
  assert.ok(requests.length <= 23, 'do not open all remaining assignments')
  assert.equal(rows().length, 8)
  assert.doesNotMatch(text(), /of 23/)
  await click('Next')
  await waitSearch()
  assert.match(rows()[0].textContent, /Task 9/)
  assert.ok(!requests.includes(detail(23)))
  await click('Next')
  await waitSearch()
  assert.match(rows().at(-1).textContent, /Task 23/)
  assert.match(text(), /17–23 of 23/)
  assert.equal(requests.length, 47)
  const before = requests.length
  await click('Previous')
  assert.equal(requests.length, before)
})

test('status filtering stops when Next is known and search skips ineligible rows', async t => {
  const { requests } = await setup(t, { custom: alreadySent(100) })
  await change(status, 'submitted')
  assert.ok(requests.length <= 23)
  assert.doesNotMatch(text(), /of 100/)
  await click('Next')
  assert.match(rows()[0].textContent, /Task 9/)
  assert.ok(!requests.includes(receipt(100)))
})

test('search on the ready list never downloads titles of known submitted deliveries', async t => {
  const { requests } = await setup(t, { start: 'submit', custom: alreadySent(99) })
  const before = requests.length
  await change(input, 'task 100')
  await waitSearch()
  assert.equal(requests.length, before)
  assert.match(rows()[0].textContent, /Task 100/)
})

test('a ready assignment can be opened while remaining receipts are slow without claiming a final count', async t => {
  const late = Promise.withResolvers()
  const { requests } = await setup(t, { start: 'submit', size: 20, custom: {
    ...alreadySent(20), [receipt(1)]: missing, [receipt(10)]: () => late.promise,
  } })
  assert.match(text(), /Open editor/)
  assert.doesNotMatch(text(), /1 of 1|No assignments ready/)
  await act(async () => late.resolve(accepted))
  assert.match(text(), /1 of 1/)
  assert.equal(requests.length, 22)
})

test('paging the same broad query skips the typing delay even before all titles are known', async t => {
  const { requests } = await setup(t)
  await change(input, 'task')
  await waitSearch()
  await click('Next')
  assert.equal(rows().length, 8)
  assert.match(rows()[0].textContent, /Task 9/)
  const before = requests.length
  await click('Previous')
  assert.equal(rows().length, 8)
  assert.match(rows()[0].textContent, /Task 1/)
  assert.equal(requests.length, before)
  assert.ok(!requests.includes(detail(100)))
})

test('all six verified editors are available before the next receipt batch finishes', async t => {
  const late = Promise.withResolvers()
  const { requests } = await setup(t, { start: 'submit', custom: { [receipt(7)]: () => late.promise } })
  assert.equal(rows().length, 6)
  assert.equal(all('a[aria-label^="Open editor"]').length, 6)
  assert.doesNotMatch(text(), /of 6|No assignments ready/)
  await act(async () => late.resolve(missing()))
  assert.equal(rows().length, 8)
  assert.equal(requests.length, 18)
})

test('a permission error after a partial ready list clears the editors and aborts siblings', async t => {
  const late = Promise.withResolvers()
  const { signals, requests } = await setup(t, { start: 'submit', custom: {
    [receipt(7)]: () => late.promise, [receipt(8)]: () => fail(404, 'NOT_FOUND'),
  } })
  assert.match(text(), /Assignments unavailable/)
  assert.doesNotMatch(text(), /Open editor|Task 1/)
  assert.ok(signals[requests.indexOf(receipt(7))].aborted)
  assert.ok(!requests.includes(receipt(10)))
  await act(async () => late.resolve(missing()))
  assert.doesNotMatch(text(), /Open editor/)
})

test('a rate limit halts single-part reads after the first batch', async t => {
  const { requests } = await setup(t, { start: 'submit', custom: {
    [receipt(2)]: () => Response.json({ code: 'LIMIT' }, { status: 429, headers: { 'Retry-After': '30' } }),
  } })
  assert.ok(requests.length <= 7)
  assert.match(text(), /30 seconds/)
  assert.ok(button('Refresh').disabled)
  assert.doesNotMatch(text(), /Open editor/)
})

test('leaving mid-scan retains only confirmed submissions and cancels outstanding checks', async t => {
  const late = Promise.withResolvers()
  const { requests, visit, signals, data } = await setup(t, { size: 7, start: 'submit', custom: {
    ...alreadySent(6), [receipt(7)]: () => late.promise,
  } })
  await visit('classes')
  assert.ok(signals[requests.indexOf(receipt(7))].aborted)
  await act(async () => late.resolve(accepted))
  delete data[receipt(7)]
  const before = requests.length
  await visit('submit')
  assert.deepEqual(requests.slice(before), [list, receipt(7), detail(7)])
  assert.match(rows()[0].textContent, /Task 7/)
})

const limited = delay => Response.json({ code: 'LIMIT' }, {
  status: 429, headers: delay == null ? {} : { 'Retry-After': String(delay) },
})

test('P3-05 IDE receipt limit follows the same GET through assignments, offline and results', async t => {
  const { readPage } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
  let now = Date.parse('2027-01-01T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const { data, api, visit, requests, calls } = await setup(t, { start: 'classes', size: 2,
    custom: { [receipt(1)]: () => limited(60), [detail(1) + '/result/me']: () => fail(404, 'NOT_FOUND') } })
  const count = () => requests.filter(path => path === receipt(1)).length
  const check = () => verifySubmission(api, delivery(1), new AbortController().signal)
  await assert.rejects(check(), { status: 429, retryAfterMs: 60000 })
  delete data[receipt(1)]
  now += 132
  await visit('assignments')
  assert.equal(count(), 1)
  assert.ok(rows()[0].textContent.includes('Not verified'))
  assert.ok(rows()[1].textContent.includes('Open editor'))
  assert.ok(requests.includes(detail(1)))
  t.after(() => { delete window.navigator.onLine })
  for (const online of [false, true]) {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: online })
    await act(async () => window.dispatchEvent(new window.Event(online ? 'online' : 'offline')))
  }
  assert.equal(count(), 1)
  await visit('classes')
  now += 5000
  const result = await readPage(api, id(1), 1, new AbortController().signal)
  assert.match(result.rows[0].error, /55 seconds/)
  assert.equal(count(), 1)
  await assert.rejects(check(), { status: 429, retryAfterMs: 54868 })
  now += 54867
  await assert.rejects(api.mySubmission(id(1)), { status: 429, retryAfterMs: 1 })
  assert.equal(count(), 1)
  now++
  assert.equal(await check(), undefined)
  assert.equal(count(), 2)
  assert.ok(calls.every(call => call.startsWith('GET ')))
})

test('P3-05 catalog limits do not suppress an unrelated page or a new session', async t => {
  const { api, requests, visit, data } = await setup(t, { size: 10, custom: { [receipt(1)]: () => limited(60) } })
  assert.ok(button('Refresh').disabled)
  await visit('classes')
  delete data[receipt(1)]
  await assert.rejects(api.mySubmission(id(1)), { status: 429 })
  await visit('assignments?page=2')
  assert.match(text(), /Task 9/)
  assert.equal(requests.filter(p => p === receipt(1)).length, 1)
  const other = createV2Client('second login')
  await assert.rejects(other.mySubmission(id(1)), { code: 'NO_SUBMISSION' })
  assert.equal(requests.filter(p => p === receipt(1)).length, 2)
})

for (const [name, path, read] of [
  ['list', list, api => api.myDeliveries()],
  ['assignment', detail(1), api => api.openAssignment(id(1))],
  ['result', detail(1) + '/result/me', api => api.myResult(id(1))],
  ['receipt', receipt(1), api => api.mySubmission(id(1))],
]) {
  test('P3-05 HTTP date protects only the limited ' + name + ' GET and respects aborts', async t => {
    let now = Date.parse('2027-01-01T00:00:00Z')
    t.mock.method(Date, 'now', () => now)
    const { api, data, requests } = await setup(t, { start: 'classes', custom: {
      [path]: () => limited(new Date(now + 10000).toUTCString()),
    } })
    const outcomes = await Promise.allSettled([read(api), read(api)])
    assert.ok(outcomes.every(item => item.reason?.retryAfterMs === 10000))
    now += 2500
    await assert.rejects(read(api), { status: 429, retryAfterMs: 7500 })
    await assert.rejects(api.mySubmission(id(1), AbortSignal.abort()), { name: 'AbortError' })
    await api.openAssignment(id(2))
    assert.equal(requests.filter(p => p === path).length, 1)
    data[path] = () => fail(503, 'TEMPORARY')
    now += 7500
    await assert.rejects(read(api), { status: 503 })
    assert.equal(requests.filter(p => p === path).length, 2)
  })
}

test('P3-05 a POST wait cannot block reads or cause an upload replay', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const target = 'POST ' + detail(1) + '/submissions'
  const { api, calls, data } = await setup(t, { start: 'classes', custom: { [target]: () => limited(30) } })
  const submit = () => api.submit(id(1), { language: 'cpp', file: new File(['demo'], 'demo.cpp') }, crypto.randomUUID())
  await assert.rejects(submit(), { status: 429 })
  data[target] = accepted
  now += 14000
  await api.openAssignment(id(1))
  await assert.rejects(api.mySubmission(id(1)), { code: 'NO_SUBMISSION' })
  await assert.rejects(submit(), { status: 429, retryAfterMs: 16000 })
  now += 16000
  assert.equal(calls.filter(c => c === target).length, 1)
  assert.deepEqual(await submit(), accepted)
  assert.equal(calls.filter(c => c === target).length, 2)
})

test('P3-05 no invented deadline without a positive valid Retry-After', async t => {
  const { api, data, requests } = await setup(t, { start: 'classes' })
  for (const delay of [undefined, 0, 'invalid', '2099-01-01', 'Thu, 01 Jan 1970 00:00:01 GMT']) {
    data[receipt(1)] = () => limited(delay)
    await assert.rejects(api.mySubmission(id(1)), { status: 429 })
    delete data[receipt(1)]
    await assert.rejects(api.mySubmission(id(1)), { code: 'NO_SUBMISSION' })
  }
  assert.equal(requests.length, 10)
})

test('P3-05 the current catalog can change page after a row returns 429', async t => {
  const { requests, visit } = await setup(t, { size: 10, custom: { [receipt(1)]: () => limited(60) } })
  assert.ok(button('Refresh').disabled)
  await visit('assignments?page=2')
  assert.match(text(), /Task 9/)
  assert.ok(!button('Refresh').disabled)
  assert.equal(requests.filter(path => path === receipt(1)).length, 1)
})

test('P3-05 one limited assignment does not hide another delivery of the same revision', async t => {
  const { api, visit, requests } = await setup(t, { start: 'classes', size: 2,
    transform: row => ({ ...row, revision_id: id(200) }),
    custom: { [detail(1)]: () => limited(60) } })
  await assert.rejects(api.openAssignment(id(1)), { status: 429 })
  await visit('assignments')
  assert.equal(requests.filter(path => path === detail(1)).length, 1)
  assert.ok(requests.includes(detail(2)))
  assert.match(rows()[1].textContent, /Task 2.*Open editor/)
  assert.doesNotMatch(rows()[0].textContent, /Open editor/)
  assert.match(text(), /Retry after/i)
})

test('P3-05 temporary waits end with a session even if a POST finishes late', async t => {
  const pending = Promise.withResolvers()
  const target = 'POST ' + detail(1) + '/submissions'
  const { api, data } = await setup(t, { start: 'classes', custom: {
    [receipt(1)]: () => limited(10), [target]: () => pending.promise,
  } })
  await assert.rejects(api.mySubmission(id(1)), { status: 429 })
  const post = api.submit(id(1), { language: 'cpp', file: new File(['demo'], 'demo.cpp') }, crypto.randomUUID())
  api.cancelReads()
  pending.resolve(limited(60))
  await assert.rejects(post, { status: 429 })
  delete data[receipt(1)]
  assert.equal(api.submitRetryAfter(id(1)), 0)
  await assert.rejects(api.mySubmission(id(1)), { code: 'NO_SUBMISSION' })
})

test('P3-05 two waits on one row expire independently and advertise the later retry', async t => {
  let now = Date.parse('2027-01-01T00:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const { api, visit, requests, data } = await setup(t, { start: 'classes', size: 1,
    custom: { [detail(1)]: () => limited(45), [receipt(1)]: () => limited(10) } })
  await assert.rejects(api.openAssignment(id(1)), { status: 429 })
  await assert.rejects(api.mySubmission(id(1)), { status: 429 })
  await visit('assignments')
  assert.ok(text().includes(new Date(now + 45000).toLocaleString()))
  delete data[receipt(1)]
  now += 10000
  await assert.rejects(api.mySubmission(id(1)), { code: 'NO_SUBMISSION' })
  await assert.rejects(api.openAssignment(id(1)), { status: 429, retryAfterMs: 35000 })
  assert.equal(requests.filter(path => path === detail(1)).length, 1)
  assert.equal(requests.filter(path => path === receipt(1)).length, 2)
})

test('P3-05 a limited run cannot block a different run, its status read or a receipt', async t => {
  const post = 'POST ' + detail(1) + '/runs'
  const status = detail(1) + '/runs/' + id(99)
  const { api, calls } = await setup(t, { start: 'classes',
    custom: { [post]: () => limited(12), [status]: { status: 'PROCESSING' },
      ['POST ' + detail(2) + '/runs']: { run_id: id(101) } } })
  const run = n => api.tryCode(id(n), { language: 'cpp', source_code: 'synthetic', mode: 'RUN_TEST' }, crypto.randomUUID())
  await assert.rejects(run(1), { status: 429 })
  await assert.rejects(run(1), { status: 429 })
  assert.equal((await api.runStatus(id(1), id(99))).status, 'PROCESSING')
  await assert.rejects(api.mySubmission(id(1)), { code: 'NO_SUBMISSION' })
  assert.equal((await run(2)).run_id, id(101))
  assert.equal(calls.filter(path => path === post).length, 1)
})

test('P3-05 a 429 without a duration does not strand the next catalog page', async t => {
  const { requests, visit } = await setup(t, { size: 10, custom: { [receipt(1)]: () => limited() } })
  assert.match(text(), /Too many requests/)
  assert.ok(!button('Refresh').disabled)
  await visit('assignments?page=2')
  assert.match(text(), /Task 9/)
  assert.equal(requests.filter(path => path === receipt(1)).length, 1)
})

async function sharedRevision(t) {
  const screen = await setup(t, {
    size: 2, custom: alreadySent(2),
    transform: (row, n) => ({ ...row, class_id: id(110 + n), revision_id: id(201) }),
  })
  assert.equal(rows().length, 2)
  assert.match(rows()[1].textContent, /View receipt/)
  await screen.visit('classes')
  return screen
}

for (const source of ['IDE', 'Results']) {
  for (const status of [403, 404]) {
    test('P3-07 ' + source + ' receipt ' + status + ' invalidates only that delivery across navigation', async t => {
      const { api, data, requests, visit, calls } = await sharedRevision(t)
      data[receipt(2)] = () => fail(status, status === 403 ? 'FORBIDDEN' : 'NOT_FOUND')
      const signal = new AbortController().signal
      if (source === 'IDE') {
        const { loadSubmission } = await vite.ssrLoadModule('/src/features/student/submissions/loadSubmission.ts')
        await assert.rejects(loadSubmission(api, id(2), signal), { status })
      } else {
        const { readPage } = await vite.ssrLoadModule('/src/features/student/results/resultsV2.ts')
        data[detail(2) + '/result/me'] = () => fail(404, 'NOT_FOUND')
        const result = await readPage(api, id(2), 1, signal)
        assert.equal(result.rows[0].restricted, true)
      }
      const before = requests.length
      await visit('assignments')
      assert.deepEqual(requests.slice(before).sort(), [list, detail(1), receipt(2)].sort())
      assert.match(text(), /Assignments unavailable/)
      assert.doesNotMatch(text(), /Task 1|View receipt|View result/)
      assert.equal(rows().length, 0)
      await visit('classes')
      data[receipt(2)] = accepted
      const retry = requests.length
      await visit('assignments')
      assert.deepEqual(requests.slice(retry).sort(), [list, detail(1), receipt(2)].sort())
      assert.match(rows()[1].textContent, /View result/)
      await visit('classes')
      const restored = requests.length
      await visit('submit')
      assert.deepEqual(requests.slice(restored), [list])
      assert.ok(calls.every(call => call.startsWith('GET ')))
    })
  }
}

for (const [method, path, status, code] of [
  ['openAssignment', detail(2), 404, 'NOT_FOUND'],
  ['myResult', detail(2) + '/result/me', 403, 'FORBIDDEN'],
  ['mySubmission', receipt(2), 404, 'NO_SUBMISSION'],
]) {
  test('P3-07 ' + method + ' ' + code + ' requires fresh evidence before restoring submitted links', async t => {
    const { api, data, requests, visit } = await sharedRevision(t)
    data[path] = () => fail(status, code)
    await assert.rejects(api[method](id(2)), { status, code })
    data[receipt(2)] = missing
    const before = requests.length
    await visit('assignments')
    assert.deepEqual(requests.slice(before).sort(), [list, detail(1), receipt(2)].sort())
    assert.match(rows()[0].textContent, /View receipt/)
    assert.match(rows()[1].textContent, /Open editor/)
    assert.doesNotMatch(rows()[1].textContent, /View receipt|View result/)
  })
}

test('P3-07 a withdrawn recipient observed outside the catalog cannot regain stale confirmation', async t => {
  const { api, data, requests, visit } = await sharedRevision(t)
  const original = data[list]
  data[list] = original.filter(row => row.id !== id(2))
  await api.myDeliveries()
  data[list] = original
  data[receipt(2)] = missing
  const before = requests.length
  await visit('assignments')
  assert.deepEqual(requests.slice(before).sort(), [list, detail(1), receipt(2)].sort())
  assert.match(rows()[1].textContent, /Open editor/)
})

test('P3-07 a denial received after the list reopens removes the visible confirmation', async t => {
  const { api, data, visit, requests } = await sharedRevision(t)
  const late = Promise.withResolvers()
  data[receipt(2)] = () => late.promise
  const check = assert.rejects(api.mySubmission(id(2)), { status: 403 })
  await visit('assignments')
  const before = requests.length
  await act(async () => { late.resolve(fail(403, 'FORBIDDEN')); await check })
  assert.match(text(), /Assignments unavailable/)
  assert.doesNotMatch(text(), /View receipt|View result/)
  assert.equal(requests.length, before)
})

test('P3-07 a late denial wins over a receipt request already in flight on return', async t => {
  const late = Promise.withResolvers(), receiptRead = Promise.withResolvers()
  const { api, visit, requests, data } = await setup(t, { size: 2, start: 'classes', custom: {
    [receipt(1)]: accepted, [receipt(2)]: () => receiptRead.promise,
    [detail(2) + '/result/me']: () => late.promise,
  } })
  const signal = new AbortController().signal
  const check = assert.rejects(api.myResult(id(2), signal), { status: 403 })
  await visit('assignments')
  assert.ok(requests.includes(receipt(2)))
  await act(async () => { late.resolve(fail(403, 'FORBIDDEN')); await check })
  await act(async () => receiptRead.resolve(accepted))
  assert.match(text(), /Assignments unavailable/)
  assert.doesNotMatch(text(), /View receipt|View result/)
  await visit('classes')
  data[receipt(2)] = missing
  await visit('assignments')
  assert.equal(requests.filter(p => p === receipt(2)).length, 2)
  assert.match(rows()[1].textContent, /Open editor/)
})

for (const [status, code] of [[409, 'NOT_OPEN'], [404, undefined]]) {
  test('P3-07 hide the shared title on a denied receipt with ' + status + ' ' + (code ?? 'without code'), async t => {
    const { api, data, visit } = await sharedRevision(t)
    data[receipt(2)] = () => fail(status, code)
    await assert.rejects(api.mySubmission(id(2)), { status })
    await visit('assignments')
    assert.match(text(), /Assignments unavailable/)
    assert.equal(rows().length, 0)
  })
}

test('P3-07 another recipient check can withdraw a visible confirmation', async t => {
  const { api, data, visit } = await sharedRevision(t)
  await visit('assignments')
  data[list] = data[list].filter(row => row.id !== id(2))
  await act(async () => { await api.myDeliveries() })
  assert.ok(!one('a[href$="' + id(2) + '/result"]'))
})

test('P3-07 only a definitive denial invalidates history across screens', async t => {
  const { api, data, visit, requests } = await sharedRevision(t)
  data[detail(2) + '/result/me'] = () => fail(404, 'NOT_FOUND')
  await assert.rejects(api.myResult(id(2)), { status: 404 })
  data[receipt(1)] = () => fail(503, 'TEMPORARY')
  await assert.rejects(api.mySubmission(id(1)), { status: 503 })
  data[receipt(2)] = () => fail(429, 'LIMIT')
  await assert.rejects(api.mySubmission(id(2)), { status: 429 })
  const warm = requests.length
  await visit('submit')
  assert.deepEqual(requests.slice(warm), [list])
  await visit('classes')
  data[receipt(1)] = data[receipt(2)] = accepted
  const original = data[list]
  data[list] = () => fail(403, 'FORBIDDEN')
  await assert.rejects(api.myDeliveries(), { status: 403 })
  data[list] = original
  const before = requests.length
  await visit('submit')
  assert.deepEqual(requests.slice(before).sort(), [list, receipt(1), receipt(2)].sort())
})

test('P3-07 withdrawal during the first receipt read cancels it without another list GET', async t => {
  const receiptRead = Promise.withResolvers()
  const { api, data, requests, signals, visit } = await setup(t, {
    size: 1, custom: { [receipt(1)]: () => receiptRead.promise },
  })
  const pending = signals[requests.indexOf(receipt(1))]
  assert.ok(pending && !pending.aborted)
  const original = data[list]
  data[list] = []
  await act(async () => { await api.myDeliveries() })
  await act(async () => receiptRead.resolve(accepted))
  assert.equal(rows().length, 0)
  assert.doesNotMatch(text(), /Task 1|View receipt|View result/)
  assert.equal(pending.aborted, true)
  assert.equal(requests.filter(p => p === list).length, 2)
  await visit('classes')
  data[list] = original
  data[receipt(1)] = missing
  await visit('assignments')
  assert.equal(requests.filter(p => p === receipt(1)).length, 2)
  assert.match(rows()[0].textContent, /Open editor/)
})
