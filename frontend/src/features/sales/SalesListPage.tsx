import { useQuery } from '@tanstack/react-query'
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Eye,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Wallet,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ProcessReturnDialog } from '@/features/returns/ProcessReturnDialog'
import { InvoicePreviewModal } from '@/features/sales/InvoicePreviewModal'
import { RecordSalePaymentDialog } from '@/features/sales/RecordSalePaymentDialog'
import { useAuth } from '@/hooks/useAuth'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import {
  downloadSaleInvoicePdf,
  fetchSales,
  fetchSalesStats,
} from '@/services/salesService'
import type { SaleListItem } from '@/types/sales'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

export function SalesListPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [previewSale, setPreviewSale] = useState<SaleListItem | null>(null)
  const [paymentTarget, setPaymentTarget] = useState<SaleListItem | null>(null)
  const [returnSaleId, setReturnSaleId] = useState<number | null>(null)

  const { hasPermission } = useAuth()
  const canManageReturns = hasPermission('manage_returns')
  const canManagePayments = hasPermission('manage_payments')

  const salesQuery = useQuery({
    queryKey: ['sales', 'list', page, search, statusFilter, paymentMethod, dateFrom, dateTo],
    queryFn: () =>
      fetchSales({
        page,
        search: search || undefined,
        status: statusFilter || undefined,
        payment_method: paymentMethod || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  })

  const statsQuery = useQuery({
    queryKey: ['sales', 'stats'],
    queryFn: fetchSalesStats,
  })

  const sales = salesQuery.data?.results ?? []
  const totalCount = salesQuery.data?.count ?? 0
  const stats = statsQuery.data

  const columns: DataTableColumn<SaleListItem>[] = [
    {
      key: 'invoice_number',
      header: 'Invoice #',
      render: (row) => (
        <Link
          to={`/sales/${row.id}`}
          className="font-medium text-primary hover:underline tabular-nums"
        >
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: 'created_at',
      header: 'Date & Time',
      render: (row) => (
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatDateTimeIST(row.created_at)}
        </span>
      ),
    },
    {
      key: 'customer_name',
      header: 'Customer',
      render: (row) =>
        row.customer ? (
          <Link to={`/customers/${row.customer}`} className="hover:underline">
            {row.customer_name}
          </Link>
        ) : (
          <span className="text-muted-foreground">Walk-in Customer</span>
        ),
    },
    {
      key: 'payment_methods',
      header: 'Payment',
      render: (row) =>
        row.payment_methods.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {row.payment_methods.map((m, idx) => (
              <StatusBadge key={`${row.id}-${m}-${idx}`} status={m} tone="info" />
            ))}
          </div>
        ) : (
          <StatusBadge status="CREDIT" label="Credit" tone="warning" />
        ),
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (row) => (
        <span className="font-medium tabular-nums">{formatINR(row.total_amount)}</span>
      ),
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-success">{formatINR(row.amount_paid)}</span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Balance Due',
      align: 'right',
      render: (row) => (
        <span
          className={`tabular-nums font-medium ${Number(row.outstanding_amount) > 0 ? 'text-warning' : ''}`}
        >
          {formatINR(row.outstanding_amount)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button asChild size="sm" variant="ghost" title="View invoice details">
            <Link to={`/sales/${row.id}`}>
              <Eye className="h-3.5 w-3.5" />
            </Link>
          </Button>
          {canManagePayments &&
          row.status !== 'VOIDED' &&
          Number(row.outstanding_amount) > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              title="Record payment"
              onClick={() => setPaymentTarget(row)}
            >
              <CreditCard className="h-3.5 w-3.5 text-primary" />
            </Button>
          ) : null}
          {canManageReturns && row.status !== 'VOIDED' ? (
            <Button
              size="sm"
              variant="ghost"
              title="Process return"
              onClick={() => setReturnSaleId(row.id)}
            >
              <RotateCcw className="h-3.5 w-3.5 text-warning" />
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            title="Print preview"
            onClick={() => setPreviewSale(row)}
          >
            <Printer className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Download A4 PDF"
            onClick={() => void downloadSaleInvoicePdf(row.id, row.invoice_number, 'a4')}
          >
            <Download className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <>
      <ManagementPageLayout
        title="Sales & Invoices"
        subtitle="Track completed POS sales, collect outstanding invoice balances, print PDFs, and process returns"
        actions={
          <Button asChild>
            <Link to="/pos">
              <Plus className="h-4 w-4" />
              New Sale (POS)
            </Link>
          </Button>
        }
        summaryStrip={
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Sales"
              value={stats ? formatINR(stats.total_sales_amount) : '—'}
              hint={stats ? `${stats.total_sales_count} active invoice(s)` : 'Loading...'}
              icon={ReceiptText}
              loading={statsQuery.isLoading}
            />
            <StatCard
              label="Paid Invoices"
              value={stats ? stats.paid_count : '—'}
              hint={stats ? `Collected ${formatINR(stats.total_collected)}` : ''}
              icon={CheckCircle2}
              tone="success"
              loading={statsQuery.isLoading}
            />
            <StatCard
              label="Partially Paid"
              value={stats ? stats.partially_paid_count : '—'}
              hint="Awaiting remaining balance"
              icon={Clock}
              tone={stats && stats.partially_paid_count > 0 ? 'warning' : 'default'}
              loading={statsQuery.isLoading}
            />
            <StatCard
              label="Unpaid Invoices"
              value={stats ? stats.unpaid_count : '—'}
              hint={stats ? `Total due ${formatINR(stats.total_outstanding)}` : ''}
              icon={Wallet}
              tone={stats && stats.unpaid_count > 0 ? 'error' : 'default'}
              loading={statsQuery.isLoading}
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
            searchPlaceholder="Search by invoice #, customer name, or phone..."
            hasActiveFilters={Boolean(
              search || statusFilter || paymentMethod || dateFrom || dateTo,
            )}
            onResetFilters={() => {
              setSearch('')
              setStatusFilter('')
              setPaymentMethod('')
              setDateFrom('')
              setDateTo('')
              setPage(1)
            }}
          >
            <select
              aria-label="Filter by invoice status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="PAID">Paid</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="UNPAID">Unpaid (Credit)</option>
              <option value="VOIDED">Voided</option>
            </select>

            <select
              aria-label="Filter by payment method"
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value)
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
          data={sales}
          getRowKey={(r) => r.id}
          isLoading={salesQuery.isLoading}
          error={
            salesQuery.isError
              ? salesQuery.error instanceof Error
                ? salesQuery.error.message
                : 'Failed to load sales'
              : null
          }
          onRetry={() => void salesQuery.refetch()}
          emptyTitle="No sales recorded yet"
          emptyDescription="Complete your first POS checkout to generate invoices and track payments."
          emptyAction={
            <Button asChild size="sm">
              <Link to="/pos">Open POS Billing</Link>
            </Button>
          }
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

      {previewSale ? (
        <InvoicePreviewModal
          saleId={previewSale.id}
          invoiceNumber={previewSale.invoice_number}
          onClose={() => setPreviewSale(null)}
        />
      ) : null}

      {paymentTarget ? (
        <RecordSalePaymentDialog
          saleId={paymentTarget.id}
          invoiceNumber={paymentTarget.invoice_number}
          customerName={paymentTarget.customer_name}
          outstandingAmount={paymentTarget.outstanding_amount}
          onClose={() => setPaymentTarget(null)}
        />
      ) : null}

      {returnSaleId !== null ? (
        <ProcessReturnDialog
          initialSaleId={returnSaleId}
          onClose={() => setReturnSaleId(null)}
        />
      ) : null}
    </>
  )
}
