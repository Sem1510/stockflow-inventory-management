export type PurchaseStatus =
  | 'DRAFT'
  | 'ORDERED'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CANCELLED'

export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'

export interface Supplier {
  id: number
  name: string
  company_name: string
  phone: string
  email: string
  address: string
  gst_number: string
  delivery_lead_time_days: number
  is_active: boolean
  purchase_count: number
  documented_liability: string
  total_paid: string
  outstanding_balance: string
  created_at: string
  updated_at: string
}

export interface SupplierPayload {
  name: string
  company_name?: string
  phone?: string
  email?: string
  address?: string
  gst_number?: string
  delivery_lead_time_days: number
  is_active?: boolean
}

export interface PurchaseItemRead {
  id: number
  product: number
  product_name: string
  product_sku: string
  ordered_quantity: number
  received_quantity: number
  accepted_quantity: number
  damaged_quantity: number
  remaining_quantity: number
  unit_cost: string
  tax_rate: string
  line_total: string
}

export interface GoodsReceiptItemRead {
  id: number
  purchase_item: number
  product_id: number
  product_name: string
  product_sku: string
  received_quantity: number
  accepted_quantity: number
  damaged_quantity: number
  unit_cost: string
}

export interface GoodsReceiptRead {
  id: number
  purchase: number
  receipt_number: string
  received_by: number
  received_by_name: string
  receipt_date: string
  notes: string
  idempotency_key: string
  items: GoodsReceiptItemRead[]
  created_at: string
}

export interface SupplierPaymentRead {
  id: number
  purchase: number
  purchase_number: string
  direction: 'INBOUND' | 'OUTBOUND'
  amount: string
  payment_method: PaymentMethod
  reference_number: string
  status: string
  employee: number
  employee_name: string
  payment_date: string
  notes: string
}

export interface PurchaseListItem {
  id: number
  supplier: number
  supplier_name: string
  supplier_company: string
  purchase_number: string
  supplier_invoice_number: string
  subtotal: string
  tax_amount: string
  total_amount: string
  documented_liability: string
  paid_total: string
  status: PurchaseStatus
  order_date: string
  expected_date: string | null
  item_count: number
  created_by_name: string
  created_at: string
}

export interface PurchaseDetail extends PurchaseListItem {
  notes: string
  remaining_payable: string
  items: PurchaseItemRead[]
  goods_receipts: GoodsReceiptRead[]
  payments: SupplierPaymentRead[]
  updated_at: string
}

export interface PurchaseCreatePayload {
  supplier: number
  status?: 'DRAFT' | 'ORDERED'
  supplier_invoice_number?: string
  order_date?: string
  expected_date?: string | null
  notes?: string
  items: Array<{
    product: number
    ordered_quantity: number
    unit_cost: string
    tax_rate: string
  }>
}

export interface GoodsReceivePayload {
  supplier_invoice_number?: string
  notes?: string
  items: Array<{
    purchase_item_id: number
    received_quantity: number
    accepted_quantity: number
    damaged_quantity: number
    unit_cost?: string
  }>
}

export interface SupplierPaymentCreatePayload {
  amount: string
  payment_method: PaymentMethod
  reference_number?: string
  notes?: string
}

export interface SupplierLedgerResponse {
  supplier: Supplier
  purchases: PurchaseListItem[]
  payments: SupplierPaymentRead[]
}
