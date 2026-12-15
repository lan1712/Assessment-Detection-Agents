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

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | Record<string, unknown> | null
  token?: string
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  if (!apiBaseUrl?.trim()) throw new ApiError('VITE_API_BASE_URL is not configured.', 0, 'API_NOT_CONFIGURED')

  const { token, body, headers: requestHeaders, ...requestOptions } = options
  const headers = new Headers(requestHeaders)
  headers.set('Accept', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let requestBody: BodyInit | null | undefined
  if (body && typeof body === 'object' && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof URLSearchParams)) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(body)
  } else {
    requestBody = body as BodyInit | null | undefined
  }

  const normalizedBaseUrl = apiBaseUrl === '/' ? '' : apiBaseUrl.replace(/\/$/, '')
  const response = await fetch(`${normalizedBaseUrl}${path}`, { ...requestOptions, body: requestBody, headers })
  if (response.status === 401 && token) {
    for (const notify of expiryListeners) notify(token)
  }
  const responseText = await response.text()
  let payload: unknown
  try {
    payload = responseText ? JSON.parse(responseText) : undefined
  } catch {
    payload = responseText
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
