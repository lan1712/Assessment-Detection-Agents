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
const { createRoot } = await import('react-dom/client')
const vite = await createServer({
  configFile: false, envDir: false, define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(async () => { await vite.close(); window.close() })
const { default: Workspace } = await vite.ssrLoadModule('/src/features/lecturer/gradebook/V2Gradebook.tsx')
const { DeliveryForm } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/DeliveryForm.tsx')
const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
const { TimeZoneProvider } = await vite.ssrLoadModule('/src/i18n/TimeZoneProvider.tsx')
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const rooms = Array.from({ length: 100 }, (_, i) => ({
  id: id(i + 1), name: i === 97 ? 'Điện tử 098' : i === 1 || i === 2 ? 'Duplicate' : 'Room ' + (i + 1),
}))
const room = rooms[0]
const revision = { title: 'Tìm kiếm', revision_id: id(130), assessment_id: id(140), approved: true, version: 3 }
const row = { id: id(501), class_id: room.id, revision_id: revision.revision_id, revision: 97, mode: 'MANUAL',
  status: 'OPEN', opens_at: '2026-01-01T00:00:00Z', deadline_at: '2098-03-04T09:00:00Z' }
const path = '/classes/' + room.id + '/deliveries'
const members = '/classes/' + room.id + '/members'
const patch = '/deliveries/' + row.id + '/schedule'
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
const selectRevision = async () => {
  await click('Assign')
  await click(one('dialog .delivery-choice'))
}

async function openEdit() {
  await click(one('tbody .delivery-actions'))
  await click('Edit schedule')
}

test('delivery filters and details use loaded data and only link to the correct gradebook', async t => {
  const initial = Array.from({ length: 10 }, (_, i) => ({ ...row, id: id(i+501), status: i === 9 ? 'GRADING' : 'OPEN' }))
  const { reads, writes } = await setup(t, { initial })
  await change('select[aria-label="Filter by status"]', 'GRADING')
  assert.equal(all('tbody tr').length, 1)
  await change('input[placeholder="Title or delivery ID"]', '#00000510')
  await click(one('tbody .delivery-title'))
  assert.equal(one('dialog a').getAttribute('href'), '/lecturer/gradebook?class='+room.id+'&delivery='+id(510))
  assert.equal(button('Edit schedule'), undefined)
  await click('Close')
  assert.equal(reads.length, 3)
  assert.equal(writes.length, 0)
})

test('approved chooser pages locally, keeps the chosen revision and reuses the roster on review', async t => {
  const { data, reads } = await setup(t)
  data['/revisions'] = Array.from({length: 100}, (_, i) => ({...revision, revision_id: id(1000+i), title:'Exercise '+i}))
  await click('Refresh deliveries')
  const count = reads.length
  await click('Assign')
  assert.equal(all('dialog .delivery-choice').length, 6)
  await click('Next assignment page')
  assert.match(one('dialog .delivery-choice').textContent, /Exercise 6/)
  await change('dialog input[type=search]', 'Exercise 98')
  assert.equal(all('dialog .delivery-choice').length, 1)
  assert.equal(reads.length, count)
  await click(one('dialog .delivery-choice'))
  await click('Review')
  assert.match(dialog().textContent, /Exercise 98/)
  assert.deepEqual(reads.slice(count), [members])
})
const error = (status, code) => Response.json({ code, message: 'internal' }, { status })

async function setup(t, { view = 'deliveries', query = '', initial = [row] } = {}) {
  const data = {
    '/classes': rooms,
    '/revisions': [revision, { ...revision, revision_id: id(131), title: 'Private draft', approved: false },
      { ...revision, revision_id: id(132), title: 'Another assignment' }],
    [path]: initial, [members]: [{ student_id: id(900), student_code: '001', display_name: 'Sample' }],
    ['/deliveries/' + row.id + '/gradebook']: [],
  }
  const reads = [], writes = []
  const handlers = {}
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const route = url.slice('/api/v2'.length)
    if (init.method === 'GET') reads.push(route)
    else writes.push({ path: route, method: init.method, key: new Headers(init.headers).get('Idempotency-Key'), body: JSON.parse(init.body) })
    if (handlers[route]) return handlers[route]()
    if (route === '/deliveries') return Response.json({ ...row, ...writes.at(-1).body, id: id(666) })
    if (route === patch) return Response.json({ ...row, ...writes.at(-1).body, revision: 98 })
    return Response.json(data[route] ?? [])
  })
  const api = createV2Client('synthetic')
  const root = createRoot(one('main'))
  t.after(() => act(async () => root.unmount()))
  let location, navigate
  function Screen() {
    location = useLocation()
    navigate = useNavigate()
    return view === 'author' ? h(DeliveryForm, { api, revision: revision.revision_id, title: revision.title })
      : h(Workspace, { api, deliveries: location.pathname === '/lecturer/deliveries', evidence: view === 'viva', jobs: view === 'jobs' })
  }
  const render = (show = true) => act(async () => root.render(show
    ? h(MemoryRouter, { initialEntries: ['/lecturer/' + view + query] }, h(TimeZoneProvider, null, h(Screen))) : null))
  await render()
  return { reads, writes, data, handlers, location: () => location, api, render, go: to => act(async () => navigate(to)) }
}

