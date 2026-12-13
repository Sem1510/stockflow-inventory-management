import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CreditCard, Download, Printer, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { ErrorState } from '@/components/shared/ErrorState'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ProcessReturnDialog } from '@/features/returns/ProcessReturnDialog'
import { InvoicePreviewModal } from '@/features/sales/InvoicePreviewModal'
import { RecordSalePaymentDialog } from '@/features/sales/RecordSalePaymentDialog'
import { useAuth } from '@/hooks/useAuth'
import { ApiError } from '@/services/apiClient'
import { downloadSaleInvoicePdf, fetchSaleDetail } from '@/services/salesService'
import type { InvoicePdfLayout, SaleItemRead, SalePaymentRead } from '@/types/sales'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

export function SaleDetailPage() {
  const { id } = useParams<{ id: string }>()
  const saleId = Number(id)
  const [previewLayout, setPreviewLayout] = useState<InvoicePdfLayout | null>(null)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)

  const { hasPermission } = useAuth()
  const canManageReturns = hasPermission('manage_returns')
  const canManagePayments = hasPermission('manage_payments')

  const detailQuery = useQuery({
    queryKey: ['sales', 'detail', saleId],
    queryFn: () => fetchSaleDetail(saleId),
    enabled: !Number.isNaN(saleId) && saleId > 0,
  })

  if (detailQuery.isLoading) {
    return <DashboardSkeleton />
  }

  if (detailQuery.isError || !detailQuery.data) {
    const msg =
      detailQuery.error instanceof ApiError
        ? detailQuery.error.message
        : 'Unable to load invoice details'
    return <ErrorState message={msg} onRetry={() => void detailQuery.refetch()} />
  }

  const sale = detailQuery.data
  const bizSnap = sale.business_snapshot as Record<string, string>
  const custSnap = sale.customer_snapshot as Record<string, string>
  const hasReturnableItems = sale.items.some((i) => i.remaining_returnable_quantity > 0)

  const itemColumns: DataTableColumn<SaleItemRead>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-medium">{row.product_name}</p>
          <p className="text-xs text-muted-foreground">{row.product_sku}</p>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Sold Qty',
      align: 'right',
      render: (row) => <span className="tabular-nums">{row.quantity}</span>,
    },
    {
      key: 'returned',
      header: 'Returned',
      align: 'right',
      render: (row) => (
        <span
          className={`tabular-nums text-xs ${
            row.already_returned_quantity > 0 ? 'font-medium text-warning' : 'text-muted-foreground'
          }`}
        >
          {row.already_returned_quantity}
        </span>
      ),
    },
    {
      key: 'unit_price',
      header: 'Unit Price',
      align: 'right',
      render: (row) => <span className="tabular-nums">{formatINR(row.unit_price)}</span>,
    },
    {
      key: 'discount',
      header: 'Discount',
      align: 'right',
      render: (row) => <span className="tabular-nums">{formatINR(row.discount_amount)}</span>,
    },
    {
      key: 'tax',
      header: 'Tax',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-xs">
          {formatINR(row.tax_amount)} ({row.tax_rate}%)
        </span>
      ),
    },
    {
      key: 'line_total',
      header: 'Line Total',
      align: 'right',
      render: (row) => (
        <span className="font-semibold tabular-nums">{formatINR(row.line_total)}</span>
      ),
    },
  ]

  const paymentColumns: DataTableColumn<SalePaymentRead>[] = [
    {
      key: 'date',
      header: 'Payment Date',
      render: (row) => (
        <span className="tabular-nums text-xs">{formatDateTimeIST(row.payment_date)}</span>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (row) => <StatusBadge status={row.payment_method} tone="info" />,
    },
    {
      key: 'reference',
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
        <span className="font-semibold tabular-nums text-success">{formatINR(row.amount)}</span>
      ),
    },
    {
      key: 'employee',
      header: 'Recorded By',
      render: (row) => <span className="text-xs text-muted-foreground">{row.employee_name}</span>,
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Invoice ${sale.invoice_number}`}
        subtitle={`Issued ${formatDateTimeIST(sale.created_at)} by ${sale.created_by_name}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link to="/sales">
                <ArrowLeft className="h-4 w-4" />
                Back to Sales
              </Link>
            </Button>
            {canManagePayments &&
            sale.status !== 'VOIDED' &&
            Number(sale.outstanding_amount) > 0 ? (
              <Button onClick={() => setPaymentOpen(true)}>
                <CreditCard className="h-4 w-4" />
                Record Payment
              </Button>
            ) : null}
            {canManageReturns && sale.status !== 'VOIDED' && hasReturnableItems ? (
              <Button variant="outline" onClick={() => setReturnOpen(true)}>
                <RotateCcw className="h-4 w-4" />
                Process Return
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setPreviewLayout('a4')}>
              <Printer className="h-4 w-4" />
              Reprint A4
            </Button>
            <Button variant="outline" onClick={() => setPreviewLayout('thermal')}>
              <Printer className="h-4 w-4" />
              Reprint 80mm
            </Button>
            <Button
              onClick={() => void downloadSaleInvoicePdf(sale.id, sale.invoice_number, 'a4')}
            >
              <Download className="h-4 w-4" />
              Download PDF
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Seller Snapshot</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-semibold">{bizSnap.name || 'Business'}</p>
            {bizSnap.address ? <p className="text-muted-foreground">{bizSnap.address}</p> : null}
            {bizSnap.phone ? (
              <p className="text-xs text-muted-foreground">Tel: {bizSnap.phone}</p>
            ) : null}
            {bizSnap.gst_number ? (
              <p className="text-xs text-muted-foreground">Tax ID: {bizSnap.gst_number}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Customer Snapshot</CardTitle>
            <StatusBadge status={sale.status} />
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-semibold">{sale.customer_name}</p>
            {custSnap.phone ? <p className="text-xs text-muted-foreground">{custSnap.phone}</p> : null}
            {custSnap.email ? <p className="text-xs text-muted-foreground">{custSnap.email}</p> : null}
            {custSnap.address ? (
              <p className="text-xs text-muted-foreground">{custSnap.address}</p>
            ) : null}
            {sale.customer ? (
              <Link
                to={`/customers/${sale.customer}`}
                className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
              >
                Open Customer Ledger →
              </Link>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Totals, Refunds &amp; Balance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="tabular-nums">{formatINR(sale.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Discount</span>
              <span className="tabular-nums">- {formatINR(sale.discount_amount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{bizSnap.tax_label || 'Tax'}</span>
              <span className="tabular-nums">{formatINR(sale.tax_amount)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-1.5 font-bold">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatINR(sale.total_amount)}</span>
            </div>
            <div className="flex justify-between text-success">
              <span>Amount Paid</span>
              <span className="tabular-nums">{formatINR(sale.amount_paid)}</span>
            </div>
            {Number(sale.credit_applied) > 0 ? (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Return Credit Applied</span>
                <span className="tabular-nums">- {formatINR(sale.credit_applied)}</span>
              </div>
            ) : null}
            {Number(sale.refunded_amount) > 0 ? (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Cash/Bank Refunded</span>
                <span className="tabular-nums">{formatINR(sale.refunded_amount)}</span>
              </div>
            ) : null}
            {Number(sale.change_amount) > 0 ? (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Cash Received / Change</span>
                <span className="tabular-nums">
                  {formatINR(sale.cash_received)} / {formatINR(sale.change_amount)}
                </span>
              </div>
            ) : null}
            <div className="flex justify-between font-medium">
              <span>Outstanding Balance</span>
              <span
                className={`tabular-nums ${Number(sale.outstanding_amount) > 0 ? 'text-warning' : ''}`}
              >
                {formatINR(sale.outstanding_amount)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Line Items (Historical Snapshot)</h2>
        <DataTable
          columns={itemColumns}
          data={sale.items}
          getRowKey={(r) => r.id}
          emptyTitle="No line items"
          emptyDescription="No historical items were stored on this invoice."
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Payments Applied</h2>
        <DataTable
          columns={paymentColumns}
          data={sale.payments}
          getRowKey={(r) => r.id}
          emptyTitle="No payments applied"
          emptyDescription="This invoice was recorded on customer credit."
        />
      </div>

      {previewLayout ? (
        <InvoicePreviewModal
          saleId={sale.id}
          invoiceNumber={sale.invoice_number}
          initialLayout={previewLayout}
          onClose={() => setPreviewLayout(null)}
        />
      ) : null}

      {paymentOpen ? (
        <RecordSalePaymentDialog
          saleId={sale.id}
          invoiceNumber={sale.invoice_number}
          customerName={sale.customer_name}
          outstandingAmount={sale.outstanding_amount}
          onClose={() => setPaymentOpen(false)}
        />
      ) : null}

      {returnOpen ? (
        <ProcessReturnDialog
          initialSaleId={sale.id}
          onClose={() => setReturnOpen(false)}
        />
      ) : null}
    </div>
  )
}
