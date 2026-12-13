import { ApiError, apiRequest } from '@/services/apiClient'
import type { PaginatedResponse } from '@/types/catalog'
import type { Expense, ExpenseFormPayload, ExpenseSummary } from '@/types/expenses'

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

export async function fetchExpenses(params?: {
  page?: number
  search?: string
  category?: string
  payment_method?: string
  date_from?: string
  date_to?: string
}): Promise<PaginatedResponse<Expense>> {
  return apiRequest<PaginatedResponse<Expense>>(
    `/api/v1/expenses/${buildQuery(params ?? {})}`,
  )
}

export async function fetchExpenseSummary(params?: {
  search?: string
  category?: string
  payment_method?: string
  date_from?: string
  date_to?: string
}): Promise<ExpenseSummary> {
  return apiRequest<ExpenseSummary>(
    `/api/v1/expenses/summary/${buildQuery(params ?? {})}`,
  )
}

function buildExpenseFormData(payload: ExpenseFormPayload): FormData | Record<string, unknown> {
  if (payload.receipt_attachment) {
    const fd = new FormData()
    fd.append('category', payload.category)
    fd.append('description', payload.description)
    fd.append('amount', payload.amount)
    fd.append('payment_method', payload.payment_method)
    fd.append('expense_date', payload.expense_date)
    fd.append('receipt_attachment', payload.receipt_attachment)
    return fd
  }
  return {
    category: payload.category,
    description: payload.description,
    amount: payload.amount,
    payment_method: payload.payment_method,
    expense_date: payload.expense_date,
  }
}

export async function createExpense(payload: ExpenseFormPayload): Promise<Expense> {
  return apiRequest<Expense>('/api/v1/expenses/', {
    method: 'POST',
    body: buildExpenseFormData(payload),
  })
}

export async function updateExpense(
  id: number,
  payload: ExpenseFormPayload,
): Promise<Expense> {
  return apiRequest<Expense>(`/api/v1/expenses/${id}/`, {
    method: 'PATCH',
    body: buildExpenseFormData(payload),
  })
}

export async function deleteExpense(id: number): Promise<void> {
  await apiRequest<null>(`/api/v1/expenses/${id}/`, { method: 'DELETE' })
}

export async function downloadExpensesCsv(params?: {
  search?: string
  category?: string
  payment_method?: string
  date_from?: string
  date_to?: string
}): Promise<void> {
  const res = await fetch(`/api/v1/expenses/export-csv/${buildQuery(params ?? {})}`, {
    method: 'GET',
    credentials: 'include',
  })
  if (!res.ok) {
    throw new ApiError('Failed to export expenses CSV', res.status, 'EXPORT_FAILED')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'expenses.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
