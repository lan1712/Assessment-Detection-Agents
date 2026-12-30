import { apiRequest } from '../client.ts'
import { ApiError } from '../errors.ts'
import { gradebookRows, jobPage, isUuid, invalid, reviewResult } from './response.ts'
import * as decode from './resources.ts'
import { runResult, studentAssignment, studentResult } from './student.ts'
import { submissionHistory } from './submissionHistory.ts'
import { retryAfter } from './retryAfter.ts'
import { pendingReads } from './pendingReads.ts'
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
  const { get, invalidate, recheck, replacePending, cancelReads, watch } = pendingReads((path, signal) => request(path, 'GET', undefined, signal))
  const history = submissionHistory()
  const waits = retryAfter()
  const rateLimitedGet = <T>(path: string, signal?: AbortSignal) =>
    waits.run('GET ' + path, () => get<T>(path, signal), signal)
  const post = <T>(path: string, key: string, body: Record<string, unknown> | FormData) =>
    request<T>(path, 'POST', body, undefined, key)

  const write = (path: string, method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>, key?: string) => {
    if (method === 'POST') uuid(key ?? '')
    return exclusiveWrite(token, path, () => request(path, method, body, undefined, key))
  }
  const changed = (...paths: string[]) => <T>(result: T) => {
    invalidate(...paths)
    return result
  }

  // A malformed success can arrive after the editor unmounts. Re-read only
  // the original request's list, without publishing an unverified write.
  const recheckInvalid = (path: string) => (cause: unknown): never => {
    if (cause instanceof ApiError && cause.code === 'INVALID_RESPONSE') recheck(path)
    throw cause
  }

  // The editor may have closed while the user reopened setup or details.
  const testUpdates = new Set<(revisionId: string, test: V.TestDraft) => void>()
  const testSaved = (id: string) => (result: V.TestWriteResponse) => {
    replacePending(revision(id) + '/tests')
    testUpdates.forEach(update => update(id, result.test))
    return result
  }

  // Classroom screens can apply the validated write response without reloading the roster.
  const submissions = new Set<(delivery: string) => void>()
  const classUpdates = new Set<(room: V.Classroom) => void>()
  const classSaved = (name: string, id?: string) => (value: unknown) => {
    const room = decode.classroom(value)
    if (room.name !== name.trim() || (id !== undefined && room.id !== id)) return invalid()
    invalidate('/classes')
    classUpdates.forEach(update => update(room))
    return room
  }

  return {
    submissionHistory: history.catalog,
    cancelReads() {
      history.reset()
      waits.clear()
      testUpdates.clear()
      classUpdates.clear()
      submissions.clear()
      cancelReads()
    },
    onClassSaved: (update: (room: V.Classroom) => void) => {
      classUpdates.add(update)
      return () => { classUpdates.delete(update) }
    },
    onStudentSubmitted: (update: (delivery: string) => void) => {
      submissions.add(update)
      return () => { submissions.delete(update) }
    },
    onStudentCatalogChange: (reload: () => void) => watch('/deliveries/me', reload),
    onClassesChange: (reload: () => void, mode: 'both' | 'unconfirmed' = 'both') =>
      watch('/classes', reload, mode),
    onTestsChange: (id: string, reload: () => void, update: (test: V.TestDraft) => void) => {
      const stop = watch(revision(id) + '/tests', reload)
      const listener = (revisionId: string, test: V.TestDraft) => {
        if (revisionId === id) update(test)
      }
      testUpdates.add(listener)
      return () => { stop(); testUpdates.delete(listener) }
    },
    onRevisionsChange: (reload: () => void) => watch('/revisions', reload),
    onMembersChange: (room: string, reload: () => void) => watch(classroom(room) + '/members', reload),
    onGradebookChange: (id: string, reload: () => void) => watch(delivery(id) + '/gradebook', reload),
    onScheduleChange: (room: string, reload: () => void, mode: 'confirmed' | 'both' = 'confirmed') =>
      watch(classroom(room) + '/deliveries', reload, mode),
    listClasses: (signal?: AbortSignal) => get<V.Classroom[]>('/classes', signal).then(decode.classes),
    createClass: (body: { name: string }, key: string) =>
      write('/classes', 'POST', body, key).then(classSaved(body.name)).catch(recheckInvalid('/classes')),
    editClass: (id: string, body: { name: string }) =>
      write(classroom(id), 'PATCH', body).then(classSaved(body.name, id)).catch(recheckInvalid('/classes')),
    listMembers: (id: string, signal?: AbortSignal) => get<V.Member[]>(classroom(id) + '/members', signal).then(decode.members),
    editMembers: (id: string, body: { action: 'ADD' | 'REMOVE'; student_codes: string[] }, key: string) =>
      write(classroom(id) + '/members', 'POST', body, key).then(decode.membership).then(changed(classroom(id) + '/members')),
    // A zero-byte stream still enters the Worker's JSON parser. Send an explicit empty object.
    issueJoinCode: (id: string, key: string) =>
      write(classroom(id) + '/join-code', 'POST', {}, key).then(decode.joinCode),
    joinClass: (body: { join_code: string }, key: string) =>
      write('/classes/join', 'POST', body, key).then(decode.classroom).then(changed('/classes', '/deliveries/me')),

    listRevisions: (signal?: AbortSignal) => get<V.RevisionSummary[]>('/revisions', signal).then(decode.revisions),
    getRevision: (id: string, signal?: AbortSignal) =>
      get<V.RevisionDetail>(revision(id), signal).then(data => decode.revisionDetail(data, id)),
    createRevision: (body: V.CreateRevision, key: string) =>
      write('/revisions', 'POST', body, key).then(decode.revision).then(changed('/revisions')),
    createManualTest: (id: string, manual: V.ManualCase, key: string) => {
      const path = revision(id) + '/test-drafts'
      return exclusiveWrite(token, path, () => post(path, key, { manual }).then(decode.manualTest))
        .then(changed(revision(id) + '/tests'))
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
      }).then(changed(revision(id) + '/tests'))
    },
    listTests: (id: string, signal?: AbortSignal) => get<V.TestList>(revision(id) + '/tests', signal).then(decode.tests),
    editTest: (id: string, testId: string, { version, input, expected_output, visibility }: V.EditTestRequest) => {
      const path = revision(id) + '/tests/' + uuid(testId)
      return exclusiveWrite(token, path, () => request(path, 'PATCH', { version, input, expected_output, visibility })
        .then(data => decode.testWrite(data, testId, version, false)))
        .then(testSaved(id))
    },
    verifyTest: (id: string, testId: string, { version }: V.VerifyTestRequest, key: string) => {
      const path = revision(id) + '/tests/' + uuid(testId)
      return exclusiveWrite(token, path, () => post(path + '/verify', key, { version })
        .then(data => decode.testWrite(data, testId, version, true)))
        .then(testSaved(id))
    },
    dropTest: (id: string, testId: string) =>
      write(revision(id) + '/tests/' + uuid(testId), 'DELETE', {}).then(decode.removal).then(changed(revision(id) + '/tests')),
    approveTests: (id: string, body: { test_ids: string[] }, key: string) =>
      write(revision(id) + '/approve', 'POST', body, key).then(decode.approval)
        // Reloading the revision remounts the test list. Don't start a second list refresh here.
        .then(result => {
          if (result.revision_id !== id) return invalid()
          replacePending(revision(id) + '/tests')
          return result
        }).then(changed('/revisions', revision(id))),

    listDeliveries: (id: string, signal?: AbortSignal) => get<V.Delivery[]>(classroom(id) + '/deliveries', signal).then(decode.deliveries),
    createDelivery: (body: V.CreateDelivery, key: string) => {
      const path = classroom(body.class_id) + '/deliveries'
      return write('/deliveries', 'POST', body, key).then(value =>
        decode.savedDelivery(value, body, body)).then(changed(path)).catch(recheckInvalid(path))
    },
    changeSchedule: (id: string, body: V.Schedule & { revision: number }, current: V.Delivery) => {
      const path = classroom(current.class_id) + '/deliveries'
      return write(delivery(id) + '/schedule', 'PATCH', body).then(value => {
        const row = decode.savedDelivery(value, current, body)
        if (row.id !== id || row.revision !== body.revision + 1) return invalid()
        invalidate(path, delivery(id) + '/grade-preview')
        return row
      }).catch(recheckInvalid(path))
    },
    myDeliveries: (signal?: AbortSignal) =>
      rateLimitedGet<V.Delivery[]>('/deliveries/me', signal).then(decode.deliveries)
        .then(history.retain, history.rejected('list')),
    assignmentRetryAfter: (id: string) => waits.remaining('GET ' + delivery(id)),
    openAssignment: (id: string, signal?: AbortSignal) =>
      rateLimitedGet<V.StudentAssignment>(delivery(id), signal).then(studentAssignment, history.rejected('assignment', id)),
    tryCode: (id: string, body: V.RunInput, key: string) => {
      const path = delivery(id) + '/runs'
      return waits.run('POST ' + path, () => write(path, 'POST', body, key)).then(decode.run)
    },
    runStatus: (id: string, runId: string, signal?: AbortSignal) =>
      rateLimitedGet<V.RunResult>(delivery(id) + '/runs/' + uuid(runId), signal).then(runResult),
    submitRetryAfter: (id: string) => waits.remaining('POST ' + delivery(id) + '/submissions'),
    submit(id: string, body: V.Submission, key: string) {
      const form = new FormData()
      form.set('language', body.language)
      form.set('file', body.file)
      const path = delivery(id) + '/submissions'
      return waits.run('POST ' + path, () =>
        exclusiveWrite(token, path, () => post<V.Receipt>(path, key, form).then(decode.receipt)))
        .then(changed(path + '/me')).then(receipt => {
          submissions.forEach(update => update(id))
          return receipt
        })
    },
    mySubmission: (id: string, signal?: AbortSignal) =>
      rateLimitedGet<V.Receipt>(delivery(id) + '/submissions/me', signal).then(decode.receipt, history.rejected('receipt', id)),
    myResult: (id: string, signal?: AbortSignal) =>
      rateLimitedGet<V.StudentResult>(delivery(id) + '/result/me', signal).then(studentResult, history.rejected('result', id)),

    previewGrade: (id: string, signal?: AbortSignal) => get<V.GradePreview>(delivery(id) + '/grade-preview', signal).then(decode.preview),
    gradeNow: (id: string, body: { revision: number; confirm_close: true }, key: string, room?: string, expectedCount?: number) => {
      const affected = [delivery(id) + '/gradebook', delivery(id) + '/batch', delivery(id) + '/grade-preview']
      if (room) affected.push(classroom(room) + '/deliveries')
      return write(delivery(id) + '/grade-now', 'POST', body, key).then(decode.batch)
        .then(batch => {
          if (batch.delivery_id !== id || (expectedCount !== undefined && batch.accepted_count !== expectedCount)) invalid()
          return batch
        })
        .then(changed(...affected))
    },
    getBatch: (id: string, signal?: AbortSignal) => rateLimitedGet<V.BatchProgress>(delivery(id) + '/batch', signal).then(decode.progress),
    listJobs: (id: string, query: V.JobQuery = {}, signal?: AbortSignal) =>
      rateLimitedGet<V.JobPage>(delivery(id) + '/jobs' + jobFilters(query), signal).then(jobPage),
    gradebook: (id: string, signal?: AbortSignal) =>
      get<V.GradebookRow[]>(delivery(id) + '/gradebook', signal).then(gradebookRows),
    pairs: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.Similarity>(submission(id, sid) + '/pairs', signal).then(decode.similarity),
    source: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.Source>(submission(id, sid) + '/source', signal).then(decode.source),
    viva: (id: string, sid: string, signal?: AbortSignal) =>
      get<V.VivaQuestion[]>(submission(id, sid) + '/viva', signal).then(decode.viva),
    hold: (id: string, sid: string, body: { revision: number; hold: boolean }, key: string) =>
      write(submission(id, sid) + '/hold', 'POST', body, key).then(decode.hold)
        .then(result => result.held === body.hold && result.revision > body.revision ? result : invalid())
        .then(changed(delivery(id) + '/gradebook', delivery(id) + '/batch')),
    regrade(id: string, sid: string, revision: number, key: string) {
      const path = submission(id, sid) + '/regrade'
      return exclusiveWrite(token, path, () => post<{ status: 'PENDING_REVIEW'; revision: number }>(path, key, { revision }))
        .then(result => result?.status === 'PENDING_REVIEW' && Number.isInteger(result.revision) &&
          result.revision > revision ? result : invalid())
        .then(changed(delivery(id) + '/gradebook', delivery(id) + '/batch'))
    },
    publish(id: string, sid: string, body: V.Review, key: string, proposal?: number) {
      const path = submission(id, sid) + '/review'
      return exclusiveWrite(token, path, () => post<V.ReviewResult>(path, key, body).then(reviewResult))
        .then(result => {
          if (body.decision === 'REVOKE') return result.status === 'REVOKED' ? result : invalid()
          const expected = body.decision === 'ADJUST' ? body.final_score : proposal
          if (result.status !== 'PUBLISHED' || (expected !== undefined && result.final_score !== expected)) invalid()
          return result
        })
        .then(changed(delivery(id) + '/gradebook', delivery(id) + '/batch'))
    },
  }
}