test('Back and Forward restore the delivery list per entry without leaking search or refetching', async t => {
  const initial = Array.from({ length: 12 }, (_, i) => ({ ...row, id: id(501 + i) }))
  const { go, reads, location } = await setup(t, { initial })
  const search = '.schedule-toolbar input'
  const status = '.schedule-toolbar select'
  await change(search, 'tim kiem')
  await change(status, 'OPEN')
  await click('Next delivery page')
  const checkList = () => {
    assert.equal(one(search).value, 'tim kiem')
    assert.equal(one(status).value, 'OPEN')
    assert.equal(all('tbody tr').length, 4)
    assert.match(one('.delivery-title').textContent, /00000509/)
    assert.equal(location().search, '')
  }
  checkList()
  await click(one('.delivery-title'))
  await click(one('dialog a'))
  assert.equal(location().search, '?class=' + room.id + '&delivery=' + id(509))
  assert.equal(JSON.stringify(location().state)?.includes('tim kiem'), false)
  await go(-1)
  checkList()
  await go(1)
  assert.match(one('.gb-picker').textContent, /00000509/)
  await click(one('.gb-picker'))
  assert.equal(all('dialog .gb-choice').length, 8)
  await change('dialog input[type=search]', '00000509')
  assert.equal(all('dialog .gb-choice').length, 1)
  await act(async () => one('dialog').dispatchEvent(new window.Event('cancel', { cancelable: true })))
  await go(-1)
  checkList()
  assert.equal(reads.filter(p => p === path).length, 1)
  assert.equal(reads.filter(p => p === '/revisions').length, 1)
  await click('Change class')
  await click(all('dialog .directory-row')[1])
  assert.equal(one(search).value, '')
  assert.equal(one(status).value, '')
  await go(-1)
  checkList()
  await go('/lecturer/deliveries')
  assert.equal(one(search).value, '')
  assert.equal(one(status).value, '')
  assert.equal(all('tbody tr').length, 8)
})

test('Back clamps the delivery page when a refreshed schedule has fewer rows', async t => {
  const initial = Array.from({ length: 10 }, (_, i) => ({ ...row, id: id(501 + i) }))
  const { data, go } = await setup(t, { initial })
  await change('.schedule-toolbar select', 'OPEN')
  await click('Next delivery page')
  await click('Change class')
  await click(all('dialog .directory-row')[1])
  data[path] = [row]
  await go(-1)
  assert.equal(one('.schedule-toolbar select').value, 'OPEN')
  assert.equal(all('tbody tr').length, 1)
  assert.match(one('.delivery-title').textContent, /00000501/)
  assert.equal(button('Next delivery page'), undefined)
})

