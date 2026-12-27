import { initialAuthoring } from '../../../../mocks/authoring.ts'
import { languages } from '../../../../shared/api/v2/types.ts'
import { idePrefix } from '../../../../shared/ideStorage.ts'
import { statementHtml } from '../../../../shared/components/problem-editor/statement.ts'

// Only restore keys issued by crypto.randomUUID() for a pending save.
const saveKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function blankDraft() {
  return {
    title: '', statement: '', richHtml: undefined as string | undefined, rubric: initialAuthoring().rubric,
    rubricStep: false, saveKey: undefined as string | undefined,
    options: languages.map(language => ({ language, enabled: true, template: '', ranges: '' })),
  }
}

export type Form = ReturnType<typeof blankDraft>

// The editor owns the current content, even when the lecturer clears it.
export function draftStatement({ statement, richHtml }: Form) {
  return richHtml === undefined
    ? { format: 'TEXT' as const, statement }
    : { format: 'HTML' as const, statement: statementHtml(richHtml, 'HTML') }
}

// A work in progress may not yet pass the stricter server submission rules.
function valid(form: Form) {
  return typeof form?.title === 'string' && form.title.length <= 160 &&
    typeof form.statement === 'string' && form.statement.length <= 20000 &&
    (form.richHtml === undefined || typeof form.richHtml === 'string') &&
    Array.isArray(form.rubric) && form.rubric.length > 0 && form.rubric.length <= 12 &&
    form.rubric.every(r => typeof r?.key === 'string' && typeof r.points === 'string' &&
      typeof r.description === 'string') &&
    Array.isArray(form.options) && form.options.length === languages.length &&
    form.options.every((o, i) => o?.language === languages[i] && typeof o.enabled === 'boolean' &&
      typeof o.template === 'string' && typeof o.ranges === 'string')
}

export function tabDraft(userId: string) {
  // Reuse the IDE namespace so expiry and logout remove these drafts too.
  const key = idePrefix + 'lecturer:' + JSON.stringify(userId)
  function clear() {
    try { sessionStorage.removeItem(key) } catch { /* Storage may be disabled. */ }
  }
  return {
    clear,
    read(): Form | null {
      try {
        const form = JSON.parse(sessionStorage.getItem(key) ?? 'null')
        if (!valid(form)) return null
        if (form.richHtml !== undefined) form.richHtml = statementHtml(form.richHtml, 'HTML')
        return { ...form, richHtml: form.richHtml, rubricStep: form.rubricStep === true,
          saveKey: typeof form.saveKey === 'string' && saveKeyPattern.test(form.saveKey) ? form.saveKey : undefined }
      } catch { return null }
    },
    save(form: Form) {
      if (!valid(form)) return false
      try {
        sessionStorage.setItem(key, JSON.stringify(form))
        return true
      } catch {
        clear()
        return false
      }
    },
  }
}

type Progress = { step: number; ids: string[] }

// Separate confirmed revisions from editable drafts. Never cache test contents.
export function revisionProgress(userId: string, revision: string) {
  const key = idePrefix + 'revision:' + JSON.stringify([userId, revision]) + ':active'
  return {
    read(): Progress | null {
      try {
        const item = JSON.parse(sessionStorage.getItem(key) ?? 'null')
        if (![0, 1, 2, 3].includes(item?.step) || !Array.isArray(item.ids) ||
          item.ids.length > 10 || !item.ids.every((id: unknown) => typeof id === 'string') ||
          new Set(item.ids).size !== item.ids.length) return null
        return { step: item.step, ids: item.ids }
      } catch { return null }
    },
    save(progress: Progress) {
      try {
        sessionStorage.setItem(key, JSON.stringify({ step: progress.step, ids: progress.ids }))
        return true
      } catch {
        try { sessionStorage.removeItem(key) } catch { /* Storage disabled. */ }
        return false
      }
    },
  }
}
