export type StockRiskLevel =
  | 'OUT_OF_STOCK'
  | 'CRITICAL'
  | 'WARNING'
  | 'LOW_HISTORY'
  | 'HEALTHY'

export interface RestockingItem {
  product_id: number
  name: string
  sku: string
  barcode: string
  category_name: string
  current_stock: number
  incoming_stock: number
  effective_stock: number
  minimum_stock: number
  units_sold_lookback: number
  sales_orders_count: number
  avg_daily_sales: string
  supplier_id: number | null
  supplier_name: string | null
  lead_time_days: number
  lead_time_source: 'supplier' | 'default'
  safety_stock: number
  reorder_point: number
  estimated_days_until_stockout: number | null
  projected_days_with_incoming: number | null
  suggested_purchase_quantity: number
  purchase_price: string
  tax_rate: string
  estimated_order_cost: string
  stock_risk: StockRiskLevel
  has_sufficient_history: boolean
  history_note: string
}

export interface SmartRestockingResponse {
  parameters: {
    lookback_days: number
    coverage_days: number
    safety_stock_days: number
    default_lead_time_days: number
    timezone: string
    currency: string
  }
  summary: {
    total_products: number
    out_of_stock_count: number
    critical_count: number
    warning_count: number
    low_history_count: number
    needs_reorder_count: number
    total_suggested_units: number
    estimated_reorder_cost: string
  }
  results: RestockingItem[]
}

export interface ForecastSeriesPoint {
  date: string
  label: string
  actual: number | null
  predicted: number | null
  baseline: number | null
  forecast: number | null
  split: 'train' | 'test' | 'forecast' | 'history'
}

export interface DemandForecastResponse {
  scope: {
    product_id: number | null
    label: string
    lookback_days: number
    horizon_days: number
    window: number
    alpha: number
    timezone: string
  }
  sufficient_history: boolean
  history_summary: {
    span_days: number
    active_sale_days: number
    total_units_observed: number
    train_days?: number
    test_days?: number
    reason: string
  }
  evaluation: {
    selected_model: 'moving_average' | 'exponential_smoothing'
    selected_model_label: string
    baseline_label: string
    baseline_mae: number
    moving_average_mae: number
    exponential_smoothing_mae: number
    selected_model_mae: number
    mae_improvement_vs_baseline: number
    beats_baseline: boolean
    projected_daily_units: number
    projected_horizon_total_units: number
  } | null
  series: ForecastSeriesPoint[]
  forecast: ForecastSeriesPoint[]
  limitations: string[]
}