for (const changeSearch of [false, true]) {
  test('late revision titles ' + (changeSearch ? 'respect a newer search' : 'restore scroll after Back'), async t => {
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const scrolls = []
    t.mock.method(window, 'scrollTo', (_, y) => scrolls.push(y))
    const { handlers, data, go } = await setup(t)
    window.scrollY = 380
    t.after(() => { window.scrollY = 0 })
    await click(one('.delivery-title'))
    await click(one('dialog a'))
    window.scrollY = 0
    now += 31_000
    const pending = Promise.withResolvers()
    handlers['/revisions'] = () => pending.promise
    await go(-1)
    assert.ok(one('.schedule-toolbar input'))
    assert.deepEqual(scrolls, [])
    if (changeSearch) await change('.schedule-toolbar input', 'another')
    await act(async () => pending.resolve(Response.json(data['/revisions'])))
    await new Promise(resolve => window.requestAnimationFrame(resolve))
    assert.deepEqual(scrolls, changeSearch ? [] : [380])
  })
}

test('class picker searches 100 rooms locally and switching drops all dependent IDs', async t => {
  const { reads, location } = await setup(t, { query: '?class=' + room.id + '&delivery=' + row.id + '&submission=obsolete' })
  assert.equal(reads.length, 3)
  await click('Change class')
  assert.equal(all('dialog .directory-row').length, 10)
  assert.match(dialog().textContent, /Duplicate · ID 000002/)
  await click('Next class page')
  await change('dialog input[type=search]', 'dien tu')
  assert.equal(all('dialog .directory-row').length, 1)
  assert.equal(reads.length, 3)
  await click(one('dialog .directory-row'))
  assert.equal(location().search, '?class=' + rooms[97].id)
  assert.equal(reads.length, 4)
  assert.equal(reads.at(-1), '/classes/' + rooms[97].id + '/deliveries')
  assert.ok(!dialog())
})

for (const view of ['gradebook', 'viva', 'jobs']) {
  test(view + ' can recover from an inaccessible class without fetching its schedule', async t => {
    const { reads } = await setup(t, { view, query: '?class=missing' })
    assert.deepEqual(reads, ['/classes'])
    assert.match(text(), /Class no longer available/)
    await click('Change class')
    await click(all('dialog .directory-row')[1])
    assert.match(text(), /Duplicate · ID 000002/)
    assert.ok(!reads.includes(path))
  })
}

test('eight deliveries per page, scoped to the current class, search before slicing', async t => {
  const initial = Array.from({ length: 9 }, (_, i) => ({ ...row, id: id(501 + i) }))
  const { reads } = await setup(t, { initial: [...initial, { ...row, id: id(888), class_id: id(2) }] })
  assert.equal(all('tbody tr').length, 8)
  await click('Next delivery page')
  assert.equal(all('tbody tr').length, 1)
  await change('input[placeholder="Title or delivery ID"]', '00000501')
  assert.equal(all('tbody tr').length, 1)
  await click('Assign')
  assert.equal(all('dialog .delivery-choice').length, 2)
  await change('input[placeholder="Search approved assignments"]', 'tim kiem')
  assert.equal(all('dialog .delivery-choice').length, 1)
  assert.doesNotMatch(text(), /Private draft/)
  assert.equal(reads.length, 3)
})

test('review and POST agree on the selected time zone when the deadline crosses midnight', async t => {
  window.localStorage.setItem('codentity:time-zone', 'Asia/Tokyo')
  t.after(() => window.localStorage.removeItem('codentity:time-zone'))
  const { writes } = await setup(t)
  await selectRevision()
  const [start, end] = all('dialog input[type=datetime-local]')
  await change(start, '2090-01-09T21:00')
  await change(end, '2090-01-10T01:00')
  await click('Review')
  assert.match(dialog().textContent, /Asia\/Tokyo/)
  assert.match(dialog().textContent, /10\/01\/2090 01:00/)
  await click('Confirm delivery')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].body.opens_at, '2090-01-09T12:00:00.000Z')
  assert.equal(writes[0].body.deadline_at, '2090-01-09T16:00:00.000Z')
})

