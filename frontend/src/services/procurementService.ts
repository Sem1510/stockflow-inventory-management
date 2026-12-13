import { apiRequest } from '@/services/apiClient'
import type { PaginatedResponse } from '@/types/catalog'
import type {
  GoodsReceiptRead,
  GoodsReceivePayload,
  PurchaseCreatePayload,
  PurchaseDetail,
  PurchaseListItem,
  Supplier,
  SupplierLedgerResponse,
  SupplierPaymentCreatePayload,
  SupplierPaymentRead,
  SupplierPayload,
} from '@/types/procurement'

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

export async function fetchSuppliers(params?: {
  page?: number
  search?: string
  is_active?: string
}): Promise<PaginatedResponse<Supplier>> {
  return apiRequest<PaginatedResponse<Supplier>>(
    `/api/v1/suppliers/${buildQuery(params ?? {})}`,
  )
}

export async function fetchSupplierLedger(id: number): Promise<SupplierLedgerResponse> {
  return apiRequest<SupplierLedgerResponse>(`/api/v1/suppliers/${id}/ledger/`)
}

export async function createSupplier(payload: SupplierPayload): Promise<Supplier> {
  return apiRequest<Supplier>('/api/v1/suppliers/', {
    method: 'POST',
    body: payload,
  })
}

export async function updateSupplier(
  id: number,
  payload: Partial<SupplierPayload>,
): Promise<Supplier> {
  return apiRequest<Supplier>(`/api/v1/suppliers/${id}/`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function toggleSupplierActive(id: number): Promise<Supplier> {
  return apiRequest<Supplier>(`/api/v1/suppliers/${id}/toggle-active/`, {
    method: 'POST',
    body: {},
  })
}

export async function deleteSupplier(id: number): Promise<void> {
  await apiRequest<null>(`/api/v1/suppliers/${id}/`, { method: 'DELETE' })
}

export async function fetchPurchases(params?: {
  page?: number
  search?: string
  status?: string
  supplier?: string
}): Promise<PaginatedResponse<PurchaseListItem>> {
  return apiRequest<PaginatedResponse<PurchaseListItem>>(
    `/api/v1/purchases/${buildQuery(params ?? {})}`,
  )
}

export async function fetchPurchaseDetail(id: number): Promise<PurchaseDetail> {
  return apiRequest<PurchaseDetail>(`/api/v1/purchases/${id}/`)
}

export async function createPurchaseOrder(
  payload: PurchaseCreatePayload,
): Promise<PurchaseDetail> {
  return apiRequest<PurchaseDetail>('/api/v1/purchases/', {
    method: 'POST',
    body: payload,
  })
}

export async function confirmPurchaseOrder(id: number): Promise<PurchaseDetail> {
  return apiRequest<PurchaseDetail>(`/api/v1/purchases/${id}/confirm/`, {
    method: 'POST',
    body: {},
  })
}

export async function cancelPurchaseOrder(id: number): Promise<PurchaseDetail> {
  return apiRequest<PurchaseDetail>(`/api/v1/purchases/${id}/cancel/`, {
    method: 'POST',
    body: {},
  })
}

export async function receivePurchaseGoods(
  id: number,
  payload: GoodsReceivePayload,
  idempotencyKey: string,
): Promise<{ idempotent_replay: boolean; receipt: GoodsReceiptRead; purchase: PurchaseDetail }> {
  return apiRequest(`/api/v1/purchases/${id}/receive/`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export async function recordSupplierPayment(
  purchaseId: number,
  payload: SupplierPaymentCreatePayload,
  idempotencyKey: string,
): Promise<{ idempotent_replay: boolean; payment: SupplierPaymentRead; purchase: PurchaseDetail }> {
  return apiRequest(`/api/v1/purchases/${purchaseId}/payments/`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}
