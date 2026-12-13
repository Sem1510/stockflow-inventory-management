import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardPlus,
  Info,
  PackageX,
  TrendingUp,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { ChartCard } from '@/components/shared/ChartCard'
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { ErrorState } from '@/components/shared/ErrorState'
import { FilterBar } from '@/components/shared/FilterBar'
import { FormField } from '@/components/shared/FormField'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { fetchProducts } from '@/services/catalogService'
import { createPurchaseOrder, fetchSuppliers } from '@/services/procurementService'
import { fetchDemandForecast, fetchSmartRestocking } from '@/services/restockingService'
import type { RestockingItem, StockRiskLevel } from '@/types/restocking'
import { formatINR } from '@/utils/formatters'

type RestockingTab = 'restocking' | 'forecasting'

const RISK_TONE_MAP: Record<StockRiskLevel, 'error' | 'warning' | 'info' | 'success'> = {
  OUT_OF_STOCK: 'error',
  CRITICAL: 'error',
  WARNING: 'warning',
  LOW_HISTORY: 'info',
  HEALTHY: 'success',
}

export function SmartRestockingPage() {
  const [activeTab, setActiveTab] = useState<RestockingTab>('restocking')

  // Restocking parameters & filters
  const [lookbackDays, setLookbackDays] = useState(30)
  const [coverageDays, setCoverageDays] = useState(30)
  const [safetyStockDays, setSafetyStockDays] = useState(3)
  const [search, setSearch] = useState('')
  const [riskFilter, setRiskFilter] = useState('')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [confirmPoItems, setConfirmPoItems] = useState<RestockingItem[] | null>(null)

  // Forecasting controls
  const [forecastProductId, setForecastProductId] = useState('')
  const [forecastLookback, setForecastLookback] = useState(90)
  const [forecastHorizon, setForecastHorizon] = useState(14)
  const [forecastWindow, setForecastWindow] = useState(7)
  const [forecastAlpha, setForecastAlpha] = useState(0.3)

  const restockingQuery = useQuery({
    queryKey: [
      'restocking',
      'list',
      lookbackDays,
      coverageDays,
      safetyStockDays,
      search,
      riskFilter,
    ],
    queryFn: () =>
      fetchSmartRestocking({
        lookback_days: lookbackDays,
        coverage_days: coverageDays,
        safety_stock_days: safetyStockDays,
        search: search || undefined,
        risk: riskFilter || undefined,
      }),
  })

  const productsListQuery = useQuery({
    queryKey: ['products', 'forecast-selector'],
    queryFn: () => fetchProducts({ is_active: 'true', ordering: 'name', page: 1 }),
    enabled: activeTab === 'forecasting',
  })

  const forecastQuery = useQuery({
    queryKey: [
      'restocking',
      'forecast',
      forecastProductId,
      forecastLookback,
      forecastHorizon,
      forecastWindow,
      forecastAlpha,
    ],
    queryFn: () =>
      fetchDemandForecast({
        product: forecastProductId || undefined,
        lookback_days: forecastLookback,
        horizon_days: forecastHorizon,
        window: forecastWindow,
        alpha: forecastAlpha,
      }),
    enabled: activeTab === 'forecasting',
  })

  const rows = useMemo(() => restockingQuery.data?.results ?? [], [restockingQuery.data])
  const summary = restockingQuery.data?.summary

  const toggleSelect = (productId: number) => {
    setSelectedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    )
  }

  const selectedItems = useMemo(
    () => rows.filter((item) => selectedIds.includes(item.product_id)),
    [rows, selectedIds],
  )

  const columns: DataTableColumn<RestockingItem>[] = [
    {
      key: 'select',
      header: '',
      render: (row) => (
        <input
          type="checkbox"
          aria-label={`Select ${row.name} for PO`}
          checked={selectedIds.includes(row.product_id)}
          onChange={() => toggleSelect(row.product_id)}
          className="h-4 w-4 accent-primary"
        />
      ),
    },
    {
      key: 'product',
      header: 'Product',
      className: 'min-w-[185px]',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.name}</p>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono">{row.sku}</span> · {row.category_name}
          </p>
          {!row.has_sufficient_history ? (
            <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">
              {row.history_note}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Stock',
      align: 'right',
      render: (row) => (
        <div className="tabular-nums text-xs">
          <p className="font-semibold text-foreground">{row.current_stock} on hand</p>
          <p className="text-muted-foreground">
            +{row.incoming_stock} incoming (eff. {row.effective_stock})
          </p>
        </div>
      ),
    },
    {
      key: 'demand',
      header: 'Demand/d',
      align: 'right',
      render: (row) => (
        <div className="tabular-nums text-xs">
          <p className="font-medium">{row.avg_daily_sales}/day</p>
          <p className="text-muted-foreground">{row.units_sold_lookback} sold ({lookbackDays}d)</p>
        </div>
      ),
    },
    {
      key: 'lead_time',
      header: 'Lead / Safety',
      align: 'right',
      render: (row) => (
        <div className="tabular-nums text-xs">
          <p>{row.lead_time_days}d lead ({row.lead_time_source})</p>
          <p className="text-muted-foreground">Safety: {row.safety_stock}</p>
        </div>
      ),
    },
    {
      key: 'days_left',
      header: 'Days Left',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-xs font-medium">
          {row.estimated_days_until_stockout !== null
            ? `${row.estimated_days_until_stockout}d`
            : 'Insufficient data'}
        </span>
      ),
    },
    {
      key: 'reorder_point',
      header: 'Reorder Pt',
      align: 'right',
      render: (row) => <span className="tabular-nums font-medium">{row.reorder_point}</span>,
    },
    {
      key: 'suggested',
      header: 'Order Qty',
      align: 'right',
      render: (row) => (
        <div className="tabular-nums text-xs">
          <p className="font-semibold text-primary">
            {row.suggested_purchase_quantity > 0 ? `+${row.suggested_purchase_quantity} units` : '—'}
          </p>
          {row.suggested_purchase_quantity > 0 ? (
            <p className="text-muted-foreground">{formatINR(row.estimated_order_cost)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'risk',
      header: 'Risk',
      render: (row) => (
        <StatusBadge
          status={row.stock_risk}
          label={row.stock_risk.replace(/_/g, ' ')}
          tone={RISK_TONE_MAP[row.stock_risk]}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          size="sm"
          variant={row.suggested_purchase_quantity > 0 ? 'default' : 'outline'}
          onClick={() => setConfirmPoItems([row])}
        >
          Create PO
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Restocking & Demand Intelligence"
        subtitle="Reorder point calculations from real sales velocity, supplier lead times, incoming POs, and Pandas backtested forecasting"
        actions={
          activeTab === 'restocking' && selectedItems.length > 0 ? (
            <Button onClick={() => setConfirmPoItems(selectedItems)}>
              <ClipboardPlus className="h-4 w-4" />
              Create Purchase Order ({selectedItems.length})
            </Button>
          ) : null
        }
      />

      <div role="tablist" aria-label="Restocking sections" className="flex flex-wrap gap-2 border-b border-border pb-3">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'restocking'}
          onClick={() => setActiveTab('restocking')}
          className={`inline-flex items-center gap-2 rounded-[8px] px-3.5 py-2 text-sm font-medium transition-colors ${
            activeTab === 'restocking'
              ? 'bg-primary text-primary-foreground'
              : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Boxes className="h-4 w-4" />
          Smart Restocking
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'forecasting'}
          onClick={() => setActiveTab('forecasting')}
          className={`inline-flex items-center gap-2 rounded-[8px] px-3.5 py-2 text-sm font-medium transition-colors ${
            activeTab === 'forecasting'
              ? 'bg-primary text-primary-foreground'
              : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Demand Forecasting (Pandas MAE)
        </button>
      </div>

      {activeTab === 'restocking' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Out of Stock"
              value={summary?.out_of_stock_count ?? 0}
              icon={PackageX}
              tone="error"
            />
            <StatCard
              label="Critical Risk"
              value={summary?.critical_count ?? 0}
              hint="Below reorder point (with incoming)"
              icon={AlertTriangle}
              tone="warning"
            />
            <StatCard
              label="Items to Reorder"
              value={summary?.needs_reorder_count ?? 0}
              hint={`${summary?.total_suggested_units ?? 0} total suggested units`}
              icon={Boxes}
              tone="default"
            />
            <StatCard
              label="Estimated Reorder Cost"
              value={formatINR(summary?.estimated_reorder_cost ?? '0.00')}
              hint={`For ${coverageDays}-day stock coverage`}
              icon={CheckCircle2}
            />
          </div>

          <Card>
            <CardContent className="grid gap-3 p-3 sm:grid-cols-3">
              <FormField htmlFor="rst-lookback" label="Sales Velocity Window (Days)">
                <select
                  id="rst-lookback"
                  value={lookbackDays}
                  onChange={(e) => setLookbackDays(Number(e.target.value))}
                  className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                >
                  <option value={14}>Last 14 Days</option>
                  <option value={30}>Last 30 Days</option>
                  <option value={60}>Last 60 Days</option>
                  <option value={90}>Last 90 Days</option>
                </select>
              </FormField>

              <FormField htmlFor="rst-coverage" label="Target Coverage Period (Days)">
                <select
                  id="rst-coverage"
                  value={coverageDays}
                  onChange={(e) => setCoverageDays(Number(e.target.value))}
                  className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                >
                  <option value={15}>15 Days Coverage</option>
                  <option value={30}>30 Days Coverage</option>
                  <option value={45}>45 Days Coverage</option>
                  <option value={60}>60 Days Coverage</option>
                </select>
              </FormField>

              <FormField htmlFor="rst-safety" label="Safety Stock Buffer (Days)">
                <select
                  id="rst-safety"
                  value={safetyStockDays}
                  onChange={(e) => setSafetyStockDays(Number(e.target.value))}
                  className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                >
                  <option value={0}>0 Days (Minimum Stock Only)</option>
                  <option value={3}>3 Days Buffer</option>
                  <option value={5}>5 Days Buffer</option>
                  <option value={7}>7 Days Buffer</option>
                </select>
              </FormField>
            </CardContent>
          </Card>

          <FilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search product name, SKU, or barcode..."
            hasActiveFilters={Boolean(search || riskFilter)}
            onResetFilters={() => {
              setSearch('')
              setRiskFilter('')
            }}
          >
            <select
              aria-label="Filter by stock risk"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Risk Levels</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
              <option value="CRITICAL">Critical</option>
              <option value="WARNING">Warning</option>
              <option value="LOW_HISTORY">Low History</option>
              <option value="HEALTHY">Healthy</option>
            </select>
          </FilterBar>

          <div className="flex items-start gap-2 rounded-[10px] border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>
              <strong>Formula:</strong> Reorder point = ceil(Avg daily demand &times; Supplier
              delivery lead time) + Safety stock. Suggested purchase quantities deduct both
              current stock and incoming confirmed purchase orders.
            </p>
          </div>

          {restockingQuery.isLoading ? (
            <DashboardSkeleton />
          ) : restockingQuery.isError ? (
            <ErrorState
              message={
                restockingQuery.error instanceof Error
                  ? restockingQuery.error.message
                  : 'Unable to load restocking analysis'
              }
              onRetry={() => void restockingQuery.refetch()}
            />
          ) : (
            <DataTable<RestockingItem>
              compact
              columns={columns}
              data={rows}
              getRowKey={(r) => r.product_id}
              emptyTitle="No matching products"
              emptyDescription="Add active products or clear the risk/search filter to inspect restocking recommendations."
            />
          )}
        </>
      ) : (
        <DemandForecastSection
          products={productsListQuery.data?.results ?? []}
          productId={forecastProductId}
          onProductChange={setForecastProductId}
          lookback={forecastLookback}
          onLookbackChange={setForecastLookback}
          horizon={forecastHorizon}
          onHorizonChange={setForecastHorizon}
          window={forecastWindow}
          onWindowChange={setForecastWindow}
          alpha={forecastAlpha}
          onAlphaChange={setForecastAlpha}
          query={forecastQuery}
        />
      )}

      {confirmPoItems ? (
        <ConfirmRestockPoDialog
          items={confirmPoItems}
          onClose={() => setConfirmPoItems(null)}
          onCreated={() => {
            setConfirmPoItems(null)
            setSelectedIds([])
          }}
        />
      ) : null}
    </div>
  )
}

function DemandForecastSection({
  products,
  productId,
  onProductChange,
  lookback,
  onLookbackChange,
  horizon,
  onHorizonChange,
  window,
  onWindowChange,
  alpha,
  onAlphaChange,
  query,
}: {
  products: { id: number; name: string; sku: string }[]
  productId: string
  onProductChange: (v: string) => void
  lookback: number
  onLookbackChange: (v: number) => void
  horizon: number
  onHorizonChange: (v: number) => void
  window: number
  onWindowChange: (v: number) => void
  alpha: number
  onAlphaChange: (v: number) => void
  query: ReturnType<typeof useQuery<Awaited<ReturnType<typeof fetchDemandForecast>>>>
}) {
  const data = query.data

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <FormField htmlFor="fc-product" label="Forecast Scope">
            <select
              id="fc-product"
              value={productId}
              onChange={(e) => onProductChange(e.target.value)}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Active Store Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </FormField>

          <FormField htmlFor="fc-lookback" label="History Lookback">
            <select
              id="fc-lookback"
              value={lookback}
              onChange={(e) => onLookbackChange(Number(e.target.value))}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value={30}>30 Days</option>
              <option value={60}>60 Days</option>
              <option value={90}>90 Days</option>
              <option value={180}>180 Days</option>
            </select>
          </FormField>

          <FormField htmlFor="fc-horizon" label="Forecast Horizon">
            <select
              id="fc-horizon"
              value={horizon}
              onChange={(e) => onHorizonChange(Number(e.target.value))}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value={7}>Next 7 Days</option>
              <option value={14}>Next 14 Days</option>
              <option value={30}>Next 30 Days</option>
            </select>
          </FormField>

          <FormField htmlFor="fc-window" label="Moving Avg Window">
            <select
              id="fc-window"
              value={window}
              onChange={(e) => onWindowChange(Number(e.target.value))}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value={3}>3-Day Window</option>
              <option value={7}>7-Day Window</option>
              <option value={14}>14-Day Window</option>
            </select>
          </FormField>

          <FormField htmlFor="fc-alpha" label="Smoothing Alpha">
            <select
              id="fc-alpha"
              value={alpha}
              onChange={(e) => onAlphaChange(Number(e.target.value))}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value={0.2}>0.20 (Stable)</option>
              <option value={0.3}>0.30 (Balanced)</option>
              <option value={0.5}>0.50 (Responsive)</option>
            </select>
          </FormField>
        </CardContent>
      </Card>

      {query.isLoading ? (
        <DashboardSkeleton />
      ) : query.isError ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : 'Forecast failed'}
          onRetry={() => void query.refetch()}
        />
      ) : data ? (
        <>
          {!data.sufficient_history ? (
            <Card className="border-warning/40">
              <CardHeader>
                <CardTitle className="text-base">Insufficient Sales History for Modeling</CardTitle>
                <CardDescription>{data.history_summary.reason}</CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Observed span: {data.history_summary.span_days} day(s) · Active sales days:{' '}
                {data.history_summary.active_sale_days} · Units sold:{' '}
                {data.history_summary.total_units_observed}. StockFlow never fabricates missing
                sales history to inflate forecast charts.
              </CardContent>
            </Card>
          ) : data.evaluation ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Selected Model"
                  value={data.evaluation.selected_model_label}
                  hint={`${data.history_summary.train_days} train / ${data.history_summary.test_days} test days`}
                  icon={TrendingUp}
                />
                <StatCard
                  label="Model Test MAE"
                  value={`${data.evaluation.selected_model_mae} units/d`}
                  hint={`MA: ${data.evaluation.moving_average_mae} · Exp: ${data.evaluation.exponential_smoothing_mae}`}
                  icon={CheckCircle2}
                  tone={data.evaluation.beats_baseline ? 'success' : 'warning'}
                />
                <StatCard
                  label="Baseline Mean MAE"
                  value={`${data.evaluation.baseline_mae} units/d`}
                  hint={
                    data.evaluation.beats_baseline
                      ? `Improved by ${data.evaluation.mae_improvement_vs_baseline} units/d`
                      : 'Baseline performed better or equal on this split'
                  }
                  icon={Info}
                />
                <StatCard
                  label={`Next ${data.scope.horizon_days}d Projection`}
                  value={`${data.evaluation.projected_horizon_total_units} units`}
                  hint={`~${data.evaluation.projected_daily_units} units/day`}
                  icon={Boxes}
                />
              </div>

              <ChartCard
                title={`Actual vs Predicted & ${data.scope.horizon_days}-Day Forecast — ${data.scope.label}`}
                subtitle="Causal 1-step predictions on historical dates evaluated on chronological train/test split"
              >
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.series}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="actual"
                        name="Actual Units Sold"
                        stroke="#2563EB"
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="predicted"
                        name="Backtest Predicted"
                        stroke="#059669"
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="baseline"
                        name="Train Mean Baseline"
                        stroke="#64748B"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        dot={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="forecast"
                        name="Future Forecast"
                        stroke="#D97706"
                        strokeDasharray="6 3"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Forecasting Scope &amp; Limitations</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 pl-4 text-xs text-muted-foreground">
                {data.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}

function ConfirmRestockPoDialog({
  items,
  onClose,
  onCreated,
}: {
  items: RestockingItem[]
  onClose: () => void
  onCreated: () => void
}) {
  const defaultSupplier = items.find((i) => i.supplier_id !== null)?.supplier_id
  const [supplierId, setSupplierId] = useState(defaultSupplier ? String(defaultSupplier) : '')
  const [poStatus, setPoStatus] = useState<'DRAFT' | 'ORDERED'>('ORDERED')
  const [quantities, setQuantities] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      items.map((item) => [
        item.product_id,
        String(Math.max(1, item.suggested_purchase_quantity || item.minimum_stock || 1)),
      ]),
    ),
  )

  const navigate = useNavigate()
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', 'restock-modal'],
    queryFn: () => fetchSuppliers({ is_active: 'true', page: 1 }),
  })

  const createMutation = useMutation({
    mutationFn: () => {
      if (!supplierId) {
        throw new Error('Select a supplier before confirming the purchase order.')
      }
      const lineItems = items.map((item) => ({
        product: item.product_id,
        ordered_quantity: Math.max(1, Number(quantities[item.product_id]) || 1),
        unit_cost: Number(item.purchase_price || 0).toFixed(4),
        tax_rate: Number(item.tax_rate || 0).toFixed(2),
      }))
      return createPurchaseOrder({
        supplier: Number(supplierId),
        status: poStatus,
        notes: 'Created from Smart Restocking recommendation',
        items: lineItems,
      })
    },
    onSuccess: (created) => {
      notify({
        variant: 'success',
        title: `Purchase Order ${created.purchase_number} created`,
        description: `Status: ${created.status}. Review or receive goods from Purchases.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
      void queryClient.invalidateQueries({ queryKey: ['restocking'] })
      onCreated()
      navigate(`/purchases/${created.id}`)
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to create purchase order',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const estimatedTotal = items.reduce((sum, item) => {
    const qty = Math.max(1, Number(quantities[item.product_id]) || 1)
    return sum + qty * Number(item.purchase_price || 0)
  }, 0)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-restock-po-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 id="confirm-restock-po-title" className="text-base font-semibold">
              Confirm Purchase Order from Restocking Plan
            </h2>
            <p className="text-xs text-muted-foreground">
              Verify supplier, quantities, and initial status before submitting.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase confirmation"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField htmlFor="cpo-supplier" label="Supplier" required>
              <select
                id="cpo-supplier"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
              >
                <option value="">Select active supplier...</option>
                {(suppliersQuery.data?.results ?? []).map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name} ({sup.delivery_lead_time_days}d lead)
                  </option>
                ))}
              </select>
            </FormField>

            <FormField htmlFor="cpo-status" label="Initial PO Status">
              <select
                id="cpo-status"
                value={poStatus}
                onChange={(e) => setPoStatus(e.target.value as 'DRAFT' | 'ORDERED')}
                className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
              >
                <option value="ORDERED">Ordered (Confirmed Incoming Stock)</option>
                <option value="DRAFT">Draft (Save for Review)</option>
              </select>
            </FormField>
          </div>

          <div className="divide-y divide-border rounded-[10px] border border-border">
            {items.map((item) => (
              <div key={item.product_id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-foreground">{item.name}</p>
                  <p className="text-muted-foreground">
                    SKU: {item.sku} · On hand: {item.current_stock} · Unit cost:{' '}
                    {formatINR(item.purchase_price)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor={`cpo-qty-${item.product_id}`} className="text-muted-foreground">
                    Order Qty:
                  </label>
                  <Input
                    id={`cpo-qty-${item.product_id}`}
                    type="number"
                    min={1}
                    value={quantities[item.product_id] ?? '1'}
                    onChange={(e) =>
                      setQuantities((prev) => ({ ...prev, [item.product_id]: e.target.value }))
                    }
                    className="h-8 w-24 tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-[10px] border border-border bg-muted/30 px-4 py-2.5 text-sm">
            <span className="text-muted-foreground">Estimated Base Order Cost (excl. tax)</span>
            <Badge variant="default" className="tabular-nums">
              {formatINR(estimatedTotal.toFixed(2))}
            </Badge>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3.5">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
            {createMutation.isPending ? 'Creating PO...' : 'Confirm & Create Purchase Order'}
          </Button>
        </div>
      </div>
    </div>
  )
}