test('edit schedule converts its zoned wall clock to UTC and rejects a repeated hour', async t => {
  window.localStorage.setItem('codentity:time-zone', 'America/New_York')
  t.after(() => window.localStorage.removeItem('codentity:time-zone'))
  const { writes } = await setup(t)
  await openEdit()
  const input = one('dialog input[type=datetime-local]')
  assert.match(input.value, /^2098-03-04T04:00/)
  await change(input, '2098-11-02T01:30')
  await click('Save schedule')
  assert.equal(writes.length, 0)
  assert.match(dialog().textContent, /unambiguous/)
  await change(input, '2098-11-02T02:30')
  await click('Save schedule')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].body.deadline_at, '2098-11-02T07:30:00.000Z')
})

test('a device time zone change refreshes the list without reinterpreting a partially edited deadline', async t => {
  let device = 'Asia/Tokyo'
  const proto = Intl.DateTimeFormat.prototype
  const resolved = proto.resolvedOptions
  t.mock.method(proto, 'resolvedOptions', function () {
    return { ...resolved.call(this), timeZone: device }
  })
  const { writes, reads } = await setup(t)
  await openEdit()
  const input = one('dialog input[type=datetime-local]')
  await change(input, '2098-03-04T19:15')
  const initialReads = reads.length
  device = 'UTC'
  await act(async () => window.dispatchEvent(new window.Event('focus')))
  assert.equal(reads.length, initialReads)
  assert.match(one('tbody').textContent, /04\/03\/2098 09:00/)
  assert.match(input.closest('label').textContent, /Asia\/Tokyo/)
  assert.match(input.value, /^2098-03-04T19:15/)
  await click('Save schedule')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].body.deadline_at, '2098-03-04T10:15:00.000Z')
})

test('review uses a single roster GET, actual revision ID, local dates and one keyed POST for double submit', async t => {
  const { writes, reads } = await setup(t)
  await selectRevision()
  assert.ok(dialog())
  assert.match(dialog().textContent, /1 student\b/)
  assert.doesNotMatch(dialog().textContent, /97 students/)
  const [open, due] = all('dialog input[type=datetime-local]')
  await change(open, '2090-01-09T08:00')
  await change(due, '2090-01-08T09:00')
  await click('Review')
  assert.match(dialog().textContent, /deadline must/i)
  await change(due, '2090-01-10T09:00')
  await change('dialog select', 'AUTO')
  await click('Review')
  assert.match(dialog().textContent, /already assigned/)
  assert.match(dialog().textContent, /09\/01\/2090 08:00/)
  assert.match(dialog().textContent, /10\/01\/2090 09:00/)
  assert.match(dialog().textContent, /Automatic/)
  await click('Edit')
  await click('Review')
  const confirm = button('Confirm delivery')
  await act(async () => { confirm.click(); confirm.click() })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].path, '/deliveries')
  assert.ok(writes[0].key)
  assert.deepEqual(writes[0].body, { class_id: room.id, revision_id: revision.revision_id,
    opens_at: new Date('2090-01-09T08:00').toISOString(), deadline_at: new Date('2090-01-10T09:00').toISOString(), mode: 'AUTO' })
  assert.deepEqual(reads.slice(3), [members, path])
  assert.match(text(), /Assigned to Room 1/)
})


test('empty roster blocks delivery and retry only retries a failed roster read', async t => {
  const { handlers, reads, writes } = await setup(t)
  handlers[members] = () => error(503, 'UNAVAILABLE')
  await selectRevision()
  handlers[members] = () => Response.json([])
  await click('Retry')
  assert.match(dialog().textContent, /No recipients/)
  assert.equal(button('Review'), undefined)
  assert.deepEqual(reads.slice(3), [members, members])
  assert.equal(writes.length, 0)
})

