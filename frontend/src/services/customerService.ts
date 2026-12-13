import { apiRequest } from '@/services/apiClient'
import type { PaginatedResponse } from '@/types/catalog'
import type {
  Customer,
  CustomerPayload,
  CustomerPaymentCreatePayload,
  CustomerPaymentItem,
  CustomerReturnItem,
  CustomerSaleItem,
  CustomerStats,
  CustomerSummaryResponse,
} from '@/types/customers'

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

export async function fetchCustomers(params?: {
  page?: number
  search?: string
  is_active?: string
  outstanding?: string
}): Promise<PaginatedResponse<Customer>> {
  return apiRequest<PaginatedResponse<Customer>>(
    `/api/v1/customers/${buildQuery(params ?? {})}`,
  )
}

export async function fetchCustomerStats(): Promise<CustomerStats> {
  return apiRequest<CustomerStats>('/api/v1/customers/stats/')
}

export async function fetchCustomerSummary(id: number): Promise<CustomerSummaryResponse> {
  return apiRequest<CustomerSummaryResponse>(`/api/v1/customers/${id}/summary/`)
}

export async function fetchCustomerSales(
  id: number,
  page = 1,
): Promise<PaginatedResponse<CustomerSaleItem>> {
  return apiRequest<PaginatedResponse<CustomerSaleItem>>(
    `/api/v1/customers/${id}/sales/${buildQuery({ page })}`,
  )
}

export async function fetchCustomerPayments(
  id: number,
  page = 1,
): Promise<PaginatedResponse<CustomerPaymentItem>> {
  return apiRequest<PaginatedResponse<CustomerPaymentItem>>(
    `/api/v1/customers/${id}/payments/${buildQuery({ page })}`,
  )
}

export async function fetchCustomerReturns(
  id: number,
  page = 1,
): Promise<PaginatedResponse<CustomerReturnItem>> {
  return apiRequest<PaginatedResponse<CustomerReturnItem>>(
    `/api/v1/customers/${id}/returns/${buildQuery({ page })}`,
  )
}

export async function createCustomer(payload: CustomerPayload): Promise<Customer> {
  return apiRequest<Customer>('/api/v1/customers/', {
    method: 'POST',
    body: payload,
  })
}

export async function updateCustomer(
  id: number,
  payload: Partial<CustomerPayload>,
): Promise<Customer> {
  return apiRequest<Customer>(`/api/v1/customers/${id}/`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function toggleCustomerActive(id: number): Promise<Customer> {
  return apiRequest<Customer>(`/api/v1/customers/${id}/toggle-active/`, {
    method: 'POST',
    body: {},
  })
}

export async function deleteCustomer(id: number): Promise<void> {
  await apiRequest<null>(`/api/v1/customers/${id}/`, { method: 'DELETE' })
}

export async function recordCustomerPayment(
  customerId: number,
  payload: CustomerPaymentCreatePayload,
  idempotencyKey: string,
): Promise<CustomerPaymentItem> {
  return apiRequest<CustomerPaymentItem>(`/api/v1/customers/${customerId}/payments/`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}
