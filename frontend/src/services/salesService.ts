import { ApiError, apiRequest } from '@/services/apiClient'
import type { PaginatedResponse } from '@/types/catalog'
import type {
  HeldCartSummary,
  InvoicePdfLayout,
  ResumedCartResponse,
  SaleCheckoutPayload,
  SaleDetail,
  SaleListItem,
  SalePaymentCreatePayload,
  SalePaymentRead,
  SaleQuoteItemInput,
  SaleQuoteResponse,
  SalesStats,
} from '@/types/sales'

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

export async function quoteSaleCart(payload: {
  items: SaleQuoteItemInput[]
  discount_amount?: string
}): Promise<SaleQuoteResponse> {
  return apiRequest<SaleQuoteResponse>('/api/v1/sales/quote/', {
    method: 'POST',
    body: payload,
  })
}

export async function checkoutSale(
  payload: SaleCheckoutPayload,
  idempotencyKey: string,
): Promise<SaleDetail> {
  return apiRequest<SaleDetail>('/api/v1/sales/', {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export async function fetchSales(params?: {
  page?: number
  search?: string
  status?: string
  payment_method?: string
  customer?: string
  date_from?: string
  date_to?: string
}): Promise<PaginatedResponse<SaleListItem>> {
  return apiRequest<PaginatedResponse<SaleListItem>>(
    `/api/v1/sales/${buildQuery(params ?? {})}`,
  )
}

export async function fetchSalesStats(): Promise<SalesStats> {
  return apiRequest<SalesStats>('/api/v1/sales/stats/')
}

export async function fetchSaleDetail(id: number): Promise<SaleDetail> {
  return apiRequest<SaleDetail>(`/api/v1/sales/${id}/`)
}

export async function recordSalePayment(
  saleId: number,
  payload: SalePaymentCreatePayload,
  idempotencyKey: string,
): Promise<{ idempotent_replay: boolean; payment: SalePaymentRead; sale: SaleDetail }> {
  return apiRequest(`/api/v1/sales/${saleId}/payments/`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export function getSaleInvoiceUrl(
  saleId: number,
  options?: { layout?: InvoicePdfLayout; download?: boolean },
): string {
  const layout = options?.layout ?? 'a4'
  const download = options?.download ? 'true' : 'false'
  return `/api/v1/sales/${saleId}/invoice/?layout=${layout}&download=${download}`
}

export async function fetchSaleInvoiceBlob(
  saleId: number,
  layout: InvoicePdfLayout = 'a4',
): Promise<Blob> {
  const res = await fetch(getSaleInvoiceUrl(saleId, { layout, download: false }), {
    method: 'GET',
    credentials: 'include',
  })
  if (!res.ok) {
    throw new ApiError('Unable to load invoice PDF', res.status, 'PDF_LOAD_FAILED')
  }
  return res.blob()
}

export async function downloadSaleInvoicePdf(
  saleId: number,
  invoiceNumber: string,
  layout: InvoicePdfLayout = 'a4',
): Promise<void> {
  const blob = await fetchSaleInvoiceBlob(saleId, layout)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${invoiceNumber}${layout === 'thermal' ? '-80mm' : ''}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function fetchHeldCarts(): Promise<PaginatedResponse<HeldCartSummary>> {
  return apiRequest<PaginatedResponse<HeldCartSummary>>('/api/v1/sales/held-carts/')
}

export async function holdPosCart(payload: {
  customer?: number | null
  hold_label?: string
  discount_amount?: string
  notes?: string
  items: { product: number; quantity: number }[]
}): Promise<HeldCartSummary> {
  return apiRequest<HeldCartSummary>('/api/v1/sales/held-carts/', {
    method: 'POST',
    body: payload,
  })
}

export async function resumeHeldCart(id: number): Promise<ResumedCartResponse> {
  return apiRequest<ResumedCartResponse>(`/api/v1/sales/held-carts/${id}/resume/`, {
    method: 'POST',
    body: {},
  })
}

export async function deleteHeldCart(id: number): Promise<void> {
  await apiRequest<null>(`/api/v1/sales/held-carts/${id}/`, {
    method: 'DELETE',
  })
}
