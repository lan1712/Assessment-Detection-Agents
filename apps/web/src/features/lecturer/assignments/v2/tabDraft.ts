import { initialAuthoring } from '../../../../mocks/authoring.ts'
import { languages } from '../../../../shared/api/v2/types.ts'
import { idePrefix } from '../../../../shared/ideStorage.ts'
import { statementHtml } from '../../../../shared/components/problem-editor/statement.ts'

export function blankDraft() {
  return {
    title: '', statement: '', richHtml: undefined as string | undefined, rubric: initialAuthoring().rubric,
    options: languages.map(language => ({ language, enabled: true, template: '', ranges: '' })),
  }
}

type Form = ReturnType<typeof blankDraft>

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
        return { ...form, richHtml: form.richHtml }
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
