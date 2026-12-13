import type { PaymentMethod } from '@/types/procurement'

export type SaleStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'VOIDED'
export type PosPaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT'
export type InvoicePdfLayout = 'a4' | 'thermal'

export interface SaleQuoteItemInput {
  product: number
  quantity: number
  discount_amount?: string
  expected_unit_price?: string
  expected_tax_rate?: string
}

export interface SaleQuoteLine {
  product: number
  product_name: string
  product_sku: string
  available_quantity: number
  quantity: number
  unit_price: string
  line_subtotal: string
  line_discount: string
  allocated_invoice_discount: string
  total_discount: string
  taxable_amount: string
  tax_rate: string
  tax_amount: string
  line_total: string
}

export interface SaleQuoteResponse {
  currency: string
  tax_enabled: boolean
  tax_label: string
  subtotal: string
  discount_amount: string
  taxable_amount: string
  tax_amount: string
  total_amount: string
  lines: SaleQuoteLine[]
}

export interface SaleCheckoutPayload {
  customer?: number | null
  items: SaleQuoteItemInput[]
  discount_amount?: string
  expected_total?: string
  payment_mode: PosPaymentMode
  amount_paid?: string
  cash_received?: string
  reference_number?: string
  notes?: string
}

export interface SaleItemRead {
  id: number
  product: number
  product_name: string
  product_sku: string
  quantity: number
  unit_price: string
  discount_amount: string
  tax_rate: string
  line_subtotal: string
  taxable_amount: string
  tax_amount: string
  line_total: string
  already_returned_quantity: number
  remaining_returnable_quantity: number
  already_returned_amount: string
}

export interface SalesStats {
  total_sales_count: number
  total_sales_amount: string
  paid_count: number
  partially_paid_count: number
  unpaid_count: number
  voided_count: number
  total_collected: string
  total_outstanding: string
}

export interface SalePaymentCreatePayload {
  amount: string
  payment_method: PaymentMethod
  reference_number?: string
  notes?: string
}

export interface SalePaymentRead {
  id: number
  direction: 'INBOUND' | 'OUTBOUND'
  amount: string
  payment_method: PaymentMethod
  reference_number: string
  status: string
  employee_name: string
  payment_date: string
  notes: string
}

export interface SaleListItem {
  id: number
  invoice_number: string
  customer: number | null
  customer_name: string
  subtotal: string
  discount_amount: string
  tax_amount: string
  total_amount: string
  amount_paid: string
  outstanding_amount: string
  payment_methods: string[]
  status: SaleStatus
  item_count: number
  created_by_name: string
  created_at: string
}

export interface SaleDetail extends SaleListItem {
  customer_snapshot: Record<string, unknown>
  business_snapshot: Record<string, unknown>
  cash_received: string
  change_amount: string
  credit_applied: string
  refunded_amount: string
  eligible_refundable_amount: string
  notes: string
  items: SaleItemRead[]
  payments: SalePaymentRead[]
  invoice_pdf_url: string
  idempotent_replay?: boolean
  invoice_pdf_generated?: boolean
  updated_at: string
}

export interface HeldCartSummary {
  id: number
  hold_label: string
  customer: number | null
  customer_name: string
  cashier: number
  cashier_name: string
  discount_amount: string
  notes: string
  items: { product_id: number; quantity: number }[]
  item_count: number
  total_units: number
  created_at: string
  updated_at: string
}

export interface ResumedCartItem {
  product: import('@/types/catalog').Product
  quantity: number
  requested_quantity: number
  available_quantity: number
  current_selling_price: string
  current_tax_rate: string
}

export interface ResumedCartResponse {
  held_cart_id: number
  hold_label: string
  customer: number | null
  discount_amount: string
  notes: string
  warnings: string[]
  items: ResumedCartItem[]
}
