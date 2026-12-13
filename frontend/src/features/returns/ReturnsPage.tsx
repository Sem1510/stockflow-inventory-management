import { useQuery } from '@tanstack/react-query'
import { Download, Plus, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { Pagination } from '@/components/shared/Pagination'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ProcessReturnDialog } from '@/features/returns/ProcessReturnDialog'
import { ReturnReceiptModal } from '@/features/returns/ReturnReceiptModal'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { downloadReturnReceiptPdf, fetchReturns } from '@/services/returnService'
import type { ReturnRecord } from '@/types/returns'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

export function ReturnsPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [settlementFilter, setSettlementFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [processOpen, setProcessOpen] = useState(false)
  const [previewReturn, setPreviewReturn] = useState<ReturnRecord | null>(null)

  const returnsQuery = useQuery({
    queryKey: ['returns', 'list', page, search, settlementFilter, dateFrom, dateTo],
    queryFn: () =>
      fetchReturns({
        page,
        search: search || undefined,
        settlement_type: settlementFilter || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  })

  const rows = returnsQuery.data?.results ?? []
  const totalCount = returnsQuery.data?.count ?? 0

  const columns: DataTableColumn<ReturnRecord>[] = [
    {
      key: 'return_number',
      header: 'Return #',
      render: (row) => <span className="font-medium tabular-nums">{row.return_number}</span>,
    },
    {
      key: 'created_at',
      header: 'Date',
      render: (row) => (
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatDateTimeIST(row.created_at)}
        </span>
      ),
    },
    {
      key: 'invoice_number',
      header: 'Original Invoice',
      render: (row) => (
        <Link
          to={`/sales/${row.sale}`}
          className="font-medium text-primary hover:underline tabular-nums"
        >
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: 'customer_name',
      header: 'Customer',
      render: (row) => <span>{row.customer_name}</span>,
    },
    {
      key: 'items',
      header: 'Returned Items',
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          {row.items.map((item) => (
            <div key={item.id}>
              <span>
                {item.product_name} × {item.quantity}
              </span>{' '}
              <span className={item.is_restockable ? 'text-success' : 'text-warning'}>
                ({item.is_restockable ? 'Sellable · Restocked' : 'Damaged · Not restocked'})
              </span>
            </div>
          ))}
        </div>
      ),
    },
    {
      key: 'settlement_type',
      header: 'Settlement',
      render: (row) => (
        <StatusBadge
          status={row.settlement_type}
          label={
            row.settlement_type === 'CREDIT'
              ? 'Credit Note'
              : `Refund${row.refund_payment ? ` (${row.refund_payment.payment_method})` : ''}`
          }
          tone={row.settlement_type === 'CREDIT' ? 'warning' : 'info'}
        />
      ),
    },
    {
      key: 'refund_amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span className="font-semibold tabular-nums">{formatINR(row.refund_amount)}</span>
      ),
    },
    {
      key: 'approved_by',
      header: 'Approved By',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.approved_by_name || '—'}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Receipt',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            title="Print return receipt"
            onClick={() => setPreviewReturn(row)}
          >
            <Printer className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Download PDF"
            onClick={() => void downloadReturnReceiptPdf(row.id, row.return_number)}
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
        title="Returns & Refunds"
        subtitle="Inspect returns, approve sellable restocks vs damaged write-offs, and print refund/credit notes"
        actions={
          <Button onClick={() => setProcessOpen(true)}>
            <Plus className="h-4 w-4" />
            Process Return
          </Button>
        }
        filters={
          <FilterBar
            searchValue={search}
            onSearchChange={(val) => {
              setSearch(val)
              setPage(1)
            }}
            searchPlaceholder="Search by return #, invoice #, or customer..."
            hasActiveFilters={Boolean(search || settlementFilter || dateFrom || dateTo)}
            onResetFilters={() => {
              setSearch('')
              setSettlementFilter('')
              setDateFrom('')
              setDateTo('')
              setPage(1)
            }}
          >
            <select
              aria-label="Filter by settlement type"
              value={settlementFilter}
              onChange={(e) => {
                setSettlementFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Settlements</option>
              <option value="REFUND">Refund</option>
              <option value="CREDIT">Credit Adjustment</option>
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
          isLoading={returnsQuery.isLoading}
          error={
            returnsQuery.isError
              ? returnsQuery.error instanceof Error
                ? returnsQuery.error.message
                : 'Failed to load returns'
              : null
          }
          onRetry={() => void returnsQuery.refetch()}
          emptyTitle="No returns processed yet"
          emptyDescription="Search an invoice to process a sellable restock, damaged return, cash/bank refund, or credit adjustment."
          emptyAction={
            <Button size="sm" onClick={() => setProcessOpen(true)}>
              Process Return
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

      {processOpen ? (
        <ProcessReturnDialog onClose={() => setProcessOpen(false)} />
      ) : null}

      {previewReturn ? (
        <ReturnReceiptModal
          returnId={previewReturn.id}
          returnNumber={previewReturn.return_number}
          onClose={() => setPreviewReturn(null)}
        />
      ) : null}
    </>
  )
}
