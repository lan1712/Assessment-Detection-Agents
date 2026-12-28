import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import { act, createElement as h } from 'react'
import { MemoryRouter, Link, useNavigate, useLocation } from 'react-router'

const dom = new JSDOM('<main></main>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.Element = dom.window.Element
globalThis.HTMLAnchorElement = dom.window.HTMLAnchorElement
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(async () => {
  await vite.close()
  dom.window.close()
})

async function mount(t, initial = '/list') {
  const { ListNavigation, PagedResults } = await vite.ssrLoadModule('/src/shared/components/PagedResults.tsx')
  const { useListQuery } = await vite.ssrLoadModule('/src/shared/assignmentSearch.tsx')
  const moves = []
  dom.window.HTMLElement.prototype.scrollIntoView = function (options) { moves.push([this, options.block]) }
  function TestList() {
    const { pathname, key, state, search } = useLocation()
    const navigate = useNavigate()
    const query = useListQuery([])
    if (pathname === '/detail') return h('section', null,
      h('button', { id: 'back', onClick: () => navigate(-1) }, 'Back'),
      h(Link, { id: 'return', to: '/list' + state.listSearch, state: { listKey: state.listKey } }, 'Return'))
    return h('section', null,
      h('button', { id: 'filter', onClick: () => query.setSearch('đồ thị') }, 'Filter'),
      h(PagedResults, { key: query.requested, page: query.requested, pages: query.search ? 1 : 3, setPage: query.setPage },
        h(Link, { id: 'title', to: '/detail', state: { listSearch: search, listKey: key } }, 'Title'),
        h(Link, { id: 'row', to: '/detail', state: { listSearch: search, listKey: key } }, 'Assignment ' + query.requested)))
  }
  const root = createRoot(document.querySelector('main'))
  t.after(() => act(async () => root.unmount()))
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [initial] }, h(ListNavigation, null, h(TestList)))))
  return { moves, click: async selector => {
    const target = document.querySelector(selector)
    assert.ok(target, selector)
    target.focus()
    await act(async () => target.click())
  } }
}

test('explicit paging focuses the new results even on remount, filtering does not steal focus', async t => {
  const { moves, click } = await mount(t)
  assert.equal(moves.length, 0)
  assert.equal(document.querySelector('nav button').disabled, true)
  await click('nav button:last-child')
  assert.equal(document.querySelector('#row').textContent, 'Assignment 2')
  assert.equal(moves.length, 1)
  assert.equal(moves[0][0], document.activeElement)
  assert.equal(moves[0][1], 'start')
  assert.match(document.activeElement.getAttribute('aria-label'), /Page 2 of 3/)
  await click('#filter')
  assert.equal(document.activeElement.id, 'filter')
  assert.equal(document.querySelector('nav'), null)
  assert.equal(moves.length, 1)
})

for (const back of ['#back', '#return']) {
  test('returns to the originating link and page via ' + back, async t => {
    const { moves, click } = await mount(t, '/list?page=3')
    await click('#row')
    await click(back)
    assert.equal(document.activeElement.id, 'row')
    assert.equal(document.activeElement.textContent, 'Assignment 3')
    assert.equal(document.querySelector('nav button:last-child').disabled, true)
    assert.equal(moves.length, 1)
  })
}
