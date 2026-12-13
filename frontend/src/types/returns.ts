import type { PaymentMethod } from '@/types/procurement'

export type ReturnConditionChoice = 'SELLABLE' | 'DAMAGED'
export type ReturnSettlementType = 'REFUND' | 'CREDIT'

export interface ReturnItemRead {
  id: number
  sale_item: number
  product_name: string
  product_sku: string
  sold_quantity: number
  quantity: number
  condition: string
  is_restockable: boolean
  unit_price: string
  original_unit_cost: string
  refund_amount: string
}

export interface ReturnRecord {
  id: number
  return_number: string
  sale: number
  invoice_number: string
  customer_id: number | null
  customer_name: string
  reason: string
  refund_amount: string
  settlement_type: ReturnSettlementType
  status: 'PENDING' | 'APPROVED' | 'COMPLETED' | 'REJECTED'
  approved_by: number | null
  approved_by_name: string | null
  total_returned_cost: string
  items: ReturnItemRead[]
  refund_payment: {
    id: string
    amount: string
    payment_method: PaymentMethod
    reference_number: string
    payment_date: string
  } | null
  receipt_pdf_url: string
  idempotent_replay?: boolean
  created_at: string
  updated_at: string
}

export interface ReturnCreatePayload {
  sale: number
  reason: string
  settlement_type: ReturnSettlementType
  refund_method?: PaymentMethod
  reference_number?: string
  items: {
    sale_item: number
    quantity: number
    condition: ReturnConditionChoice
  }[]
}
