import type { CsrfResponse } from '@/types/health'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) {
    return null
  }
  const prefix = `${encodeURIComponent(name)}=`
  const parts = document.cookie.split(';')
  for (const part of parts) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length))
    }
  }
  return null
}

let csrfPromise: Promise<string> | null = null

export async function ensureCsrfToken(): Promise<string> {
  const existing = getCookie('csrftoken')
  if (existing) {
    return existing
  }
  if (!csrfPromise) {
    csrfPromise = fetch('/api/v1/auth/csrf/', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new ApiError('Failed to obtain CSRF token', res.status, 'CSRF_FETCH_FAILED')
        }
        const data = (await res.json()) as CsrfResponse
        return getCookie('csrftoken') || data.csrfToken
      })
      .finally(() => {
        csrfPromise = null
      })
  }
  return csrfPromise
}

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  idempotencyKey?: string
  skipAuthRedirect?: boolean
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase()
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')

  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }

  if (MUTATING_METHODS.has(method)) {
    const csrfToken = await ensureCsrfToken()
    headers.set('X-CSRFToken', csrfToken)
  }

  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey)
  }

  const response = await fetch(path, {
    ...options,
    method,
    headers,
    credentials: 'include',
    body:
      options.body === undefined
        ? undefined
        : options.body instanceof FormData
          ? options.body
          : JSON.stringify(options.body),
  })

  const contentType = response.headers.get('content-type') || ''
  const isJson = contentType.includes('application/json')
  const payload = isJson ? ((await response.json()) as Record<string, unknown>) : null

  if (!response.ok) {
    if (response.status === 401 && !options.skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler()
    }
    const errorObj = payload?.error as Record<string, unknown> | undefined
    const firstFieldError = extractFirstValidationError(payload)
    const message =
      (typeof errorObj?.message === 'string' && errorObj.message) ||
      (typeof payload?.detail === 'string' && payload.detail) ||
      firstFieldError ||
      `Request failed with status ${response.status}`
    const code =
      (typeof errorObj?.code === 'string' && errorObj.code) || 'HTTP_ERROR'
    throw new ApiError(message, response.status, code, errorObj?.details ?? payload)
  }

  return payload as T
}

function extractFirstValidationError(payload: Record<string, unknown> | null): string | null {
  if (!payload) {
    return null
  }
  for (const [field, value] of Object.entries(payload)) {
    if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
      return field === 'non_field_errors' ? value[0] : `${field}: ${value[0]}`
    }
    if (typeof value === 'string') {
      return value
    }
  }
  return null
}