for (const code of ['NO_RECIPIENTS', 'INVALID_REQUEST']) {
  test('server rejects changed recipients at confirmation with ' + code, async t => {
    const { handlers, writes } = await setup(t)
    handlers['/deliveries'] = () => error(422, code)
    await selectRevision()
    await click('Review')
    await click('Confirm delivery')
    assert.equal(writes.length, 1)
    assert.match(dialog().textContent, /students|members/i)
    assert.equal(button('Confirm delivery'), undefined)
    assert.doesNotMatch(text(), /Assigned to Room 1/)
  })
}

test('successful create followed by failed read keeps receipt and offers GET only', async t => {
  const { handlers, writes, reads } = await setup(t)
  await selectRevision()
  await click('Review')
  handlers[path] = () => error(503, 'UNAVAILABLE')
  await click('Confirm delivery')
  assert.match(text(), /Assigned to Room 1/)
  assert.equal(button('Confirm delivery'), undefined)
  delete handlers[path]
  await click('Retry')
  assert.deepEqual(reads.slice(3), [members, path, path])
  assert.equal(writes.length, 1)
})

test('a lost POST response never replays the write and offers a readback', async t => {
  const { handlers, writes, reads } = await setup(t)
  await selectRevision()
  await click('Review')
  handlers['/deliveries'] = () => { throw new TypeError('lost response') }
  await click('Confirm delivery')
  assert.match(text(), /not confirm|unconfirmed/i)
  assert.equal(button('Confirm delivery'), undefined)
  await click('Check deliveries')
  assert.equal(writes.length, 1)
  assert.deepEqual(reads.slice(3), [members, path])
})

test('a schedule conflict closes the stale editor and reads the updated version once', async t => {
  const { data, handlers, reads, writes } = await setup(t)
  await openEdit()
  await change('dialog select', 'AUTO')
  data[path] = [{ ...row, revision: 98, mode: 'AUTO' }]
  handlers[patch] = () => error(409, 'STALE_PREVIEW')
  await click('Save schedule')
  assert.match(text(), /changed.*review/i)
  assert.ok(!dialog())
  assert.deepEqual(reads.slice(3), [path])
  assert.deepEqual(writes[0].body, { revision: 97, deadline_at: new Date(row.deadline_at).toISOString(), mode: 'AUTO' })
  await openEdit()
  assert.equal(one('dialog select').value, 'AUTO')
  assert.equal(writes.length, 1)
})

test('a closed delivery is not editable and a failed PATCH readback only retries GET', async t => {
  const { handlers, writes, reads } = await setup(t, { initial: [row, { ...row, id: id(502), status: 'CLOSED' }] })
  await click(all('tbody .delivery-actions')[1])
  assert.equal(button('Edit schedule'), undefined)
  await click('Close')
  await openEdit()
  await change('dialog select', 'AUTO')
  handlers[path] = () => error(503, 'UNAVAILABLE')
  await click('Save schedule')
  assert.match(text(), /Schedule updated/)
  delete handlers[path]
  await click('Retry')
  assert.deepEqual(reads.slice(3), [path, path])
  assert.equal(writes.length, 1)
})

test('approved assignment detail shares the picker and ignores duplicate deliveries from another class', async t => {
  const { reads } = await setup(t, { view: 'author', initial: [{ ...row, class_id: id(2) }] })
  await click('Select a class')
  await click(one('dialog .directory-row'))
  assert.doesNotMatch(text(), /Assign again/)
  await click('Assign to class')
  await click('Review')
  assert.doesNotMatch(dialog().textContent, /already assigned/)
  assert.deepEqual(reads, ['/classes', path, members])
})


test('Escape closes a picker containing a search without switching class', async t => {
  const { reads } = await setup(t)
  await click('Change class')
  await change('dialog input', '098')
  await act(async () => {
    one('dialog input').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true }))
  })
  assert.ok(!dialog())
  assert.equal(reads.length, 3)
})

