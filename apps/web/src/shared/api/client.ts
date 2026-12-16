import { ApiError } from './errors.ts'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL

const expiryListeners = new Set<(token: string) => void>()

export function onSessionExpired(token: string, expire: () => void) {
  function listener(rejectedToken: string) {
    if (rejectedToken === token) expire()
  }
  expiryListeners.add(listener)
  return () => { expiryListeners.delete(listener) }
}

type SessionHandler = {
  getToken(): string | null
  refresh(): Promise<string>
  expired(): void
  busy?(): boolean
}
let sessionHandler: SessionHandler | null = null
let sessionVersion = 0
let renewal: { handler: SessionHandler; promise: Promise<string> } | null = null
export function configureSession(handler: SessionHandler) {
  sessionHandler = handler
  sessionVersion++
  return () => { if (sessionHandler === handler) { sessionHandler = null; sessionVersion++ } }
}
function renew(handler: SessionHandler) {
  if (renewal?.handler === handler) return renewal.promise
  const promise = handler.refresh().catch(cause => {
    if (sessionHandler === handler && cause instanceof ApiError && cause.status === 401) handler.expired()
    throw cause
  }).finally(() => { if (renewal?.promise === promise) renewal = null })
  renewal = { handler, promise }
  return promise
}
function tokenClaims(token: string) {
  try { return JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number; sub?: string } } catch { return null }
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | Record<string, unknown> | null
  token?: string
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  if (!apiBaseUrl?.trim()) throw new ApiError('VITE_API_BASE_URL is not configured.', 0, 'API_NOT_CONFIGURED')

  const { token, body, headers: requestHeaders, ...requestOptions } = options
  const handler = path.startsWith('/api/v1/auth/') ? null : sessionHandler
  const version = sessionVersion
  if (handler?.busy?.()) throw new ApiError('Please wait for the account operation to finish.', 409, 'SESSION_CHANGED')
  let bearer = handler?.getToken() ?? token
  const subject = bearer ? tokenClaims(bearer)?.sub : undefined
  function ensureSession() {
    const current = handler?.getToken()
    if (version !== sessionVersion || handler?.busy?.() || (handler && subject && (!current || tokenClaims(current)?.sub !== subject))) throw new ApiError('Session changed.', 409, 'SESSION_CHANGED')
  }
  const oldSubject = token && tokenClaims(token)?.sub
  if (oldSubject && bearer && tokenClaims(bearer)?.sub !== oldSubject) throw new ApiError('Account changed. Please reload this page.', 409, 'SESSION_CHANGED')
  const expiry = bearer ? tokenClaims(bearer)?.exp : undefined
  if (handler && typeof expiry === 'number' && expiry * 1000 <= Date.now() + 30000) {
    bearer = await renew(handler)
    ensureSession()
  }
  const headers = new Headers(requestHeaders)
  headers.set('Accept', 'application/json')
  if (bearer) headers.set('Authorization', `Bearer ${bearer}`)

  let requestBody: BodyInit | null | undefined
  if (body && typeof body === 'object' && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof URLSearchParams)) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(body)
  } else {
    requestBody = body as BodyInit | null | undefined
  }

  const normalizedBaseUrl = apiBaseUrl === '/' ? '' : apiBaseUrl.replace(/\/$/, '')
  const send = async () => {
    const response = await fetch(`${normalizedBaseUrl}${path}`, { ...requestOptions, credentials: 'include', body: requestBody, headers })
    const text = await response.text()
    let payload: unknown
    try { payload = text ? JSON.parse(text) : undefined } catch { payload = text }
    return { response, payload }
  }
  let { response, payload } = await send()
  if (handler) ensureSession()
  const record = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null
  const expired = record && typeof record === 'object' && 'code' in record && record.code === 'TOKEN_EXPIRED'
  const safeRead = ['GET', 'HEAD'].includes((options.method ?? 'GET').toUpperCase())
  let renewed = false
  if (handler && response.status === 401 && expired) {
    const latest = handler.getToken()
    const next = latest && latest !== bearer ? latest : await renew(handler)
    ensureSession()
    renewed = true
    if (safeRead) {
      headers.set('Authorization', `Bearer ${next}`)
      ;({ response, payload } = await send())
      ensureSession()
    }
    // Never replay a mutation after dispatch. A fresh token is available for the next action.
  }
  if (response.status === 401 && bearer && (!renewed || safeRead)) {
    if (handler && sessionHandler === handler) handler.expired()
    for (const notify of expiryListeners) notify(bearer)
  }

  if (!response.ok) {
    const error = payload && typeof payload === 'object' && 'error' in payload ? payload.error : payload
    const record = error && typeof error === 'object' ? error as Record<string, unknown> : undefined
    const message = typeof record?.message === 'string' ? record.message : typeof record?.detail === 'string' ? record.detail : `Request failed (${response.status}).`
    const code = typeof record?.code === 'string' ? record.code : undefined
    throw new ApiError(message, response.status, code)
  }

  return payload as T
}
