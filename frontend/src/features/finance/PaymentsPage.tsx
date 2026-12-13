import { useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, IndianRupee } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Input } from '@/components/ui/input'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { fetchPayments, fetchPaymentSummary } from '@/services/financeService'
import type { PaymentLedgerItem } from '@/types/finance'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

export function PaymentsPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [direction, setDirection] = useState('')
  const [method, setMethod] = useState('')
  const [targetType, setTargetType] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const paymentsQuery = useQuery({
    queryKey: ['payments', 'list', page, search, direction, method, targetType, dateFrom, dateTo],
    queryFn: () =>
      fetchPayments({
        page,
        search: search || undefined,
        direction: direction || undefined,
        payment_method: method || undefined,
        target_type: targetType || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  })

  const summaryQuery = useQuery({
    queryKey: ['payments', 'summary'],
    queryFn: fetchPaymentSummary,
  })

  const rows = paymentsQuery.data?.results ?? []
  const totalCount = paymentsQuery.data?.count ?? 0
  const summary = summaryQuery.data

  const columns: DataTableColumn<PaymentLedgerItem>[] = [
    {
      key: 'payment_date',
      header: 'Date & Time',
      render: (row) => (
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatDateTimeIST(row.payment_date)}
        </span>
      ),
    },
    {
      key: 'direction',
      header: 'Direction',
      render: (row) => (
        <StatusBadge
          status={row.direction}
          label={row.direction === 'INBOUND' ? 'Incoming' : 'Outgoing'}
          tone={row.direction === 'INBOUND' ? 'success' : 'warning'}
        />
      ),
    },
    {
      key: 'reference_label',
      header: 'Document',
      render: (row) => {
        if (row.target_type === 'SALE' && row.target_id) {
          return (
            <Link
              to={`/sales/${row.target_id}`}
              className="font-medium text-primary hover:underline tabular-nums"
            >
              {row.reference_label}
            </Link>
          )
        }
        if (row.target_type === 'PURCHASE' && row.target_id) {
          return (
            <Link
              to={`/purchases/${row.target_id}`}
              className="font-medium text-primary hover:underline tabular-nums"
            >
              {row.reference_label}
            </Link>
          )
        }
        return (
          <Link to="/returns" className="font-medium text-primary hover:underline tabular-nums">
            {row.reference_label}
          </Link>
        )
      },
    },
    {
      key: 'party_name',
      header: 'Customer / Supplier',
      render: (row) => <span>{row.party_name}</span>,
    },
    {
      key: 'payment_method',
      header: 'Method',
      render: (row) => <StatusBadge status={row.payment_method} tone="info" />,
    },
    {
      key: 'reference_number',
      header: 'Reference #',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.reference_number || '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span
          className={`font-semibold tabular-nums ${
            row.direction === 'INBOUND' ? 'text-success' : 'text-foreground'
          }`}
        >
          {row.direction === 'INBOUND' ? '+' : '-'} {formatINR(row.amount)}
        </span>
      ),
    },
    {
      key: 'employee',
      header: 'Recorded By',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.employee_name}</span>
      ),
    },
  ]

  return (
    <ManagementPageLayout
      title="Payments Ledger"
      subtitle="Audit incoming customer payments, supplier payouts, and customer refund disbursements"
      summaryStrip={
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Incoming Receipts"
            value={summary ? formatINR(summary.total_inbound) : '—'}
            hint="Completed customer & invoice payments"
            icon={ArrowDownLeft}
            tone="success"
            loading={summaryQuery.isLoading}
          />
          <StatCard
            label="Outgoing Payouts"
            value={summary ? formatINR(summary.total_outbound) : '—'}
            hint="Supplier payments & sales refunds"
            icon={ArrowUpRight}
            tone="warning"
            loading={summaryQuery.isLoading}
          />
          <StatCard
            label="Net Payment Flow"
            value={summary ? formatINR(summary.net_cashflow) : '—'}
            hint={summary ? `${summary.total_count} payment record(s)` : ''}
            icon={IndianRupee}
            loading={summaryQuery.isLoading}
          />
        </div>
      }
      filters={
        <FilterBar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val)
            setPage(1)
          }}
          searchPlaceholder="Search reference #, invoice #, PO #, customer, or supplier..."
          hasActiveFilters={Boolean(
            search || direction || method || targetType || dateFrom || dateTo,
          )}
          onResetFilters={() => {
            setSearch('')
            setDirection('')
            setMethod('')
            setTargetType('')
            setDateFrom('')
            setDateTo('')
            setPage(1)
          }}
        >
          <select
            aria-label="Filter by payment direction"
            value={direction}
            onChange={(e) => {
              setDirection(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
          >
            <option value="">All Directions</option>
            <option value="INBOUND">Incoming</option>
            <option value="OUTBOUND">Outgoing</option>
          </select>

          <select
            aria-label="Filter by payment method"
            value={method}
            onChange={(e) => {
              setMethod(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
          >
            <option value="">All Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
          </select>

          <select
            aria-label="Filter by source document"
            value={targetType}
            onChange={(e) => {
              setTargetType(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
          >
            <option value="">All Sources</option>
            <option value="SALE">Sales Invoices</option>
            <option value="PURCHASE">Supplier Purchases</option>
            <option value="RETURN">Sales Refunds</option>
          </select>

          <Input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value)
              setPage(1)
            }}
            className="h-9 w-36"
          />
          <Input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value)
              setPage(1)
            }}
            className="h-9 w-36"
          />
        </FilterBar>
      }
    >
      <DataTable
        columns={columns}
        data={rows}
        getRowKey={(r) => r.id}
        isLoading={paymentsQuery.isLoading}
        error={
          paymentsQuery.isError
            ? paymentsQuery.error instanceof Error
              ? paymentsQuery.error.message
              : 'Failed to load payments'
            : null
        }
        onRetry={() => void paymentsQuery.refetch()}
        emptyTitle="No payment transactions yet"
        emptyDescription="POS checkouts, invoice collections, supplier payouts, and return refunds will appear here."
        footer={
          totalCount > 0 ? (
            <Pagination
              page={page}
              pageSize={25}
              totalCount={totalCount}
              onPageChange={setPage}
            />
          ) : undefined
        }
      />
    </ManagementPageLayout>
  )
}
