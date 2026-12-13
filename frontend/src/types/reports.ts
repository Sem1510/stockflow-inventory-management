export type ReportKey =
  | 'daily_sales'
  | 'weekly_sales'
  | 'monthly_sales'
  | 'custom_sales'
  | 'product_sales'
  | 'category_sales'
  | 'purchases'
  | 'gross_profit'
  | 'operating_profit'
  | 'expenses'
  | 'inventory_valuation'
  | 'stock_movements'
  | 'best_selling'
  | 'slow_moving'
  | 'customer_outstanding'
  | 'supplier_outstanding'
  | 'payment_methods'
  | 'returns_refunds'

export const REPORT_CATALOG: {
  group: string
  items: { key: ReportKey; label: string }[]
}[] = [
  {
    group: 'Sales & Revenue',
    items: [
      { key: 'daily_sales', label: 'Daily Sales' },
      { key: 'weekly_sales', label: 'Weekly Sales' },
      { key: 'monthly_sales', label: 'Monthly Sales' },
      { key: 'custom_sales', label: 'Custom Date-Range Sales' },
      { key: 'product_sales', label: 'Product-Wise Sales' },
      { key: 'category_sales', label: 'Category-Wise Sales' },
    ],
  },
  {
    group: 'Profitability & Expenses',
    items: [
      { key: 'gross_profit', label: 'Gross Profit' },
      { key: 'operating_profit', label: 'Operating Profit Estimate' },
      { key: 'expenses', label: 'Expense Report' },
      { key: 'purchases', label: 'Purchase Report' },
    ],
  },
  {
    group: 'Inventory & Merchandising',
    items: [
      { key: 'inventory_valuation', label: 'Inventory Valuation' },
      { key: 'stock_movements', label: 'Stock Movement Report' },
      { key: 'best_selling', label: 'Best-Selling Products' },
      { key: 'slow_moving', label: 'Slow-Moving Products' },
    ],
  },
  {
    group: 'Receivables, Payables & Cashflow',
    items: [
      { key: 'customer_outstanding', label: 'Customer Outstanding Payments' },
      { key: 'supplier_outstanding', label: 'Supplier Outstanding Payments' },
      { key: 'payment_methods', label: 'Payment-Method Breakdown' },
      { key: 'returns_refunds', label: 'Returns and Refunds' },
    ],
  },
]

export interface ReportKpi {
  label: string
  value: string | number
  tone?: 'default' | 'success' | 'warning' | 'error'
}

export interface ReportChartPoint {
  label: string
  value: number
  secondary?: number
}

export interface ReportColumn {
  key: string
  label: string
  align: 'left' | 'right'
}

export interface ReportResponse {
  report_key: ReportKey
  title: string
  description: string
  date_from: string
  date_to: string
  timezone: string
  currency: string
  kpis: ReportKpi[]
  chart_type: 'line' | 'bar' | 'donut'
  chart_title: string
  chart_series: ReportChartPoint[]
  secondary_chart_type: 'bar' | 'donut' | null
  secondary_chart_title: string
  secondary_chart_series: ReportChartPoint[]
  columns: ReportColumn[]
  rows: Record<string, string | number>[]
}
