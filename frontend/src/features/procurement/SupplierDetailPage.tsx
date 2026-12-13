import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, IndianRupee, Printer, ReceiptText, Wallet } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { ErrorState } from '@/components/shared/ErrorState'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ApiError } from '@/services/apiClient'
import { fetchSupplierLedger } from '@/services/procurementService'
import type { PurchaseListItem, SupplierPaymentRead } from '@/types/procurement'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

export function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>()
  const supplierId = Number(id)

  const ledgerQuery = useQuery({
    queryKey: ['suppliers', 'ledger', supplierId],
    queryFn: () => fetchSupplierLedger(supplierId),
    enabled: !Number.isNaN(supplierId) && supplierId > 0,
  })

  if (ledgerQuery.isLoading) {
    return <DashboardSkeleton />
  }

  if (ledgerQuery.isError || !ledgerQuery.data) {
    const msg =
      ledgerQuery.error instanceof ApiError
        ? ledgerQuery.error.message
        : 'Unable to load supplier ledger'
    return <ErrorState message={msg} onRetry={() => void ledgerQuery.refetch()} />
  }

  const { supplier, purchases, payments } = ledgerQuery.data

  const purchaseColumns: DataTableColumn<PurchaseListItem>[] = [
    {
      key: 'purchase_number',
      header: 'PO Number',
      render: (row) => (
        <Link to={`/purchases/${row.id}`} className="font-medium text-primary hover:underline">
          {row.purchase_number}
        </Link>
      ),
    },
    {
      key: 'order_date',
      header: 'Order Date',
      render: (row) => <span className="tabular-nums text-xs">{row.order_date}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'total',
      header: 'Order Total',
      align: 'right',
      render: (row) => <span>{formatINR(row.total_amount)}</span>,
    },
    {
      key: 'liability',
      header: 'Documented Liability',
      align: 'right',
      render: (row) => <span className="font-medium">{formatINR(row.documented_liability)}</span>,
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      render: (row) => <span className="text-success">{formatINR(row.paid_total)}</span>,
    },
  ]

  const paymentColumns: DataTableColumn<SupplierPaymentRead>[] = [
    {
      key: 'date',
      header: 'Payment Date',
      render: (row) => (
        <span className="tabular-nums text-xs">{formatDateTimeIST(row.payment_date)}</span>
      ),
    },
    {
      key: 'purchase_number',
      header: 'Purchase Order',
      render: (row) => (
        <Link to={`/purchases/${row.purchase}`} className="font-medium text-primary hover:underline">
          {row.purchase_number}
        </Link>
      ),
    },
    {
      key: 'method',
      header: 'Method / Ref',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium">{row.payment_method}</p>
          <p className="text-muted-foreground">{row.reference_number || '—'}</p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => <span className="font-semibold text-success">{formatINR(row.amount)}</span>,
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={supplier.name}
        subtitle={`${supplier.company_name || 'Vendor'} • Lead time: ${supplier.delivery_lead_time_days} days`}
        badge={
          <StatusBadge
            status={supplier.is_active ? 'ACTIVE' : 'SUSPENDED'}
            label={supplier.is_active ? 'Active' : 'Inactive'}
          />
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button asChild variant="outline" size="sm">
              <Link to="/suppliers">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Suppliers
              </Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print Summary
            </Button>
            <Button asChild size="sm">
              <Link to={`/purchases/new?supplier=${supplier.id}`}>New Purchase Order</Link>
            </Button>
          </div>
        }
      />

      {/* Financial Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Documented Liability"
          value={formatINR(supplier.documented_liability)}
          hint="Calculated strictly from accepted goods receipts"
          icon={ReceiptText}
        />
        <StatCard
          label="Total Paid"
          value={formatINR(supplier.total_paid)}
          hint={`${payments.length} recorded supplier payments`}
          icon={Wallet}
          tone="success"
        />
        <StatCard
          label="Outstanding Balance"
          value={formatINR(supplier.outstanding_balance)}
          hint="Unreceived POs do not inflate payable balance"
          icon={IndianRupee}
          tone={Number(supplier.outstanding_balance) > 0 ? 'warning' : 'success'}
        />
      </div>

      {/* Contact Details Card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Supplier Profile</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Phone</p>
            <p className="font-medium">{supplier.phone || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Email</p>
            <p className="font-medium">{supplier.email || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">GST Number</p>
            <p className="font-mono font-medium">{supplier.gst_number || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Address</p>
            <p className="font-medium">{supplier.address || '—'}</p>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Purchase History</h2>
        <DataTable
          columns={purchaseColumns}
          data={purchases}
          getRowKey={(row) => row.id}
          emptyTitle="No purchase orders yet"
          emptyDescription="Purchase orders placed with this supplier will appear here."
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Payment History</h2>
        <DataTable
          columns={paymentColumns}
          data={payments}
          getRowKey={(row) => row.id}
          emptyTitle="No payments recorded yet"
          emptyDescription="Actual supplier payments against received orders will appear here."
        />
      </div>
    </div>
  )
}
