import { apiRequest } from '../client.ts'
import { gradebookRows, jobPage, isUuid, reviewResult } from './response.ts'
import { joinedClass, studentDeliveries, receipt, runResult, studentAssignment, studentResult } from './student.ts'
import type * as V from './types.ts'

function uuid(value: string) {
  if (!isUuid(value)) throw new Error('Expected a UUID.')
  return value
}

const classroom = (id: string) => '/classes/' + uuid(id)
const revision = (id: string) => '/revisions/' + uuid(id)
const delivery = (id: string) => '/deliveries/' + uuid(id)
const submission = (id: string, sid: string) => delivery(id) + '/submissions/' + uuid(sid)

function jobFilters(query: V.JobQuery) {
  const { limit, cursor } = query
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) throw new Error('Invalid limit.')
  if (cursor !== undefined && (!cursor.length || cursor.length > 512)) throw new Error('Invalid cursor.')
  const params = new URLSearchParams()
  for (const name of ['stage', 'state', 'language', 'cursor', 'limit'] as const) {
    if (query[name] !== undefined) params.set(name, String(query[name]))
  }
  return params.size ? '?' + params : ''
}

// The caller owns the intent key: create once on confirmation, reuse only for the same action.
export function createV2Client(token: string) {
  if (!token.trim()) throw new Error('A session is required.')
  const request = <T>(path: string, method: string, body?: Record<string, unknown> | FormData,
    signal?: AbortSignal, key?: string) => apiRequest<T>('/api/v2' + path, {
      token, method, body, signal, cache: 'no-store',
      headers: method === 'POST' ? { 'Idempotency-Key': uuid(key ?? '') } : undefined,
    })
  const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, 'GET', undefined, signal)
  const post = <T>(path: string, key: string, body?: Record<string, unknown> | FormData) =>
    request<T>(path, 'POST', body, undefined, key)

  return {
    listClasses: (signal?: AbortSignal) => get<V.Classroom[]>('/classes', signal),
    createClass: (body: { name: string }, key: string) => post<V.Classroom>('/classes', key, body),
    editClass: (id: string, body: { name: string }) => request<V.Classroom>(classroom(id), 'PATCH', body),
    listMembers: (id: string, signal?: AbortSignal) => get<V.Member[]>(classroom(id) + '/members', signal),
    editMembers: (id: string, body: { action: 'ADD' | 'REMOVE'; student_codes: string[] }, key: string) =>
      post<{ affected: number }>(classroom(id) + '/members', key, body),
    issueJoinCode: (id: string, key: string) => post<{ join_code: string }>(classroom(id) + '/join-code', key),
    joinClass: (body: { join_code: string }, key: string) => post<V.Classroom>('/classes/join', key, body).then(joinedClass),

    listRevisions: (signal?: AbortSignal) => get<V.RevisionSummary[]>('/revisions', signal),
    createRevision: (body: V.CreateRevision, key: string) => post<V.RevisionIdentity>('/revisions', key, body),
    generateTests: (id: string, body: { count: number }, key: string) =>
      post<{ task_id: string }>(revision(id) + '/test-drafts', key, body),
    listTests: (id: string, signal?: AbortSignal) => get<V.TestList>(revision(id) + '/tests', signal),
    dropTest: (id: string, testId: string) =>
      request<{ removed: boolean }>(revision(id) + '/tests/' + uuid(testId), 'DELETE'),
    approveTests: (id: string, body: { test_ids: string[] }, key: string) =>
      post<{ revision_id: string }>(revision(id) + '/approve', key, body),

    listDeliveries: (id: string, signal?: AbortSignal) => get<V.Delivery[]>(classroom(id) + '/deliveries', signal),
    createDelivery: (body: V.CreateDelivery, key: string) => post<V.Delivery>('/deliveries', key, body),
    changeSchedule: (id: string, body: V.Schedule & { revision: number }) =>
      request<V.Delivery>(delivery(id) + '/schedule', 'PATCH', body),
    myDeliveries: (signal?: AbortSignal) => get<V.Delivery[]>('/deliveries/me', signal).then(studentDeliveries),
    openAssignment: (id: string, signal?: AbortSignal) =>
      get<V.StudentAssignment>(delivery(id), signal).then(studentAssignment),
    tryCode: (id: string, body: V.RunInput, key: string) =>
      post<{ run_id: string }>(delivery(id) + '/runs', key, body),
    runStatus: (id: string, runId: string, signal?: AbortSignal) =>
      get<V.RunResult>(delivery(id) + '/runs/' + uuid(runId), signal).then(runResult),
    submit(id: string, body: V.Submission, key: string) {
      const form = new FormData()
      form.set('language', body.language)
      form.set('file', body.file)
      return post<V.Receipt>(delivery(id) + '/submissions', key, form).then(receipt)
    },
    myResult: (id: string, signal?: AbortSignal) =>
      get<V.StudentResult>(delivery(id) + '/result/me', signal).then(studentResult),

    previewGrade: (id: string, signal?: AbortSignal) => get<V.GradePreview>(delivery(id) + '/grade-preview', signal),
    gradeNow: (id: string, body: { revision: number; confirm_close: true }, key: string) =>
      post<V.Batch>(delivery(id) + '/grade-now', key, body),
    getBatch: (id: string, signal?: AbortSignal) => get<V.BatchProgress>(delivery(id) + '/batch', signal),
    listJobs: (id: string, query: V.JobQuery = {}, signal?: AbortSignal) =>
      get<V.JobPage>(delivery(id) + '/jobs' + jobFilters(query), signal).then(jobPage),
    gradebook: (id: string, signal?: AbortSignal) =>
      get<V.GradebookRow[]>(delivery(id) + '/gradebook', signal).then(gradebookRows),
    pairs: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.Similarity>(submission(id, sid) + '/pairs', signal),
    source: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.Source>(submission(id, sid) + '/source', signal),
    viva: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.VivaQuestion[]>(submission(id, sid) + '/viva', signal),
    hold: (id: string, sid: string, body: { revision: number; hold: boolean }, key: string) =>
      post<{ revision: number; held: boolean }>(submission(id, sid) + '/hold', key, body),
    publish: (id: string, sid: string, body: V.Review, key: string) =>
      post<V.ReviewResult>(submission(id, sid) + '/review', key, body).then(reviewResult),
  }
}
