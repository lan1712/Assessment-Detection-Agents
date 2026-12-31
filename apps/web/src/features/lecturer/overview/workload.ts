import { useEffect, useMemo, useState } from 'react'
import type { V2Client } from '../../../app/workspace.ts'
import type { Delivery, RevisionSummary } from '../../../shared/api/v2/types.ts'
import { dateInput } from '../../../shared/timeZone.ts'

export const limits = { classes: 5, checks: 5, jobs: 5, due: 3, library: 5 }

export function latest(rows: RevisionSummary[]) {
  const map = new Map<string, RevisionSummary>()
  for (const item of rows) {
    if ((map.get(item.assessment_id)?.version ?? -1) < item.version) map.set(item.assessment_id, item)
  }
  return [...map.values()]
}

export function schedule(rows: Delivery[], now: number, zone: string) {
  const day = dateInput(now, zone).slice(0,10)
  const open = rows.filter(d => d.status === 'OPEN' && Date.parse(d.opens_at) <= now && Date.parse(d.deadline_at) > now)
  const byDeadline = (a: Delivery, b: Delivery) => Date.parse(a.deadline_at) - Date.parse(b.deadline_at)
  const due = open.filter(d => dateInput(d.deadline_at, zone).startsWith(day)).sort(byDeadline)
  const checks = rows.filter(d => d.status === 'GRADING' ||
    (d.status === 'CLOSED' && d.mode === 'MANUAL' && Date.parse(d.deadline_at) <= now)).sort(byDeadline)
  // Revoking a published result can return an archived row to review.
  checks.push(...rows.filter(d => d.status === 'COMPLETED').sort((a,b) => byDeadline(b,a)))
  return { open, due, checks }
}

export const kinds = ['grade', 'review', 'viva'] as const
export type Kind = typeof kinds[number]

export async function counts(api: V2Client, id: string, signal: AbortSignal) {
  const totals = { grade: 0, review: 0, viva: 0 }
  for (const row of await api.gradebook(id, signal)) {
    if (row.status === 'SUBMITTED') totals.grade++
    if (row.status === 'PENDING_REVIEW') totals.review++
    if (row.status === 'MEET_LECTURER') totals.viva++
  }
  return totals
}

async function preview(api: V2Client, id: string, signal: AbortSignal) {
  const result = await api.previewGrade(id, signal)
  if (result.delivery_id !== id || result.received > result.eligible) throw new Error('Unexpected delivery')
  return result
}

async function deliveries(api: V2Client, id: string, signal: AbortSignal) {
  const rows = await api.listDeliveries(id, signal)
  if (rows.some(row => row.class_id !== id)) throw new Error('Unexpected class')
  return rows
}
const classes = (api: V2Client, _: string, signal: AbortSignal) => api.listClasses(signal)
const revisions = (api: V2Client, _: string, signal: AbortSignal) => api.listRevisions(signal)
export const sources = { classes, revisions, deliveries, preview, counts }

// Keep only visible keys. Retain in-flight requests for unchanged IDs on class updates.
export function useBatch<T>(api: V2Client, load: (api: V2Client, id: string, signal: AbortSignal) => Promise<T>,
  ids: string[], refresh: number, retain = false) {
  const [state, setState] = useState<{ api: V2Client; refresh: number; data: Map<string,T | null> }>()
  const key = ids.join(',')
  const [requests] = useState(() => new Map<string, AbortController>())
  useEffect(() => () => {
    requests.forEach(controller => controller.abort())
    requests.clear()
  }, [requests, api, refresh, load])
  useEffect(() => {
    const wanted = new Set(key ? key.split(',') : [])
    for (const [id, controller] of requests) {
      if (!wanted.has(id)) {
        controller.abort()
        requests.delete(id)
      }
    }
    setState(old => ({ api, refresh, data: new Map(old?.api === api && (retain || old.refresh === refresh)
      ? [...old.data].filter(([id]) => wanted.has(id)) : []) }))
    for (const id of wanted) {
      if (requests.has(id)) continue
      const controller = new AbortController()
      requests.set(id, controller)
      const save = (value: T | null) => {
        if (!controller.signal.aborted) setState(prev => prev && ({ ...prev, data: new Map(prev.data).set(id, value) }))
      }
      void load(api, id, controller.signal).then(save, () => save(null))
    }
  }, [api, load, key, refresh, requests, retain])
  const values = useMemo(() => {
    const data = state?.api === api && (retain || state.refresh === refresh) ? state.data : undefined
    return key ? key.split(',').map(id => data?.get(id)) : []
  }, [api, key, refresh, retain, state])
  return { values, loading: values.includes(undefined), error: values.includes(null) }
}
