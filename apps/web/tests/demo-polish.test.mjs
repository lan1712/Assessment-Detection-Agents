import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => vite.close())
const drafts = () => vite.ssrLoadModule('/src/features/lecturer/assignments/v2/tabDraft.ts')
const delivery = () => vite.ssrLoadModule('/src/shared/delivery.ts')

function storage(t) {
  const values = new Map()
  const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    get length() { return values.size },
    key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  } })
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'sessionStorage', old)
    else delete globalThis.sessionStorage
  })
  return values
}

test('lecturer draft restores incomplete rubric, disabled template and permissions for its owner only', async t => {
  storage(t)
  const { blankDraft, tabDraft } = await drafts()
  const form = blankDraft()
  form.title = 'Tổng'
  form.statement = 'a < b'
  form.rubric[0].points = ''
  Object.assign(form.options[1], { enabled: false, template: 'fixed\npass', ranges: '2' })
  assert.ok(tabDraft('A').save(form))
  assert.deepEqual(tabDraft('A').read(), form)
  assert.equal(tabDraft('B').read(), null)
  tabDraft('A').clear()
  assert.equal(tabDraft('A').read(), null)
})

test('a full rubric round-trips and an invalid thirteenth row is never reported as saved', async t => {
  storage(t)
  const { blankDraft, tabDraft } = await drafts()
  const form = blankDraft()
  const draft = tabDraft('A')
  form.rubric = Array.from({ length: 12 }, () => ({ key: '', description: '', points: '' }))
  assert.equal(draft.save(form), true)
  assert.deepEqual(draft.read(), form)
  form.rubric.push(form.rubric[0])
  assert.equal(draft.save(form), false)
})

test('reject corrupt input, drop stale snapshots on quota failure and erase drafts on logout', async t => {
  const values = storage(t)
  const { blankDraft, tabDraft } = await drafts()
  const { clearIdeStorage, hasIdeDrafts } = await vite.ssrLoadModule('/src/shared/ideStorage.ts')
  const draft = tabDraft('A')
  draft.save(blankDraft())
  const key = [...values.keys()][0]
  values.set(key, JSON.stringify({ ...blankDraft(), options: [null, null] }))
  assert.equal(draft.read(), null)
  draft.save(blankDraft())
  const set = sessionStorage.setItem
  sessionStorage.setItem = () => { throw new Error('quota') }
  assert.equal(draft.save(blankDraft()), false)
  assert.equal(draft.read(), null)
  sessionStorage.setItem = set
  draft.save(blankDraft())
  values.set('other', 'keep')
  assert.ok(hasIdeDrafts())
  clearIdeStorage()
  assert.deepEqual([...values.keys()], ['other'])
})

test('delivery search respects Vietnamese titles and partial IDs without reordering or selecting', async () => {
  const { filterDeliveries, deliveryCode } = await delivery()
  const items = [{ id: '01-fa12345678', title: 'Đếm số' }, { id: '02-fe98765432', title: 'Đếm số' }]
  assert.deepEqual(filterDeliveries(items, ' DEM so '), items)
  assert.deepEqual(filterDeliveries(items, 'FE987'), [items[1]])
  assert.deepEqual(filterDeliveries(items, 'none'), [])
  assert.deepEqual(filterDeliveries(items, '  '), items)
  assert.equal(deliveryCode(items[0].id), '12345678')
  assert.notEqual(deliveryCode(items[0].id), deliveryCode(items[1].id))
})

test('Student navigation separates submissions and uses the results page title', async () => {
  const { studentNavigation } = await vite.ssrLoadModule('/src/app/navigation.ts')
  const group = studentNavigation.find(g => g.items.some(i => i.to === '/student/results'))
  assert.equal(group.label, 'Submissions')
  assert.equal(group.items.find(i => i.to === '/student/results').label, 'My results')
})
