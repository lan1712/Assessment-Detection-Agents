import { parseClasses, type Room } from './classes.ts'
import { parseDemo, optionsFor, languages, type Assignment, type Demo } from './languages.ts'

export const roomsKey = 'codentity.mock.classes.v1'
export const demoKey = 'codentity.mock.language-workspace.v1'
export const scheduleKey = 'codentity.mock.deliveries.v1'

const example: Assignment = {
  id: 'sum', format: 'TEXT', owner: '', title: 'Sum two integers', statement: 'Read two integers from one line and print their sum.',
  languages: optionsFor([...languages], { cpp: '#include <iostream>\nint main() {\n    // Your solution\n}', python: 'a, b = map(int, input().split())\n# Your solution' })
    .map(option => {
      const line = option.language === 'cpp' ? 3 : 2
      return { ...option, editable_lines: [{ from_line: line, to_line: line }] }
    })
}

export function migrateRooms(shared: Storage, tab: Storage) {
  const raw = tab.getItem(roomsKey)
  if (!raw) return
  const current = parseClasses(shared.getItem(roomsKey))
  const missing = parseClasses(raw).filter(old => !current.some(row => row.id === old.id))
  shared.setItem(roomsKey, JSON.stringify([...current, ...missing]))
  tab.removeItem(roomsKey)
}

export function updateRooms(shared: Storage, update: (rows: Room[]) => Room[]) {
  const next = update(parseClasses(shared.getItem(roomsKey)))
  shared.setItem(roomsKey, JSON.stringify(next))
  return next
}

export function migrateDemo(shared: Storage, tab: Storage) {
  const raw = tab.getItem(demoKey)
  if (!raw) return
  const old = parseDemo(raw)
  if (!old.items.length && !old.receipts.length) return
  const data = parseDemo(shared.getItem(demoKey) ?? '{"items":[],"receipts":[]}')
  const items = [...data.items, ...old.items.filter(a => !data.items.some(b => b.id === a.id))]
  const receipts = [...data.receipts, ...old.receipts.filter(a =>
    !data.receipts.some(b => b.assignmentId === a.assignmentId && b.student === a.student))]
  shared.setItem(demoKey, JSON.stringify({ items, receipts }))
  tab.setItem(demoKey, JSON.stringify({ items: [], receipts: [], drafts: old.drafts }))
}

export function readDemo(): Demo {
  const raw = localStorage.getItem(demoKey)
  const tab = sessionStorage.getItem(demoKey)
  const data = raw ? parseDemo(raw) : { items: [example], receipts: [] }
  // Upgrade only the original built-in sample, never infer permissions for lecturer templates.
  for (const item of data.items) {
    if (item.id !== example.id || item.owner !== '') continue
    for (const option of item.languages) {
      const seed = example.languages.find(o => o.language === option.language && o.template === option.template)
      if (seed && !option.editable_lines.length) option.editable_lines = seed.editable_lines
    }
  }
  return { ...data, drafts: tab ? parseDemo(tab).drafts : [] }
}

export function saveDrafts(drafts: Demo['drafts']) {
  sessionStorage.setItem(demoKey, JSON.stringify({ items: [], receipts: [], drafts }))
}

export function saveShared({ items, receipts }: Demo) {
  localStorage.setItem(demoKey, JSON.stringify({ items, receipts }))
  window.dispatchEvent(new Event('mock-workspace-change'))
}

export function watchStore(refresh: () => void) {
  function handle(event: StorageEvent) {
    if (event.key === null || [roomsKey, demoKey, scheduleKey].includes(event.key)) refresh()
  }
  window.addEventListener('storage', handle)
  window.addEventListener('mock-workspace-change', refresh)
  return () => {
    window.removeEventListener('storage', handle)
    window.removeEventListener('mock-workspace-change', refresh)
  }
}

export function withStoreLock<T>(run: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request('codentity.mock.workspace', run) : Promise.resolve().then(run)
}
