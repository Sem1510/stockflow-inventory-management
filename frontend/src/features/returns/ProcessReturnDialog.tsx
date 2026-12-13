import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, CheckCircle2, Download, Printer, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ReturnReceiptModal } from '@/features/returns/ReturnReceiptModal'
import { downloadReturnReceiptPdf, processReturn } from '@/services/returnService'
import { fetchSaleDetail, fetchSales } from '@/services/salesService'
import type { PaymentMethod } from '@/types/procurement'
import type {
  ReturnConditionChoice,
  ReturnRecord,
  ReturnSettlementType,
} from '@/types/returns'
import type { SaleDetail } from '@/types/sales'
import { formatINR } from '@/utils/formatters'

interface LineReturnDraft {
  quantity: number
  condition: ReturnConditionChoice
}

interface ProcessReturnDialogProps {
  initialSaleId?: number | null
  onClose: () => void
  onSuccess?: (record: ReturnRecord) => void
}

export function ProcessReturnDialog({
  initialSaleId = null,
  onClose,
  onSuccess,
}: ProcessReturnDialogProps) {
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(initialSaleId)
  const [invoiceSearch, setInvoiceSearch] = useState('')
  const [lineDrafts, setLineDrafts] = useState<Record<number, LineReturnDraft>>({})
  const [reason, setReason] = useState('')
  const [settlementOverride, setSettlementOverride] = useState<ReturnSettlementType | null>(null)
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('CASH')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [createdReturn, setCreatedReturn] = useState<ReturnRecord | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)

  const { notify } = useToast()
  const queryClient = useQueryClient()

  const searchSalesQuery = useQuery({
    queryKey: ['sales', 'return-lookup', invoiceSearch],
    queryFn: () => fetchSales({ search: invoiceSearch || undefined, page: 1 }),
    enabled: selectedSaleId === null,
  })

  const saleDetailQuery = useQuery({
    queryKey: ['sales', 'detail-for-return', selectedSaleId],
    queryFn: () => fetchSaleDetail(selectedSaleId as number),
    enabled: selectedSaleId !== null,
  })

  const sale: SaleDetail | undefined = saleDetailQuery.data

  const defaultSettlement: ReturnSettlementType = useMemo(() => {
    if (!sale) return 'REFUND'
    const eligibleRefund = Number(sale.eligible_refundable_amount)
    const outstanding = Number(sale.outstanding_amount)
    if (eligibleRefund <= 0 && outstanding > 0) {
      return 'CREDIT'
    }
    return 'REFUND'
  }, [sale])

  const settlementType = settlementOverride ?? defaultSettlement

  const estimatedReturnTotal = useMemo(() => {
    if (!sale) return 0
    let sum = 0
    for (const item of sale.items) {
      const draft = lineDrafts[item.id]
      if (!draft || draft.quantity <= 0) continue
      const remainingVal = Math.max(
        0,
        Number(item.line_total) - Number(item.already_returned_amount),
      )
      if (draft.quantity === item.remaining_returnable_quantity) {
        sum += remainingVal
      } else {
        sum += Math.min(
          remainingVal,
          Math.round(((Number(item.line_total) * draft.quantity) / item.quantity) * 100) / 100,
        )
      }
    }
    return Math.round(sum * 100) / 100
  }, [sale, lineDrafts])

  const selectedItemsPayload = useMemo(() => {
    if (!sale) return []
    return sale.items
      .map((item) => {
        const draft = lineDrafts[item.id]
        if (!draft || draft.quantity <= 0) return null
        return {
          sale_item: item.id,
          quantity: draft.quantity,
          condition: draft.condition,
        }
      })
      .filter((x): x is { sale_item: number; quantity: number; condition: ReturnConditionChoice } =>
        Boolean(x),
      )
  }, [sale, lineDrafts])

  const eligibleRefund = sale ? Number(sale.eligible_refundable_amount) : 0
  const currentOutstanding = sale ? Number(sale.outstanding_amount) : 0
  const settlementExceedsLimit =
    settlementType === 'REFUND'
      ? estimatedReturnTotal > eligibleRefund + 0.0001 || eligibleRefund <= 0
      : estimatedReturnTotal > currentOutstanding + 0.0001 || currentOutstanding <= 0

  const canSubmit =
    Boolean(sale) &&
    sale?.status !== 'VOIDED' &&
    selectedItemsPayload.length > 0 &&
    reason.trim().length >= 3 &&
    !settlementExceedsLimit

  const mutation = useMutation({
    mutationFn: () =>
      processReturn(
        {
          sale: (sale as SaleDetail).id,
          reason: reason.trim(),
          settlement_type: settlementType,
          refund_method: settlementType === 'REFUND' ? refundMethod : undefined,
          reference_number: settlementType === 'REFUND' ? referenceNumber.trim() : '',
          items: selectedItemsPayload,
        },
        idempotencyKey,
      ),
    onSuccess: (ret) => {
      setCreatedReturn(ret)
      notify({
        variant: 'success',
        title: ret.idempotent_replay ? 'Return already processed' : 'Return completed',
        description: `${ret.return_number} (${formatINR(ret.refund_amount)}) recorded.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['returns'] })
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['payments'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
      onSuccess?.(ret)
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Return failed',
        description: err instanceof Error ? err.message : 'Unable to process return',
      })
    },
  })

  if (createdReturn) {
    return (
      <>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-success-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-lg rounded-[12px] border border-border bg-card p-6 shadow-xl">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h2 id="return-success-title" className="mt-3 text-lg font-semibold">
                {createdReturn.settlement_type === 'CREDIT'
                  ? 'Credit Adjustment Recorded'
                  : 'Return & Refund Processed'}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Return <strong>{createdReturn.return_number}</strong> for Invoice{' '}
                <strong>{createdReturn.invoice_number}</strong> ·{' '}
                {formatINR(createdReturn.refund_amount)}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={() => setPreviewOpen(true)}>
                <Printer className="h-4 w-4" />
                Print Receipt
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void downloadReturnReceiptPdf(createdReturn.id, createdReturn.return_number)
                }
              >
                <Download className="h-4 w-4" />
                Download PDF
              </Button>
              <Button onClick={onClose}>Done</Button>
            </div>
          </div>
        </div>

        {previewOpen ? (
          <ReturnReceiptModal
            returnId={createdReturn.id}
            returnNumber={createdReturn.return_number}
            onClose={() => setPreviewOpen(false)}
          />
        ) : null}
      </>
    )
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="process-return-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 id="process-return-title" className="text-base font-semibold">
              Process Product Return &amp; Refund / Credit
            </h2>
            <p className="text-xs text-muted-foreground">
              Sellable items restock automatically; damaged items are logged without restocking.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step 1: Search & select original invoice when opened without initialSaleId */}
        {selectedSaleId === null ? (
          <div className="space-y-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                placeholder="Search original invoice by invoice #, customer name, or phone..."
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="max-h-80 divide-y divide-border overflow-y-auto rounded-[10px] border border-border">
              {searchSalesQuery.isLoading ? (
                <div className="p-4 text-sm text-muted-foreground">Searching invoices...</div>
              ) : (searchSalesQuery.data?.results ?? []).filter((s) => s.status !== 'VOIDED')
                  .length === 0 ? (
                <div className="p-4 text-sm text-muted-foreground">
                  No eligible invoices found.
                </div>
              ) : (
                (searchSalesQuery.data?.results ?? [])
                  .filter((s) => s.status !== 'VOIDED')
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSaleId(s.id)
                        setLineDrafts({})
                        setSettlementOverride(null)
                        setIdempotencyKey(crypto.randomUUID())
                      }}
                      className="flex w-full items-center justify-between px-4 py-3 text-left text-sm hover:bg-muted/50"
                    >
                      <div>
                        <p className="font-medium text-primary tabular-nums">{s.invoice_number}</p>
                        <p className="text-xs text-muted-foreground">{s.customer_name}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right text-xs">
                          <p className="font-semibold tabular-nums">{formatINR(s.total_amount)}</p>
                          <p className="text-muted-foreground tabular-nums">
                            Paid {formatINR(s.amount_paid)}
                          </p>
                        </div>
                        <StatusBadge status={s.status} />
                      </div>
                    </button>
                  ))
              )}
            </div>
          </div>
        ) : saleDetailQuery.isLoading || !sale ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Loading invoice line items...
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-muted/30 px-4 py-3 text-xs">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {sale.invoice_number} · {sale.customer_name}
                </p>
                <p className="text-muted-foreground tabular-nums">
                  Total {formatINR(sale.total_amount)} · Eligible Paid Refund:{' '}
                  {formatINR(sale.eligible_refundable_amount)} · Unpaid Due:{' '}
                  {formatINR(sale.outstanding_amount)}
                </p>
              </div>
              {initialSaleId === null ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedSaleId(null)
                    setLineDrafts({})
                  }}
                >
                  Change Invoice
                </Button>
              ) : null}
            </div>

            {/* Items Selection Table */}
            <div className="overflow-x-auto rounded-[10px] border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Sold</th>
                    <th className="px-3 py-2 text-right">Prev. Returned</th>
                    <th className="px-3 py-2 text-right">Line Total</th>
                    <th className="px-3 py-2 text-right">Return Qty</th>
                    <th className="px-3 py-2 text-left">Condition</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sale.items.map((item) => {
                    const remaining = item.remaining_returnable_quantity
                    const draft = lineDrafts[item.id] ?? { quantity: 0, condition: 'SELLABLE' }
                    return (
                      <tr key={item.id}>
                        <td className="px-3 py-2.5">
                          <p className="font-medium">{item.product_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {item.product_sku} · {formatINR(item.unit_price)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{item.quantity}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {item.already_returned_quantity}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatINR(item.line_total)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Input
                            type="number"
                            min={0}
                            max={remaining}
                            disabled={remaining === 0}
                            aria-label={`Return quantity for ${item.product_name}`}
                            value={draft.quantity}
                            onChange={(e) => {
                              const raw = Math.max(0, Math.min(remaining, Number(e.target.value) || 0))
                              setLineDrafts((prev) => ({
                                ...prev,
                                [item.id]: { ...draft, quantity: raw },
                              }))
                              setIdempotencyKey(crypto.randomUUID())
                            }}
                            className="ml-auto h-8 w-20 text-right tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            aria-label={`Condition for ${item.product_name}`}
                            disabled={remaining === 0}
                            value={draft.condition}
                            onChange={(e) => {
                              setLineDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...draft,
                                  condition: e.target.value as ReturnConditionChoice,
                                },
                              }))
                              setIdempotencyKey(crypto.randomUUID())
                            }}
                            className="h-8 rounded-[8px] border border-input bg-card px-2 text-xs"
                          >
                            <option value="SELLABLE">Sellable (Restocks)</option>
                            <option value="DAMAGED">Damaged (No Restock)</option>
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField htmlFor="ret-settlement" label="Settlement Type" required>
                <select
                  id="ret-settlement"
                  value={settlementType}
                  onChange={(e) => {
                    setSettlementOverride(e.target.value as ReturnSettlementType)
                    setIdempotencyKey(crypto.randomUUID())
                  }}
                  className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                >
                  <option value="REFUND">
                    Refund to Customer (Eligible max: {formatINR(eligibleRefund)})
                  </option>
                  <option value="CREDIT">
                    Credit Adjustment (Unpaid max: {formatINR(currentOutstanding)})
                  </option>
                </select>
              </FormField>

              {settlementType === 'REFUND' ? (
                <FormField htmlFor="ret-method" label="Refund Payment Method" required>
                  <select
                    id="ret-method"
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                    className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </FormField>
              ) : (
                <FormField htmlFor="ret-credit-info" label="Credit Impact">
                  <div
                    id="ret-credit-info"
                    className="flex h-9 items-center rounded-[8px] border border-border bg-muted/30 px-3 text-xs text-muted-foreground"
                  >
                    Reduces unpaid invoice balance by {formatINR(estimatedReturnTotal)}
                  </div>
                </FormField>
              )}
            </div>

            {settlementType === 'REFUND' ? (
              <FormField htmlFor="ret-ref" label="Refund Reference # (Optional)">
                <Input
                  id="ret-ref"
                  placeholder="UPI / Bank reference"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
            ) : null}

            <FormField htmlFor="ret-reason" label="Return Reason" required>
              <Input
                id="ret-reason"
                placeholder="Reason for return (min 3 characters)..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>

            {settlementExceedsLimit && selectedItemsPayload.length > 0 ? (
              <div className="flex items-center gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  {settlementType === 'REFUND'
                    ? `Refund (${formatINR(estimatedReturnTotal)}) exceeds eligible paid amount (${formatINR(eligibleRefund)}). Use Credit Adjustment for unpaid balances.`
                    : `Credit adjustment (${formatINR(estimatedReturnTotal)}) exceeds unpaid invoice balance (${formatINR(currentOutstanding)}).`}
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="text-sm">
                <span className="text-muted-foreground">Calculated Return Value: </span>
                <strong className="tabular-nums text-primary">
                  {formatINR(estimatedReturnTotal)}
                </strong>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  disabled={!canSubmit || mutation.isPending}
                  onClick={() => mutation.mutate()}
                >
                  {mutation.isPending ? 'Processing...' : 'Approve & Complete Return'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
