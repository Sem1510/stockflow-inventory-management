import { useQuery } from '@tanstack/react-query'
import { ClipboardList, Eye, IndianRupee, PackageCheck, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { ApiError } from '@/services/apiClient'
import { fetchPurchases, fetchSuppliers } from '@/services/procurementService'
import type { PurchaseListItem } from '@/types/procurement'
import { formatINR } from '@/utils/formatters'

const STATUS_OPTIONS = [
  'DRAFT',
  'ORDERED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const

export function PurchasesPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [supplierFilter, setSupplierFilter] = useState('')

  const purchasesQuery = useQuery({
    queryKey: ['purchases', page, search, statusFilter, supplierFilter],
    queryFn: () =>
      fetchPurchases({
        page,
        search: search || undefined,
        status: statusFilter || undefined,
        supplier: supplierFilter || undefined,
      }),
  })

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', 'all'],
    queryFn: () => fetchSuppliers({ page: 1 }),
  })

  const rows = purchasesQuery.data?.results ?? []
  const totalCount = purchasesQuery.data?.count ?? 0
  const suppliers = suppliersQuery.data?.results ?? []

  const openOrdersCount = rows.filter(
    (p) => p.status === 'ORDERED' || p.status === 'PARTIALLY_RECEIVED',
  ).length
  const pageLiability = rows.reduce((acc, p) => acc + Number(p.documented_liability || 0), 0)

  const columns: DataTableColumn<PurchaseListItem>[] = [
    {
      key: 'purchase_number',
      header: 'PO Number',
      render: (row) => (
        <div>
          <Link
            to={`/purchases/${row.id}`}
            className="font-semibold text-primary hover:underline tabular-nums"
          >
            {row.purchase_number}
          </Link>
          {row.supplier_invoice_number && (
            <p className="text-xs text-muted-foreground">
              Inv: {row.supplier_invoice_number}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (row) => (
        <div>
          <Link to={`/suppliers/${row.supplier}`} className="font-medium hover:underline">
            {row.supplier_name}
          </Link>
          <p className="text-xs text-muted-foreground">{row.item_count} line items</p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Order / Expected',
      render: (row) => (
        <div className="tabular-nums text-xs">
          <p>{row.order_date}</p>
          <p className="text-muted-foreground">
            {row.expected_date ? `Exp: ${row.expected_date}` : 'No ETA'}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'total_amount',
      header: 'PO Total',
      align: 'right',
      render: (row) => <span className="font-medium">{formatINR(row.total_amount)}</span>,
    },
    {
      key: 'liability',
      header: 'Liability / Paid',
      align: 'right',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium">{formatINR(row.documented_liability)}</p>
          <p className="text-success">Paid: {formatINR(row.paid_total)}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {(row.status === 'ORDERED' || row.status === 'PARTIALLY_RECEIVED') && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/purchases/${row.id}/receive`}>Receive</Link>
            </Button>
          )}
          <Button asChild variant="ghost" size="sm" aria-label={`View ${row.purchase_number}`}>
            <Link to={`/purchases/${row.id}`}>
              <Eye className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      ),
    },
  ]

  const errorMessage =
    purchasesQuery.error instanceof ApiError
      ? purchasesQuery.error.message
      : purchasesQuery.error instanceof Error
        ? purchasesQuery.error.message
        : null

  return (
    <ManagementPageLayout
      title="Purchases"
      subtitle="Create supplier purchase orders, receive partial or full deliveries, and track payables."
      actions={
        <Button asChild size="sm">
          <Link to="/purchases/new">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Purchase Order
          </Link>
        </Button>
      }
      summaryStrip={
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Total Purchase Orders"
            value={totalCount}
            icon={ClipboardList}
            loading={purchasesQuery.isLoading}
          />
          <StatCard
            label="Awaiting Delivery (Page)"
            value={openOrdersCount}
            icon={PackageCheck}
            tone="warning"
            loading={purchasesQuery.isLoading}
          />
          <StatCard
            label="Documented Liability (Page)"
            value={formatINR(pageLiability)}
            icon={IndianRupee}
            loading={purchasesQuery.isLoading}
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
          searchPlaceholder="Search PO number, supplier invoice, or supplier..."
          hasActiveFilters={Boolean(search || statusFilter || supplierFilter)}
          onResetFilters={() => {
            setSearch('')
            setStatusFilter('')
            setSupplierFilter('')
            setPage(1)
          }}
        >
          <select
            aria-label="Filter by purchase status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by supplier"
            value={supplierFilter}
            onChange={(e) => {
              setSupplierFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="">All suppliers</option>
            {suppliers.map((sup) => (
              <option key={sup.id} value={sup.id}>
                {sup.name}
              </option>
            ))}
          </select>
        </FilterBar>
      }
    >
      <DataTable
        columns={columns}
        data={rows}
        getRowKey={(row) => row.id}
        isLoading={purchasesQuery.isLoading}
        error={errorMessage}
        onRetry={() => void purchasesQuery.refetch()}
        emptyTitle="No purchase orders yet"
        emptyDescription="Create a purchase order for an active supplier to start procurement."
        emptyAction={
          <Button asChild size="sm">
            <Link to="/purchases/new">
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Purchase Order
            </Link>
          </Button>
        }
        footer={
          totalCount > 0 ? (
            <Pagination page={page} pageSize={25} totalCount={totalCount} onPageChange={setPage} />
          ) : undefined
        }
      />
    </ManagementPageLayout>
  )
}
