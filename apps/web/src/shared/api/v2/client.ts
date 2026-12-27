import { apiRequest } from '../client.ts'
import { ApiError } from '../errors.ts'
import { gradebookRows, jobPage, isUuid, reviewResult } from './response.ts'
import * as decode from './resources.ts'
import { runResult, studentAssignment, studentResult } from './student.ts'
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

// Separate client instances in this tab can share a session. Never let a second
// action inherit the first one's receipt or decision, even with a new intent key.
const pendingWrites = new Map<string, Set<string>>()

async function exclusiveWrite<T>(token: string, path: string, send: () => Promise<T>): Promise<T> {
  const target = path.toLowerCase()
  const sessions = pendingWrites.get(target) ?? new Set<string>()
  if (sessions.has(token)) throw new ApiError('This action is already in progress.', 409, 'WRITE_IN_PROGRESS')
  sessions.add(token)
  pendingWrites.set(target, sessions)
  try {
    return await send()
  } catch (error) {
    if (error instanceof TypeError)
      throw new TypeError('Connection lost. Check the latest status before trying again.')
    throw error
  } finally {
    sessions.delete(token)
    if (!sessions.size) pendingWrites.delete(target)
  }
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
  const post = <T>(path: string, key: string, body: Record<string, unknown> | FormData) =>
    request<T>(path, 'POST', body, undefined, key)

  return {
    listClasses: (signal?: AbortSignal) => get<V.Classroom[]>('/classes', signal).then(decode.classes),
    createClass: (body: { name: string }, key: string) => post<V.Classroom>('/classes', key, body).then(decode.classroom),
    editClass: (id: string, body: { name: string }) => request<V.Classroom>(classroom(id), 'PATCH', body).then(decode.classroom),
    listMembers: (id: string, signal?: AbortSignal) => get<V.Member[]>(classroom(id) + '/members', signal).then(decode.members),
    editMembers: (id: string, body: { action: 'ADD' | 'REMOVE'; student_codes: string[] }, key: string) =>
      post<{ affected: number }>(classroom(id) + '/members', key, body).then(decode.membership),
    // A zero-byte stream still enters the Worker's JSON parser. Send an explicit empty object.
    issueJoinCode: (id: string, key: string) => post<{ join_code: string }>(classroom(id) + '/join-code', key, {}).then(decode.joinCode),
    joinClass: (body: { join_code: string }, key: string) => post<V.Classroom>('/classes/join', key, body).then(decode.classroom),

    listRevisions: (signal?: AbortSignal) => get<V.RevisionSummary[]>('/revisions', signal).then(decode.revisions),
    getRevision: (id: string, signal?: AbortSignal) =>
      get<V.RevisionDetail>(revision(id), signal).then(data => decode.revisionDetail(data, id)),
    createRevision: (body: V.CreateRevision, key: string) => post<V.RevisionIdentity>('/revisions', key, body).then(decode.revision),
    createManualTest: (id: string, manual: V.ManualCase, key: string) => {
      const path = revision(id) + '/test-drafts'
      return exclusiveWrite(token, path, () => post(path, key, { manual }).then(decode.manualTest))
    },
    generateTests: (id: string, body: { count: number }, key: string, syntheticStatement?: string) => {
      const path = revision(id) + '/test-drafts'
      return exclusiveWrite(token, path, async () => {
        if (syntheticStatement === undefined) return post(path, key, body).then(decode.task)
        const text = syntheticStatement.trim()
        if (!text) throw new Error('A confirmed synthetic statement is required.')
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
        const approval = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
        return apiRequest('/api/v2' + path, {
          token, method: 'POST', body, cache: 'no-store',
          headers: { 'Idempotency-Key': uuid(key), 'X-Gemini-Synthetic': approval },
        }).then(decode.task)
      })
    },
    listTests: (id: string, signal?: AbortSignal) => get<V.TestList>(revision(id) + '/tests', signal).then(decode.tests),
    editTest: (id: string, testId: string, { version, input, expected_output, visibility }: V.EditTestRequest) => {
      const path = revision(id) + '/tests/' + uuid(testId)
      return exclusiveWrite(token, path, () => request(path, 'PATCH', { version, input, expected_output, visibility })
        .then(data => decode.testWrite(data, testId, version, false)))
    },
    verifyTest: (id: string, testId: string, { version }: V.VerifyTestRequest, key: string) => {
      const path = revision(id) + '/tests/' + uuid(testId)
      return exclusiveWrite(token, path, () => post(path + '/verify', key, { version })
        .then(data => decode.testWrite(data, testId, version, true)))
    },
    dropTest: (id: string, testId: string) =>
      request<{ removed: boolean }>(revision(id) + '/tests/' + uuid(testId), 'DELETE', {}).then(decode.removal),
    approveTests: (id: string, body: { test_ids: string[] }, key: string) =>
      post<{ revision_id: string }>(revision(id) + '/approve', key, body).then(decode.approval),

    listDeliveries: (id: string, signal?: AbortSignal) => get<V.Delivery[]>(classroom(id) + '/deliveries', signal).then(decode.deliveries),
    createDelivery: (body: V.CreateDelivery, key: string) => post<V.Delivery>('/deliveries', key, body).then(decode.delivery),
    changeSchedule: (id: string, body: V.Schedule & { revision: number }) =>
      request<V.Delivery>(delivery(id) + '/schedule', 'PATCH', body).then(decode.delivery),
    myDeliveries: (signal?: AbortSignal) => get<V.Delivery[]>('/deliveries/me', signal).then(decode.deliveries),
    openAssignment: (id: string, signal?: AbortSignal) =>
      get<V.StudentAssignment>(delivery(id), signal).then(studentAssignment),
    tryCode: (id: string, body: V.RunInput, key: string) =>
      post<{ run_id: string }>(delivery(id) + '/runs', key, body).then(decode.run),
    runStatus: (id: string, runId: string, signal?: AbortSignal) =>
      get<V.RunResult>(delivery(id) + '/runs/' + uuid(runId), signal).then(runResult),
    submit(id: string, body: V.Submission, key: string) {
      const form = new FormData()
      form.set('language', body.language)
      form.set('file', body.file)
      const path = delivery(id) + '/submissions'
      return exclusiveWrite(token, path, () => post<V.Receipt>(path, key, form).then(decode.receipt))
    },
    mySubmission: (id: string, signal?: AbortSignal) =>
      get<V.Receipt>(delivery(id) + '/submissions/me', signal).then(decode.receipt),
    myResult: (id: string, signal?: AbortSignal) =>
      get<V.StudentResult>(delivery(id) + '/result/me', signal).then(studentResult),

    previewGrade: (id: string, signal?: AbortSignal) => get<V.GradePreview>(delivery(id) + '/grade-preview', signal).then(decode.preview),
    gradeNow: (id: string, body: { revision: number; confirm_close: true }, key: string) =>
      post<V.Batch>(delivery(id) + '/grade-now', key, body).then(decode.batch),
    getBatch: (id: string, signal?: AbortSignal) => get<V.BatchProgress>(delivery(id) + '/batch', signal).then(decode.progress),
    listJobs: (id: string, query: V.JobQuery = {}, signal?: AbortSignal) =>
      get<V.JobPage>(delivery(id) + '/jobs' + jobFilters(query), signal).then(jobPage),
    gradebook: (id: string, signal?: AbortSignal) =>
      get<V.GradebookRow[]>(delivery(id) + '/gradebook', signal).then(gradebookRows),
    pairs: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.Similarity>(submission(id, sid) + '/pairs', signal).then(decode.similarity),
    source: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.Source>(submission(id, sid) + '/source', signal).then(decode.source),
    viva: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.VivaQuestion[]>(submission(id, sid) + '/viva', signal).then(decode.viva),
    hold: (id: string, sid: string, body: { revision: number; hold: boolean }, key: string) =>
      post<{ revision: number; held: boolean }>(submission(id, sid) + '/hold', key, body).then(decode.hold),
    regrade(id: string, sid: string, revision: number, key: string) {
      const path = submission(id, sid) + '/regrade'
      return exclusiveWrite(token, path, () => post<{ status: 'PENDING_REVIEW'; revision: number }>(path, key, { revision }))
    },
    publish(id: string, sid: string, body: V.Review, key: string) {
      const path = submission(id, sid) + '/review'
      return exclusiveWrite(token, path, () => post<V.ReviewResult>(path, key, body).then(reviewResult))
    },
  }
}
