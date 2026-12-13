import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiRequest, ApiError, getCookie } from '@/services/apiClient'

describe('apiClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(document, 'cookie', {
      writable: true,
      value: '',
    })
  })

  it('reads cookies by name cleanly', () => {
    document.cookie = 'other=123; csrftoken=test-csrf-token-value'
    expect(getCookie('csrftoken')).toBe('test-csrf-token-value')
    expect(getCookie('missing')).toBeNull()
  })

  it('sends credentials include and X-CSRFToken on POST requests', async () => {
    document.cookie = 'csrftoken=abc123token'
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const result = await apiRequest<{ ok: boolean }>('/api/v1/demo/', {
      method: 'POST',
      body: { name: 'Item' },
      idempotencyKey: 'idem-1',
    })

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0]
    expect(init?.credentials).toBe('include')
    const headers = init?.headers as Headers
    expect(headers.get('X-CSRFToken')).toBe('abc123token')
    expect(headers.get('Idempotency-Key')).toBe('idem-1')
  })

  it('throws ApiError with structured error payload on non-OK response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'DATABASE_DOWN',
            message: 'Database unreachable',
          },
        }),
        {
          status: 503,
          headers: { 'content-type': 'application/json' },
        },
      ),
    )

    await expect(apiRequest('/api/v1/health/')).rejects.toBeInstanceOf(ApiError)
  })
})
