import { ApiError, apiRequest } from '@/services/apiClient'
import type { PaginatedResponse } from '@/types/catalog'
import type { ReturnCreatePayload, ReturnRecord } from '@/types/returns'

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, String(value))
    }
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export async function fetchReturns(params?: {
  page?: number
  search?: string
  settlement_type?: string
  status?: string
  date_from?: string
  date_to?: string
}): Promise<PaginatedResponse<ReturnRecord>> {
  return apiRequest<PaginatedResponse<ReturnRecord>>(
    `/api/v1/returns/${buildQuery(params ?? {})}`,
  )
}

export async function fetchReturnDetail(id: number): Promise<ReturnRecord> {
  return apiRequest<ReturnRecord>(`/api/v1/returns/${id}/`)
}

export async function processReturn(
  payload: ReturnCreatePayload,
  idempotencyKey: string,
): Promise<ReturnRecord> {
  return apiRequest<ReturnRecord>('/api/v1/returns/', {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export async function fetchReturnReceiptBlob(returnId: number): Promise<Blob> {
  const res = await fetch(`/api/v1/returns/${returnId}/receipt/?download=false`, {
    method: 'GET',
    credentials: 'include',
  })
  if (!res.ok) {
    throw new ApiError('Unable to load return receipt PDF', res.status, 'PDF_LOAD_FAILED')
  }
  return res.blob()
}

export async function downloadReturnReceiptPdf(
  returnId: number,
  returnNumber: string,
): Promise<void> {
  const blob = await fetchReturnReceiptBlob(returnId)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${returnNumber}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
