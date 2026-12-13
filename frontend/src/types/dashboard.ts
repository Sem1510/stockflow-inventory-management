export type DashboardDateRange = 'today' | '7d' | '30d' | '90d'

export interface DashboardKpis {
  total_revenue: string
  net_revenue?: string | null
  range_orders_count: number
  todays_sales: string
  todays_orders_count: number
  gross_profit: string | null
  operating_expenses?: string | null
  operating_profit_estimate?: string | null
  inventory_valuation?: string | null
  total_products: number
  low_stock_items: number
  outstanding_payments: string
}

export interface SalesPerformancePoint {
  date: string
  label: string
  revenue: number
  orders: number
}

export interface InventoryStatusPoint {
  status: string
  count: number
  key: 'in_stock' | 'low_stock' | 'out_of_stock'
}

export interface BestSellingProduct {
  product_id: number
  name: string
  sku: string
  units_sold: number
  revenue: string
}

export interface RecentTransaction {
  id: number
  invoice_number: string
  customer_name: string
  total_amount: string
  status: string
  created_by: string
  created_at: string
}

export interface LowStockAlertItem {
  product_id: number
  name: string
  sku: string
  available_quantity: number
  minimum_stock: number
  status: 'LOW_STOCK' | 'OUT_OF_STOCK'
}

export interface DashboardNotificationItem {
  id: number
  type: string
  reference_type?: string
  reference_id?: number | null
  action_url?: string
  message: string
  is_read: boolean
  is_resolved: boolean
  created_at: string
}

export interface DashboardSummaryResponse {
  range: DashboardDateRange
  currency: string
  timezone: string
  kpis: DashboardKpis
  sales_performance: SalesPerformancePoint[]
  inventory_status: InventoryStatusPoint[]
  best_selling_products: BestSellingProduct[]
  recent_transactions: RecentTransaction[]
  low_stock_alerts: LowStockAlertItem[]
  notifications: {
    unread_count: number
    items: DashboardNotificationItem[]
  }
}
