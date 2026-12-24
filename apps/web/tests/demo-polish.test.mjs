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

test('an unconfirmed save retains its request key on F5, never across accounts or after discard', async t => {
  storage(t)
  const { blankDraft, tabDraft } = await drafts()
  const form = { ...blankDraft(), saveKey: crypto.randomUUID(), rubricStep: true }
  const draft = tabDraft('A')
  draft.save(form)
  assert.equal(tabDraft('A').read().saveKey, form.saveKey)
  assert.equal(tabDraft('B').read(), null)
  draft.save({ ...form, saveKey: 'invalid' })
  assert.equal(draft.read().saveKey, undefined)
  draft.clear()
  assert.equal(draft.read(), null)
})

test('saved wizard progress survives F5, belongs to one lecturer/revision and never restores the create form', async t => {
  const values = storage(t)
  const { blankDraft, tabDraft, revisionProgress } = await drafts()
  const form = { ...blankDraft(), title: 'Sum', statement: 'Add', rubricStep: true }
  const draft = tabDraft('A')
  draft.save(form)
  assert.equal(draft.read().rubricStep, true)
  const progress = revisionProgress('A','R')
  assert.ok(progress.save({ form, step: 3, ids: ['one'] }))
  draft.clear()
  assert.equal(draft.read(), null)
  assert.deepEqual(revisionProgress('A','R').read().ids, ['one'])
  assert.equal(progress.read().step, 3)
  assert.equal(progress.read().form, undefined)
  assert.doesNotMatch([...values.values()].join(''), /statement/)
  assert.equal(revisionProgress('B','R').read(), null)
  assert.equal(revisionProgress('A','S').read(), null)
  const key = [...values.keys()][0]
  values.set(key, JSON.stringify({ step: 3, ids: [null], form }))
  assert.equal(progress.read(), null)
  progress.save({ form, step: 2, ids: [] })
  const { clearIdeStorage } = await vite.ssrLoadModule('/src/shared/ideStorage.ts')
  clearIdeStorage()
  assert.equal(progress.read(), null)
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

test('read-only assignment details distinguish rubric weights, total and enabled starter code', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { SavedDetails } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/SetupSteps.tsx')
  const revision = { title: 'Sum', statement: 'a < b',
    rubric: [{ key: 'logic', description: 'Logic', max_score: 7.5 },
      { key: 'style', description: 'Style', max_score: 2.5 }],
    languages: [{ language: 'cpp', template: 'int main() {}', editable_lines: [{ from_line: 1, to_line: 1 }] },
      { language: 'python', template: '', editable_lines: [] }] }
  const html = renderToStaticMarkup(createElement(SavedDetails, { revision, step: 3 }))
  assert.match(html, /a &lt; b/)
  assert.match(html, /7.5 points/)
  assert.match(html, /Total.*10 \/ 10/)
  assert.match(html, /Editable lines: 1/)
  assert.doesNotMatch(html, /not submitted|<input|<textarea/)
  assert.match(html, /Students can write freely/)
  assert.ok(html.indexOf('Logic') < html.indexOf('Style'))
})
