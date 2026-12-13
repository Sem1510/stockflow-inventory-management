import { apiRequest } from '@/services/apiClient'
import type { PaginatedResponse } from '@/types/catalog'
import type { PaymentLedgerItem, PaymentSummary } from '@/types/finance'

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

export async function fetchPayments(params?: {
  page?: number
  search?: string
  direction?: string
  payment_method?: string
  status?: string
  target_type?: string
  date_from?: string
  date_to?: string
}): Promise<PaginatedResponse<PaymentLedgerItem>> {
  return apiRequest<PaginatedResponse<PaymentLedgerItem>>(
    `/api/v1/payments/${buildQuery(params ?? {})}`,
  )
}

export async function fetchPaymentSummary(): Promise<PaymentSummary> {
  return apiRequest<PaymentSummary>('/api/v1/payments/summary/')
}
