import type { PaymentMethod } from '@/types/procurement'

export interface Customer {
  id: number
  name: string
  phone: string | null
  email: string
  address: string
  gst_number: string
  is_active: boolean
  invoice_count: number
  total_purchases: string
  total_payments: string
  total_returns: string
  outstanding_amount: string
  created_at: string
  updated_at: string
}

export interface CustomerPayload {
  name: string
  phone?: string | null
  email?: string
  address?: string
  gst_number?: string
  is_active?: boolean
}

export interface CustomerStats {
  total_customers: number
  active_customers: number
  customers_with_outstanding_count: number
  total_outstanding_amount: string
  walk_in_sales_count: number
}

export interface CustomerFinancialSummary {
  invoice_count: number
  total_purchases: string
  total_payments: string
  total_returns: string
  credit_adjustments: string
  outstanding_amount: string
  walk_in_supported: boolean
}

export interface CustomerSummaryResponse {
  customer: Customer
  financial_summary: CustomerFinancialSummary
}

export interface CustomerSaleItem {
  id: number
  invoice_number: string
  subtotal: string
  discount_amount: string
  tax_amount: string
  total_amount: string
  paid_amount: string
  outstanding_amount: string
  status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'VOIDED'
  created_by_name: string
  notes: string
  created_at: string
}

export interface CustomerPaymentItem {
  id: number
  sale: number
  invoice_number: string
  direction: 'INBOUND' | 'OUTBOUND'
  amount: string
  payment_method: PaymentMethod
  reference_number: string
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'REVERSED'
  employee_name: string
  payment_date: string
  notes: string
  created_at: string
}

export interface CustomerReturnItem {
  id: number
  return_number: string
  sale: number
  invoice_number: string
  reason: string
  refund_amount: string
  settlement_type: 'REFUND' | 'CREDIT'
  status: 'PENDING' | 'APPROVED' | 'COMPLETED' | 'REJECTED'
  approved_by_name: string | null
  created_at: string
}

export interface CustomerPaymentCreatePayload {
  sale: number
  amount: string
  payment_method: PaymentMethod
  reference_number?: string
  notes?: string
}
