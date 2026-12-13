import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Clock,
  IndianRupee,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { ChartCard } from '@/components/shared/ChartCard'
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useAuth } from '@/hooks/useAuth'
import { useDashboardSummary } from '@/hooks/useDashboardSummary'
import { ApiError } from '@/services/apiClient'
import type {
  BestSellingProduct,
  DashboardDateRange,
  RecentTransaction,
} from '@/types/dashboard'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

const RANGE_OPTIONS: { value: DashboardDateRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
]

const INVENTORY_BAR_COLORS: Record<string, string> = {
  in_stock: '#059669',
  low_stock: '#D97706',
  out_of_stock: '#DC2626',
}

export function DashboardPage() {
  const [dateRange, setDateRange] = useState<DashboardDateRange>('30d')
  const { auth, hasPermission } = useAuth()

  const hasBusiness = Boolean(auth?.active_business)
  const dashboardQuery = useDashboardSummary(dateRange, hasBusiness)

  if (!hasBusiness && auth?.user.is_platform_admin) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Platform Workspace"
          subtitle="You are signed in as a Platform Administrator without an active tenant membership."
          actions={
            <Button asChild>
              <Link to="/platform">Open Platform Admin</Link>
            </Button>
          }
        />
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Manage registered businesses, tenant activation states, and onboarding from
            the Platform Administration console.
          </CardContent>
        </Card>
      </div>
    )
  }

  const data = dashboardQuery.data
  const errorMessage =
    dashboardQuery.error instanceof ApiError
      ? dashboardQuery.error.message
      : dashboardQuery.error instanceof Error
        ? dashboardQuery.error.message
        : null

  const bestSellingColumns: DataTableColumn<BestSellingProduct>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.name}</p>
          <p className="text-xs text-muted-foreground">{row.sku}</p>
        </div>
      ),
    },
    {
      key: 'units_sold',
      header: 'Units Sold',
      align: 'right',
      render: (row) => <span className="font-medium">{row.units_sold}</span>,
    },
    {
      key: 'revenue',
      header: 'Revenue',
      align: 'right',
      render: (row) => <span className="font-semibold">{formatINR(row.revenue)}</span>,
    },
  ]

  const transactionColumns: DataTableColumn<RecentTransaction>[] = [
    {
      key: 'invoice_number',
      header: 'Invoice',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground tabular-nums">{row.invoice_number}</p>
          <p className="text-xs text-muted-foreground">{row.customer_name}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'created_at',
      header: 'Date (IST)',
      render: (row) => (
        <span className="tabular-nums text-xs text-muted-foreground">
          {formatDateTimeIST(row.created_at)}
        </span>
      ),
    },
    {
      key: 'total_amount',
      header: 'Amount',
      align: 'right',
      render: (row) => <span className="font-semibold">{formatINR(row.total_amount)}</span>,
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle={
          auth?.active_business
            ? `Real-time operational overview for ${auth.active_business.name} (${auth.active_business.currency}, Asia/Kolkata).`
            : 'Real-time operational overview.'
        }
        badge={
          auth?.active_membership ? (
            <Badge variant="outline">{auth.active_membership.role}</Badge>
          ) : undefined
        }
        actions={
          <div className="flex items-center gap-1.5 rounded-[8px] border border-border bg-card px-2.5 py-1">
            <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <select
              aria-label="Dashboard date range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DashboardDateRange)}
              className="h-7 bg-transparent text-sm font-medium text-foreground focus:outline-none"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* Quick Actions Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-card px-4 py-2.5">
        <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Quick Actions
        </span>
        {hasPermission('use_pos') && (
          <Button asChild variant="outline" size="sm">
            <Link to="/pos">
              Open POS Billing
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
        {hasPermission('manage_products') && (
          <Button asChild variant="outline" size="sm">
            <Link to="/products">
              Manage Products
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
        {hasPermission('manage_purchases') && (
          <Button asChild variant="outline" size="sm">
            <Link to="/purchases">
              Create Purchase Order
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
        {hasPermission('manage_expenses') && (
          <Button asChild variant="outline" size="sm">
            <Link to="/expenses">
              Record Expense
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
        {hasPermission('view_reports') && (
          <Button asChild variant="outline" size="sm">
            <Link to="/reports">
              Financial Reports
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>

      {dashboardQuery.isLoading ? (
        <DashboardSkeleton />
      ) : errorMessage ? (
        <ErrorState
          title="Unable to load dashboard metrics"
          message={errorMessage}
          onRetry={() => void dashboardQuery.refetch()}
        />
      ) : data ? (
        <>
          {/* KPI Grid */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              label="Total Revenue"
              value={formatINR(data.kpis.total_revenue)}
              hint={`${data.kpis.range_orders_count} completed orders in period`}
              icon={IndianRupee}
              tone="default"
            />

            <StatCard
              label="Today's Sales"
              value={formatINR(data.kpis.todays_sales)}
              hint={`${data.kpis.todays_orders_count} invoices today (IST)`}
              icon={ShoppingBag}
              tone="success"
            />

            {data.kpis.gross_profit !== null ? (
              <StatCard
                label="Gross Profit"
                value={formatINR(data.kpis.gross_profit)}
                hint={
                  data.kpis.operating_profit_estimate != null
                    ? `Net rev ${formatINR(data.kpis.net_revenue ?? '0')} · Op. est. ${formatINR(data.kpis.operating_profit_estimate)}`
                    : 'Revenue minus historical COGS'
                }
                icon={TrendingUp}
                tone="success"
              />
            ) : (
              <StatCard
                label="Gross Profit"
                value="Restricted"
                hint="Visible to Business Owners & Managers"
                icon={TrendingUp}
                tone="default"
              />
            )}

            <StatCard
              label="Total Products"
              value={data.kpis.total_products}
              hint={
                data.kpis.inventory_valuation != null
                  ? `Stock valuation ${formatINR(data.kpis.inventory_valuation)}`
                  : 'Active catalog SKUs'
              }
              icon={Package}
              tone="default"
            />

            <StatCard
              label="Low-Stock Items"
              value={data.kpis.low_stock_items}
              hint="At or below minimum stock threshold"
              icon={AlertTriangle}
              tone={data.kpis.low_stock_items > 0 ? 'warning' : 'success'}
            />

            <StatCard
              label="Outstanding Payments"
              value={formatINR(data.kpis.outstanding_payments)}
              hint="Unpaid & partially paid invoices"
              icon={Clock}
              tone={Number(data.kpis.outstanding_payments) > 0 ? 'error' : 'success'}
            />
          </div>

          {/* Charts Row */}
          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard
              title="Sales Performance"
              subtitle="Daily revenue in INR across selected date range"
              isEmpty={data.sales_performance.length === 0}
              emptyTitle="No sales recorded in this period"
              emptyDescription="Completed POS and invoice sales will plot here automatically."
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data.sales_performance}
                  margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                  />
                  <Tooltip
                    formatter={(val) => [formatINR(Number(val ?? 0)), 'Revenue']}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#2563EB"
                    strokeWidth={2}
                    fill="#2563EB"
                    fillOpacity={0.12}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Inventory Status"
              subtitle="Distribution of active SKUs by stock health"
              isEmpty={data.kpis.total_products === 0}
              emptyTitle="No products in catalog yet"
              emptyDescription="Add products and opening stock to monitor stock distribution."
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.inventory_status}
                  margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="status"
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    width={40}
                  />
                  <Tooltip formatter={(val) => [Number(val ?? 0), 'SKUs']} />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                    {data.inventory_status.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={INVENTORY_BAR_COLORS[entry.key] ?? '#2563EB'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Tables & Alerts Row */}
          <div className="grid gap-6 xl:grid-cols-3">
            <div className="min-w-0 space-y-3 xl:col-span-1">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Best-Selling Products</h2>
                <span className="text-xs text-muted-foreground">Top 5</span>
              </div>
              <DataTable
                columns={bestSellingColumns}
                data={data.best_selling_products}
                getRowKey={(row) => row.product_id}
                emptyTitle="No product sales yet"
                emptyDescription="Top-performing SKUs will rank here once invoices are completed."
              />
            </div>

            <div className="min-w-0 space-y-3 xl:col-span-1">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Recent Transactions</h2>
                <Link
                  to="/sales"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  View all
                </Link>
              </div>
              <DataTable
                columns={transactionColumns}
                data={data.recent_transactions}
                getRowKey={(row) => row.id}
                emptyTitle="No transactions yet"
                emptyDescription="Recent POS bills and invoices will appear here."
              />
            </div>

            <Card className="min-w-0 xl:col-span-1">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle>Low-Stock Alerts</CardTitle>
                  <Badge variant={data.low_stock_alerts.length > 0 ? 'warning' : 'success'}>
                    {data.low_stock_alerts.length} alerts
                  </Badge>
                </div>
                <CardDescription>
                  Products at or below configured minimum stock levels.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.low_stock_alerts.length === 0 ? (
                  <EmptyState
                    title="All stock levels healthy"
                    description="No active products are currently below their minimum stock threshold."
                    className="bg-muted/20 py-8"
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {data.low_stock_alerts.map((item) => (
                      <li
                        key={item.product_id}
                        className="flex items-center justify-between gap-3 rounded-[8px] border border-border p-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {item.sku} • Min: {item.minimum_stock}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="tabular-nums text-xs font-semibold">
                            {item.available_quantity} left
                          </span>
                          <StatusBadge status={item.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  )
}