test('closing an uncertain POST retrieves the committed delivery before a second review', async t => {
  const { data, reads, writes, handlers } = await setup(t, { initial: [] })
  handlers['/deliveries'] = () => { data[path] = [row]; throw new TypeError('response lost') }
  await selectRevision()
  await click('Review')
  await click('Confirm delivery')
  await click('Close')
  assert.deepEqual(reads.slice(3), [members, path])
  await selectRevision()
  await click('Review')
  assert.match(dialog().textContent, /already assigned/)
  assert.equal(writes.length, 1)
})

test('refresh and schedule conflict preserve the delivery page and query', async t => {
  const initial = Array.from({ length: 9 }, (_, i) => ({ ...row, id: id(501 + i) }))
  const { handlers } = await setup(t, { initial })
  await click('Next delivery page')
  await click('Refresh deliveries')
  assert.equal(all('tbody tr').length, 1)
  await change('input[placeholder="Title or delivery ID"]', '00000501')
  await openEdit()
  await change('dialog select', 'AUTO')
  handlers[patch] = () => error(409, 'STALE_PREVIEW')
  await click('Save schedule')
  assert.equal(one('input[placeholder="Title or delivery ID"]').value, '00000501')
  assert.equal(all('tbody tr').length, 1)
})

for (const view of ['author', 'deliveries']) {
  test(view + ' does not reopen a stale form after another delivery is created', async t => {
    const { api, reads } = await setup(t, { view, initial: [] })
    if (view === 'author') {
      await click('Select a class')
      await click(one('dialog .directory-row'))
      await click('Assign to class')
    } else await selectRevision()
    await change('dialog select', 'AUTO')
    await click('Review')
    await act(async () => { await api.createDelivery(row, crypto.randomUUID()) })
    assert.ok(!dialog())
    assert.match(text(), /changed.*review/i)
    assert.equal(reads.filter(p => p === members).length, 1)
  })
}

test('a second click on the original Review control cannot confirm the assignment', async t => {
  const { writes } = await setup(t)
  await selectRevision()
  const original = button('Review')
  await click(original)
  await click(original)
  assert.equal(writes.length, 0)
  assert.ok(button('Confirm delivery'))
})

test('the deadline is rechecked at confirmation and a different revision does not trigger a duplicate warning', async t => {
  const { writes } = await setup(t, { initial: [{ ...row, revision_id: id(133) }] })
  await selectRevision()
  await click('Review')
  assert.doesNotMatch(dialog().textContent, /already assigned/)
  t.mock.method(Date, 'now', () => Date.parse('2099-01-01T00:00:00Z'))
  await click('Confirm delivery')
  assert.equal(writes.length, 0)
  assert.match(dialog().textContent, /deadline must/i)
})

test('the approved assignment view also prevents repeat POST after a failed schedule read', async t => {
  const { reads, handlers, writes } = await setup(t, { view: 'author', initial: [] })
  await click('Select a class')
  await click(one('dialog .directory-row'))
  await click('Assign to class')
  await click('Review')
  handlers[path] = () => error(503, 'UNAVAILABLE')
  await click('Confirm delivery')
  assert.match(text(), /Assigned to Room 1/)
  assert.doesNotMatch(text(), /changed.*review/i)
  delete handlers[path]
  await click('Retry')
  assert.deepEqual(reads, ['/classes', path, members, path, path])
  assert.equal(writes.length, 1)
  assert.equal(button('Assign again'), undefined)
})

test('a wrong mode on create never reports success and checks the original schedule', async t => {
  const { handlers, reads, writes } = await setup(t, { initial: [] })
  await selectRevision()
  await change('dialog select', 'AUTO')
  await click('Review')
  handlers['/deliveries'] = () => Response.json({ ...row, ...writes[0].body, revision: 0, mode: 'MANUAL' })
  await click('Confirm delivery')
  assert.doesNotMatch(text(), /Assigned to Room/)
  assert.match(text(), /not confirm|unconfirmed/i)
  assert.ok(!dialog())
  assert.deepEqual(reads.slice(3), [members, path])
  assert.equal(writes.length, 1)
})

