import test from 'node:test'
import assert from 'node:assert/strict'
import * as drafts from '../src/features/student/submissions/solution.ts'

const row = { id: 'd1', revision_id: 'r1' }
const cpp = { language: 'cpp', template: '', editable_lines: [] }
const py = { language: 'python', template: 'locked\npass', editable_lines: [{ from_line: 2, to_line: 2 }] }
const configs = [cpp, py]

function tab(t) {
  const data = new Map([['unrelated', 'preserve']])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    get length() { return data.size }, key: i => [...data.keys()][i],
    setItem: (key, value) => data.set(key, value), getItem: key => data.get(key) ?? null,
    removeItem: key => data.delete(key),
  } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })
  return data
}

test('IDE restores both languages only for the same account, delivery and revision', t => {
  const data = tab(t)
  assert.equal(typeof drafts.solutionDrafts, 'function')
  const store = drafts.solutionDrafts('alice', row)
  assert.ok(store.save(cpp, {0:'int main() {}'}))
  assert.ok(store.save(py, {1:''}))
  const restored = drafts.solutionDrafts('alice', row).restore(configs)
  assert.equal(restored.index, 1)
  assert.deepEqual(restored.edits, {cpp:{0:'int main() {}'}, python:{1:''}})
  for (const other of [drafts.solutionDrafts('bob', row), drafts.solutionDrafts('alice', {...row,id:'d2'}),
    drafts.solutionDrafts('alice', {...row,revision_id:'r2'})]) assert.deepEqual(other.restore(configs).edits, {})
  store.save(py, {})
  assert.deepEqual(store.restore(configs).edits, {cpp:{0:'int main() {}'}})
  store.clear()
  assert.deepEqual([...data.keys()], ['unrelated'])
})

test('IDE rejects changed locked lines, oversized code and storage failure', t => {
  tab(t)
  const store = drafts.solutionDrafts('alice', row)
  store.save(py, {1:'print(1)'})
  assert.deepEqual(store.restore([{...py, template:'different\npass'}]).edits, {})
  assert.equal(store.save(cpp, {0:'x'.repeat(262145)}), false)
  Object.defineProperty(globalThis, 'sessionStorage', {get() { throw new Error('blocked') }})
  assert.equal(store.save(py, {1:'print(2)'}), false)
  assert.deepEqual(store.restore(configs).edits, {})
  assert.doesNotThrow(() => store.clear())
})

test('logout cleanup removes only IDE records across multiple assignments', async t => {
  const data = tab(t)
  const { hasIdeDrafts, clearIdeStorage } = await import('../src/shared/ideStorage.ts')
  const first = drafts.solutionDrafts('alice', row)
  first.select('cpp')
  assert.equal(hasIdeDrafts(), false)
  first.save(cpp, {0:'one'})
  const other = drafts.solutionDrafts('alice', {...row, id:'other'})
  other.save(py, {1:'two'})
  first.clear()
  assert.equal(hasIdeDrafts(), true)
  assert.deepEqual(other.restore(configs).edits, {python:{1:'two'}})
  clearIdeStorage()
  assert.equal(hasIdeDrafts(), false)
  assert.deepEqual([...data.keys()], ['unrelated'])
})
