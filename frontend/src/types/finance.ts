import type { PaymentMethod } from '@/types/procurement'

export interface PaymentLedgerItem {
  id: number
  direction: 'INBOUND' | 'OUTBOUND'
  amount: string
  payment_method: PaymentMethod
  reference_number: string
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'REVERSED'
  target_type: 'SALE' | 'PURCHASE' | 'RETURN' | 'UNKNOWN'
  target_id: number | null
  reference_label: string
  party_name: string
  employee: number
  employee_name: string
  payment_date: string
  notes: string
  created_at: string
}

export interface PaymentSummary {
  total_count: number
  total_inbound: string
  total_outbound: string
  net_cashflow: string
}
