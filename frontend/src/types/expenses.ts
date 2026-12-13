import type { PaymentMethod } from '@/types/procurement'

export type ExpenseCategory =
  | 'RENT'
  | 'ELECTRICITY'
  | 'SALARIES'
  | 'TRANSPORT'
  | 'MARKETING'
  | 'OFFICE_SUPPLIES'
  | 'MAINTENANCE'
  | 'OTHER'
  | 'UTILITIES'
  | 'PACKAGING'

export const EXPENSE_CATEGORY_OPTIONS: { value: ExpenseCategory; label: string }[] = [
  { value: 'RENT', label: 'Rent' },
  { value: 'ELECTRICITY', label: 'Electricity' },
  { value: 'SALARIES', label: 'Salaries' },
  { value: 'TRANSPORT', label: 'Transportation' },
  { value: 'MARKETING', label: 'Marketing' },
  { value: 'OFFICE_SUPPLIES', label: 'Office Supplies' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'OTHER', label: 'Other' },
]

export interface Expense {
  id: number
  category: ExpenseCategory
  category_label: string
  description: string
  amount: string
  payment_method: PaymentMethod
  payment_method_label: string
  expense_date: string
  receipt_attachment: string | null
  created_by: number
  created_by_name: string
  created_at: string
  updated_at: string
}

export interface ExpenseSummary {
  total_count: number
  total_amount: string
  this_month_amount: string
  by_category: { category: string; total: string }[]
}

export interface ExpenseFormPayload {
  category: ExpenseCategory
  description: string
  amount: string
  payment_method: PaymentMethod
  expense_date: string
  receipt_attachment?: File | null
}
