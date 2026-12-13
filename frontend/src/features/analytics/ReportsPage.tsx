import { useQuery } from '@tanstack/react-query'
import { Download, FileSpreadsheet, FileText } from 'lucide-react'
import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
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
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { downloadReportExport, fetchReport } from '@/services/reportService'
import { REPORT_CATALOG, type ReportChartPoint, type ReportKey } from '@/types/reports'

const CHART_COLORS = ['#2563EB', '#059669', '#D97706', '#DC2626', '#64748B', '#1D4ED8']

function formatKpiValue(label: string, val: string | number): string {
  if (typeof val === 'number') return String(val)
  const lower = label.toLowerCase()
  if (lower.includes('%') || lower.includes('units') || lower.includes('orders')) {
    return val
  }
  const num = Number(val)
  if (!Number.isNaN(num) && /\.\d{2}$/.test(val)) {
    return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
  return val
}

function renderDynamicChart(
  type: 'line' | 'bar' | 'donut',
  data: ReportChartPoint[],
) {
  if (data.length === 0) {
    return (
      <EmptyState
        title="No chart data in selected range"
        description="Adjust the date range or record transactions to visualize this metric."
      />
    )
  }

  if (type === 'line') {
    return (
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} />
          <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
          <Tooltip />
          <Line
            type="monotone"
            dataKey="value"
            stroke="#2563EB"
            strokeWidth={2.5}
            dot={{ r: 3, fill: '#2563EB' }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    )
  }

  if (type === 'donut') {
    return (
      <ResponsiveContainer width="100%" height={280}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            cx="50%"
            cy="50%"
            innerRadius={62}
            outerRadius={98}
            paddingAngle={2}
            isAnimationActive={false}
          >
            {data.map((entry, idx) => (
              <Cell
                key={`${entry.label}-${idx}`}
                fill={CHART_COLORS[idx % CHART_COLORS.length]}
              />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
        <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
        <Tooltip />
        <Bar dataKey="value" radius={[6, 6, 0, 0]} isAnimationActive={false}>
          {data.map((entry, idx) => (
            <Cell
              key={`${entry.label}-${idx}`}
              fill={CHART_COLORS[idx % CHART_COLORS.length]}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

export function ReportsPage() {
  const [reportKey, setReportKey] = useState<ReportKey>('gross_profit')
  const [preset, setPreset] = useState<string>('30d')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const { notify } = useToast()

  const queryParams = {
    report_key: reportKey,
    preset: dateFrom || dateTo ? undefined : preset,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
  }

  const reportQuery = useQuery({
    queryKey: ['reports', queryParams],
    queryFn: () => fetchReport(queryParams),
  })

  const handleExport = async (format: 'csv' | 'pdf') => {
    try {
      await downloadReportExport(format, queryParams)
    } catch (err) {
      notify({
        variant: 'error',
        title: `Export ${format.toUpperCase()} failed`,
        description: err instanceof Error ? err.message : 'Unable to export report',
      })
    }
  }

  const report = reportQuery.data

  const tableColumns: DataTableColumn<Record<string, string | number>>[] = (
    report?.columns ?? []
  ).map((col) => ({
    key: col.key,
    header: col.label,
    align: col.align,
    render: (row) => (
      <span className={col.align === 'right' ? 'tabular-nums font-medium' : ''}>
        {String(row[col.key] ?? '—')}
      </span>
    ),
  }))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Financial Analytics"
        subtitle="18 authoritative business-timezone reports across sales, profitability, expenses, inventory, and balances"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void handleExport('csv')}>
              <FileSpreadsheet className="h-4 w-4" />
              Export CSV
            </Button>
            <Button onClick={() => void handleExport('pdf')}>
              <FileText className="h-4 w-4" />
              Export PDF
            </Button>
          </div>
        }
      />

      {/* Report Selector & Date Range Controls */}
      <div className="grid gap-3 rounded-[12px] border border-border bg-card p-4 shadow-xs lg:grid-cols-12">
        <div className="lg:col-span-5">
          <label
            htmlFor="report-selector"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Select Report (18 Available)
          </label>
          <select
            id="report-selector"
            value={reportKey}
            onChange={(e) => setReportKey(e.target.value as ReportKey)}
            className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm font-medium"
          >
            {REPORT_CATALOG.map((grp) => (
              <optgroup key={grp.group} label={grp.group}>
                {grp.items.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3">
          <label
            htmlFor="report-preset"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Quick Period
          </label>
          <select
            id="report-preset"
            value={dateFrom || dateTo ? 'custom' : preset}
            onChange={(e) => {
              const val = e.target.value
              if (val !== 'custom') {
                setDateFrom('')
                setDateTo('')
                setPreset(val)
              }
            }}
            className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="this_month">This Month</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
            {dateFrom || dateTo ? <option value="custom">Custom Range</option> : null}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label
            htmlFor="report-date-from"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            From Date
          </label>
          <Input
            id="report-date-from"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9"
          />
        </div>

        <div className="lg:col-span-2">
          <label
            htmlFor="report-date-to"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            To Date
          </label>
          <Input
            id="report-date-to"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9"
          />
        </div>
      </div>

      {reportQuery.isLoading ? (
        <DashboardSkeleton />
      ) : reportQuery.isError || !report ? (
        <ErrorState
          message={
            reportQuery.error instanceof Error
              ? reportQuery.error.message
              : 'Unable to load report'
          }
          onRetry={() => void reportQuery.refetch()}
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              <strong className="text-sm font-semibold text-foreground">{report.title}</strong> —{' '}
              {report.description}
            </span>
            <span className="tabular-nums">
              {report.date_from} → {report.date_to} ({report.timezone})
            </span>
          </div>

          {/* KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {report.kpis.map((kpi) => (
              <StatCard
                key={kpi.label}
                label={kpi.label}
                value={formatKpiValue(kpi.label, kpi.value)}
                tone={kpi.tone ?? 'default'}
              />
            ))}
          </div>

          {/* Charts */}
          <div
            className={`grid gap-6 ${
              report.secondary_chart_type ? 'lg:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            <ChartCard title={report.chart_title} subtitle={`${report.date_from} to ${report.date_to}`}>
              {renderDynamicChart(report.chart_type, report.chart_series)}
            </ChartCard>

            {report.secondary_chart_type ? (
              <ChartCard
                title={report.secondary_chart_title}
                subtitle={`${report.date_from} to ${report.date_to}`}
              >
                {renderDynamicChart(report.secondary_chart_type, report.secondary_chart_series)}
              </ChartCard>
            ) : null}
          </div>

          {/* Detailed Data Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Detailed Report Data</h2>
              <Button size="sm" variant="ghost" onClick={() => void handleExport('csv')}>
                <Download className="h-3.5 w-3.5" />
                Download Table CSV
              </Button>
            </div>
            <DataTable
              columns={tableColumns}
              data={report.rows.map((r, i) => ({ ...r, _rowKey: i }))}
              getRowKey={(r) => r._rowKey}
              emptyTitle="No data for selected criteria"
              emptyDescription="Try expanding the date range or selecting another report."
            />
          </div>
        </div>
      )}
    </div>
  )
}
