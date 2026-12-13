import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  CheckCircle2,
  IndianRupee,
  Loader2,
  PackageCheck,
  Printer,
  X,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { ErrorState } from '@/components/shared/ErrorState'
import { FormField } from '@/components/shared/FormField'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/apiClient'
import {
  cancelPurchaseOrder,
  confirmPurchaseOrder,
  fetchPurchaseDetail,
  recordSupplierPayment,
} from '@/services/procurementService'
import type {
  GoodsReceiptRead,
  PaymentMethod,
  PurchaseItemRead,
  SupplierPaymentRead,
} from '@/types/procurement'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

export function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>()
  const purchaseId = Number(id)

  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false)
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)

  const { notify } = useToast()
  const queryClient = useQueryClient()

  const detailQuery = useQuery({
    queryKey: ['purchases', 'detail', purchaseId],
    queryFn: () => fetchPurchaseDetail(purchaseId),
    enabled: !Number.isNaN(purchaseId) && purchaseId > 0,
  })

  const confirmMutation = useMutation({
    mutationFn: () => confirmPurchaseOrder(purchaseId),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Purchase order confirmed (ORDERED)' })
      setConfirmDialogOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to confirm order',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setConfirmDialogOpen(false)
    },
  })

  const cancelMutation = useMutation({
    mutationFn: () => cancelPurchaseOrder(purchaseId),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Purchase order cancelled' })
      setCancelDialogOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Cannot cancel purchase order',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setCancelDialogOpen(false)
    },
  })

  if (detailQuery.isLoading) {
    return <DashboardSkeleton />
  }

  if (detailQuery.isError || !detailQuery.data) {
    const msg =
      detailQuery.error instanceof ApiError
        ? detailQuery.error.message
        : 'Unable to load purchase order details'
    return <ErrorState message={msg} onRetry={() => void detailQuery.refetch()} />
  }

  const po = detailQuery.data
  const canReceive = po.status === 'ORDERED' || po.status === 'PARTIALLY_RECEIVED'
  const canConfirm = po.status === 'DRAFT'
  const canCancel = po.status === 'DRAFT' || po.status === 'ORDERED'
  const canPay = Number(po.remaining_payable) > 0

  const itemColumns: DataTableColumn<PurchaseItemRead>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-medium">{row.product_name}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.product_sku}</p>
        </div>
      ),
    },
    { key: 'ordered', header: 'Ordered', align: 'right', render: (row) => row.ordered_quantity },
    { key: 'accepted', header: 'Accepted', align: 'right', render: (row) => <span className="text-success font-medium">{row.accepted_quantity}</span> },
    { key: 'damaged', header: 'Damaged', align: 'right', render: (row) => <span className={row.damaged_quantity > 0 ? 'text-destructive font-medium' : 'text-muted-foreground'}>{row.damaged_quantity}</span> },
    { key: 'remaining', header: 'Remaining', align: 'right', render: (row) => <span className="font-semibold">{row.remaining_quantity}</span> },
    { key: 'unit_cost', header: 'Unit Cost', align: 'right', render: (row) => formatINR(row.unit_cost) },
    { key: 'line_total', header: 'Line Total', align: 'right', render: (row) => <span className="font-semibold">{formatINR(row.line_total)}</span> },
  ]

  const receiptColumns: DataTableColumn<GoodsReceiptRead>[] = [
    {
      key: 'receipt_number',
      header: 'GRN Number',
      render: (row) => <span className="font-semibold tabular-nums">{row.receipt_number}</span>,
    },
    {
      key: 'date',
      header: 'Received Date (IST)',
      render: (row) => (
        <span className="tabular-nums text-xs">{formatDateTimeIST(row.receipt_date)}</span>
      ),
    },
    {
      key: 'received_by',
      header: 'Received By',
      render: (row) => row.received_by_name,
    },
    {
      key: 'summary',
      header: 'Items Summary',
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          {row.items.map((item) => (
            <p key={item.id}>
              {item.product_sku}: {item.received_quantity} rcv ({item.accepted_quantity} ok
              {item.damaged_quantity > 0 ? `, ${item.damaged_quantity} dmg` : ''})
            </p>
          ))}
        </div>
      ),
    },
  ]

  const paymentColumns: DataTableColumn<SupplierPaymentRead>[] = [
    {
      key: 'date',
      header: 'Date (IST)',
      render: (row) => (
        <span className="tabular-nums text-xs">{formatDateTimeIST(row.payment_date)}</span>
      ),
    },
    {
      key: 'method',
      header: 'Method / Reference',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium">{row.payment_method}</p>
          <p className="text-muted-foreground">{row.reference_number || '—'}</p>
        </div>
      ),
    },
    {
      key: 'by',
      header: 'Recorded By',
      render: (row) => row.employee_name,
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
        title={po.purchase_number}
        subtitle={`Supplier: ${po.supplier_name} • Order date: ${po.order_date}`}
        badge={<StatusBadge status={po.status} />}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button asChild variant="outline" size="sm">
              <Link to="/purchases">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print Summary
            </Button>
            {canConfirm && (
              <Button type="button" size="sm" onClick={() => setConfirmDialogOpen(true)}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Confirm Order
              </Button>
            )}
            {canReceive && (
              <Button asChild size="sm">
                <Link to={`/purchases/${po.id}/receive`}>
                  <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  Receive Goods
                </Link>
              </Button>
            )}
            {canPay && (
              <Button type="button" variant="outline" size="sm" onClick={() => setPaymentModalOpen(true)}>
                <IndianRupee className="h-4 w-4" aria-hidden="true" />
                Record Payment
              </Button>
            )}
            {canCancel && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCancelDialogOpen(true)}
              >
                <XCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
                Cancel Order
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="PO Grand Total" value={formatINR(po.total_amount)} />
        <StatCard
          label="Documented Liability"
          value={formatINR(po.documented_liability)}
          hint="From accepted goods receipts"
        />
        <StatCard label="Paid Total" value={formatINR(po.paid_total)} tone="success" />
        <StatCard
          label="Remaining Payable"
          value={formatINR(po.remaining_payable)}
          tone={Number(po.remaining_payable) > 0 ? 'warning' : 'success'}
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Order Metadata</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Supplier</p>
            <Link to={`/suppliers/${po.supplier}`} className="font-medium text-primary hover:underline">
              {po.supplier_name}
            </Link>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Supplier Invoice #</p>
            <p className="font-medium">{po.supplier_invoice_number || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Expected Delivery</p>
            <p className="font-medium">{po.expected_date || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Notes</p>
            <p className="font-medium">{po.notes || '—'}</p>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Line Items</h2>
        <DataTable
          columns={itemColumns}
          data={po.items}
          getRowKey={(row) => row.id}
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Goods Receipts History</h2>
        <DataTable
          columns={receiptColumns}
          data={po.goods_receipts}
          getRowKey={(row) => row.id}
          emptyTitle="No deliveries received yet"
          emptyDescription="Accepted and damaged quantities will appear here once goods are received."
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Supplier Payments</h2>
        <DataTable
          columns={paymentColumns}
          data={po.payments}
          getRowKey={(row) => row.id}
          emptyTitle="No supplier payments recorded yet"
          emptyDescription="Payments recorded against documented receipts will appear here."
        />
      </div>

      <ConfirmDialog
        open={confirmDialogOpen}
        title="Confirm Purchase Order"
        description={`Confirm ${po.purchase_number} and mark it as ORDERED? Stock will not increase until goods are received.`}
        confirmLabel="Confirm Order"
        isPending={confirmMutation.isPending}
        onCancel={() => setConfirmDialogOpen(false)}
        onConfirm={() => confirmMutation.mutate()}
      />

      <ConfirmDialog
        open={cancelDialogOpen}
        title="Cancel Purchase Order"
        description={`Cancel ${po.purchase_number}? Orders with received deliveries cannot be cancelled.`}
        confirmLabel="Cancel Order"
        destructive
        isPending={cancelMutation.isPending}
        onCancel={() => setCancelDialogOpen(false)}
        onConfirm={() => cancelMutation.mutate()}
      />

      {paymentModalOpen && (
        <RecordSupplierPaymentModal
          purchaseId={po.id}
          remainingPayable={po.remaining_payable}
          onClose={() => setPaymentModalOpen(false)}
        />
      )}
    </div>
  )
}

function RecordSupplierPaymentModal({
  purchaseId,
  remainingPayable,
  onClose,
}: {
  purchaseId: number
  remainingPayable: string
  onClose: () => void
}) {
  const [amount, setAmount] = useState(remainingPayable)
  const [method, setMethod] = useState<PaymentMethod>('BANK_TRANSFER')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const { notify } = useToast()
  const queryClient = useQueryClient()

  const payMutation = useMutation({
    mutationFn: () =>
      recordSupplierPayment(
        purchaseId,
        {
          amount: Number(amount).toFixed(2),
          payment_method: method,
          reference_number: referenceNumber.trim(),
          notes: notes.trim(),
        },
        idempotencyKey,
      ),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Supplier payment recorded' })
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Payment failed',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sup-pay-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 id="sup-pay-title" className="text-base font-semibold">
            Record Supplier Payment
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment dialog"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            payMutation.mutate()
          }}
          className="space-y-4"
        >
          <FormField
            htmlFor="pay-amount"
            label={`Amount (Max ${formatINR(remainingPayable)})`}
            required
          >
            <Input
              id="pay-amount"
              type="number"
              step="0.01"
              min="0.01"
              max={remainingPayable}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </FormField>

          <FormField htmlFor="pay-method" label="Payment Method" required>
            <select
              id="pay-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="flex h-10 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
            </select>
          </FormField>

          <FormField htmlFor="pay-ref" label="Reference / UTR / Cheque #">
            <Input
              id="pay-ref"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
            />
          </FormField>

          <FormField htmlFor="pay-notes" label="Notes">
            <Input id="pay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={payMutation.isPending}>
              {payMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Record Payment
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