test('a stale revision on PATCH re-reads once without replay or false success', async t => {
  const { handlers, reads, writes } = await setup(t)
  await openEdit()
  await change('dialog select', 'AUTO')
  handlers[patch] = () => Response.json({ ...row, mode: 'AUTO' })
  await click('Save schedule')
  assert.doesNotMatch(text(), /Schedule updated/)
  assert.match(text(), /Update not confirmed/)
  assert.deepEqual(reads.slice(3), [path])
  assert.equal(writes.length, 1)
})

test('a mismatched delivery from the approved assignment also reconciles the original class', async t => {
  const { handlers, reads, writes } = await setup(t, { view: 'author', initial: [] })
  await click('Select a class')
  await click(one('dialog .directory-row'))
  await click('Assign to class')
  await click('Review')
  handlers['/deliveries'] = () => Response.json({ ...row, ...writes[0].body, class_id: id(2) })
  await click('Confirm delivery')
  assert.match(text(), /not confirm/i)
  assert.deepEqual(reads, ['/classes', path, members, path])
  assert.ok(!dialog())
  assert.equal(writes.length, 1)
})

for (const method of ['POST', 'PATCH']) {
  for (const view of ['deliveries', 'gradebook', 'author']) {
    test('P3-08 late mismatched ' + method + ' rechecks the reopened ' + view + ' once', async t => {
      const create = method === 'POST'
      const { api, render, handlers, data, reads, writes } = await setup(t, { view, initial: create ? [] : [row] })
      const late = Promise.withResolvers()
      handlers[create ? '/deliveries' : patch] = () => late.promise
      const { class_id, revision_id, opens_at, deadline_at } = row
      const save = create
        ? api.createDelivery({ class_id, revision_id, opens_at, deadline_at, mode: 'AUTO' }, crypto.randomUUID())
        : api.changeSchedule(row.id, { revision: row.revision, mode: 'AUTO', deadline_at }, row)
      await render(false)
      await render()
      if (view === 'author') {
        await click('Select a class')
        await click(one('dialog .directory-row'))
      } else if (view === 'deliveries') await change('input[placeholder="Title or delivery ID"]', 'tim')
      const before = reads.filter(p => p === path).length
      data[path] = [{ ...row, mode: 'AUTO', revision: row.revision + 1 }]
      await act(async () => {
        late.resolve(Response.json({ ...row, class_id: rooms[1].id }, { status: create ? 201 : 200 }))
        await assert.rejects(save, { code: 'INVALID_RESPONSE' })
      })
      assert.equal(reads.filter(p => p === path).length, before + 1)
      assert.ok(!reads.includes('/classes/' + rooms[1].id + '/deliveries'))
      assert.equal(writes.length, 1)
      assert.doesNotMatch(text(), /Assigned to Room|Schedule updated/)
      if (view === 'deliveries') assert.equal(one('input[placeholder="Title or delivery ID"]').value, 'tim')
      if (view === 'deliveries') assert.match(one('tbody').textContent, /Automatic/)
      if (view === 'author') assert.match(text(), /AUTO/)
    })
  }
}

test('P3-08 an unconfirmed schedule change cannot refresh the class named in the bad response', async t => {
  const { api, handlers, reads, writes, location } = await setup(t)
  const late = Promise.withResolvers()
  handlers[patch] = () => late.promise
  const save = api.changeSchedule(row.id, { revision: row.revision, mode: 'AUTO', deadline_at: row.deadline_at }, row)
  await click('Change class')
  await click(all('dialog .directory-row')[1])
  const selected = location().search
  const before = reads.length
  await act(async () => {
    late.resolve(Response.json({ ...row, class_id: rooms[1].id, mode: 'AUTO', revision: row.revision + 1 }))
    await assert.rejects(save, { code: 'INVALID_RESPONSE' })
  })
  assert.equal(selected, '?class=' + rooms[1].id)
  assert.equal(location().search, selected)
  assert.equal(reads.length, before)
  assert.equal(writes.length, 1)
  assert.doesNotMatch(text(), /Schedule updated/)
})
