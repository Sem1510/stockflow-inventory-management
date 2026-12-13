export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'

export interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface Category {
  id: number
  name: string
  description: string
  is_active: boolean
  product_count: number
  created_at: string
  updated_at: string
}

export interface CategoryPayload {
  name: string
  description?: string
  is_active?: boolean
}

export interface Product {
  id: number
  category: number
  category_name: string
  name: string
  sku: string
  barcode: string | null
  description: string
  purchase_price?: string
  selling_price: string
  tax_rate: string
  minimum_stock: number
  available_quantity: number
  average_unit_cost?: string
  stock_status: StockStatus
  image: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ProductFilterParams {
  page?: number
  search?: string
  category?: string
  stock_status?: string
  is_active?: string
  ordering?: string
}

export interface InventoryRecord {
  id: number
  product_id: number
  product_name: string
  sku: string
  barcode: string | null
  category_name: string
  available_quantity: number
  minimum_stock: number
  average_unit_cost?: string
  selling_price: string
  stock_valuation?: string
  stock_status: StockStatus
  is_active: boolean
  updated_at: string
}

export type StockMovementType =
  | 'OPENING_STOCK'
  | 'PURCHASE_RECEIVED'
  | 'SALE'
  | 'SALE_RETURN'
  | 'PURCHASE_RETURN'
  | 'MANUAL_INCREASE'
  | 'MANUAL_DECREASE'
  | 'DAMAGE'
  | 'LOSS'

export type AdjustmentType = 'MANUAL_INCREASE' | 'MANUAL_DECREASE' | 'DAMAGE' | 'LOSS'

export interface StockMovementRecord {
  id: number
  product: number
  product_name: string
  sku: string
  movement_type: StockMovementType
  quantity_change: number
  previous_quantity: number
  new_quantity: number
  unit_cost: string
  reference_type: string
  reference_id: number | null
  reference: string
  reason: string
  employee: number
  employee_name: string
  created_at: string
}

export interface InventoryValuationSummary {
  currency: string
  total_inventory_units: number
  total_stock_valuation: string
  total_retail_value: string
  in_stock_products: number
  low_stock_products: number
  out_of_stock_products: number
  total_active_products: number
}

export interface StockAdjustmentPayload {
  product_id: number
  adjustment_type: AdjustmentType
  quantity: number
  unit_cost?: string
  reason: string
}
