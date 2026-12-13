import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Loader2, PackageCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { ErrorState } from '@/components/shared/ErrorState'
import { FormField } from '@/components/shared/FormField'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/apiClient'
import { fetchPurchaseDetail, receivePurchaseGoods } from '@/services/procurementService'
import type { PurchaseDetail } from '@/types/procurement'

interface ReceiveLineState {
  selected: boolean
  receivedQuantity: string
  acceptedQuantity: string
  damagedQuantity: string
  unitCost: string
}

export function GoodsReceivingPage() {
  const { id } = useParams<{ id: string }>()
  const purchaseId = Number(id)

  const detailQuery = useQuery({
    queryKey: ['purchases', 'detail', purchaseId],
    queryFn: () => fetchPurchaseDetail(purchaseId),
    enabled: !Number.isNaN(purchaseId) && purchaseId > 0,
  })

  if (detailQuery.isLoading) {
    return <DashboardSkeleton />
  }

  if (detailQuery.isError || !detailQuery.data) {
    const msg =
      detailQuery.error instanceof ApiError
        ? detailQuery.error.message
        : 'Unable to load purchase order for receiving'
    return <ErrorState message={msg} onRetry={() => void detailQuery.refetch()} />
  }

  return <GoodsReceivingForm key={detailQuery.data.updated_at} purchase={detailQuery.data} />
}

function GoodsReceivingForm({ purchase }: { purchase: PurchaseDetail }) {
  const pendingItems = purchase.items.filter((item) => item.remaining_quantity > 0)

  const [supplierInvoice, setSupplierInvoice] = useState(
    purchase.supplier_invoice_number || '',
  )
  const [notes, setNotes] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const [lineStates, setLineStates] = useState<Record<number, ReceiveLineState>>(() => {
    const init: Record<number, ReceiveLineState> = {}
    for (const item of pendingItems) {
      init[item.id] = {
        selected: true,
        receivedQuantity: String(item.remaining_quantity),
        acceptedQuantity: String(item.remaining_quantity),
        damagedQuantity: '0',
        unitCost: item.unit_cost,
      }
    }
    return init
  })

  const navigate = useNavigate()
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const canReceiveStatus =
    purchase.status === 'ORDERED' || purchase.status === 'PARTIALLY_RECEIVED'

  const updateLine = (itemId: number, patch: Partial<ReceiveLineState>) => {
    setLineStates((prev) => ({
      ...prev,
      [itemId]: { ...prev[itemId], ...patch },
    }))
  }

  const selectedItems = pendingItems.filter((item) => lineStates[item.id]?.selected)
  const validationErrors: string[] = []

  if (selectedItems.length === 0) {
    validationErrors.push('Select at least one product line to receive.')
  }

  for (const item of selectedItems) {
    const st = lineStates[item.id]
    const rcv = Number(st.receivedQuantity)
    const acc = Number(st.acceptedQuantity)
    const dmg = Number(st.damagedQuantity)
    if (!Number.isInteger(rcv) || rcv <= 0) {
      validationErrors.push(`${item.product_sku}: Received quantity must be a whole number > 0.`)
    } else if (rcv > item.remaining_quantity) {
      validationErrors.push(
        `${item.product_sku}: Cannot receive ${rcv}; only ${item.remaining_quantity} remaining.`,
      )
    } else if (!Number.isInteger(acc) || acc < 0 || !Number.isInteger(dmg) || dmg < 0) {
      validationErrors.push(`${item.product_sku}: Accepted and damaged quantities must be >= 0.`)
    } else if (acc + dmg !== rcv) {
      validationErrors.push(
        `${item.product_sku}: Accepted (${acc}) + Damaged (${dmg}) must equal Received (${rcv}).`,
      )
    }
  }

  const receiveMutation = useMutation({
    mutationFn: () =>
      receivePurchaseGoods(
        purchase.id,
        {
          supplier_invoice_number: supplierInvoice.trim() || undefined,
          notes: notes.trim(),
          items: selectedItems.map((item) => {
            const st = lineStates[item.id]
            return {
              purchase_item_id: item.id,
              received_quantity: Number(st.receivedQuantity),
              accepted_quantity: Number(st.acceptedQuantity),
              damaged_quantity: Number(st.damagedQuantity),
              unit_cost: Number(st.unitCost).toFixed(4),
            }
          }),
        },
        idempotencyKey,
      ),
    onSuccess: (res) => {
      notify({
        variant: 'success',
        title: `Goods Receipt ${res.receipt.receipt_number} recorded`,
        description: `Purchase status: ${res.purchase.status}`,
      })
      setConfirmOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      navigate(`/purchases/${purchase.id}`, { replace: true })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Goods receiving failed',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setConfirmOpen(false)
    },
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Receive Goods — ${purchase.purchase_number}`}
        subtitle={`Supplier: ${purchase.supplier_name}. Accepted quantities increase inventory and recalculate weighted average cost; damaged goods are tracked separately.`}
        badge={<StatusBadge status={purchase.status} />}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to={`/purchases/${purchase.id}`}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Purchase Order
            </Link>
          </Button>
        }
      />

      {!canReceiveStatus || pendingItems.length === 0 ? (
        <ErrorState
          title="No receivable quantities remaining"
          message={`Purchase order ${purchase.purchase_number} is in ${purchase.status} status and has no remaining quantities to receive.`}
        />
      ) : (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Delivery Metadata</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField htmlFor="grn-inv" label="Supplier Invoice / Challan #">
                <Input
                  id="grn-inv"
                  placeholder="Optional invoice reference"
                  value={supplierInvoice}
                  onChange={(e) => setSupplierInvoice(e.target.value)}
                />
              </FormField>
              <FormField htmlFor="grn-notes" label="Receiving Notes">
                <Input
                  id="grn-notes"
                  placeholder="Condition notes, partial delivery remark..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Items to Receive</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingItems.map((item) => {
                const st = lineStates[item.id]
                return (
                  <div
                    key={item.id}
                    className="grid items-end gap-3 rounded-[8px] border border-border p-4 sm:grid-cols-12"
                  >
                    <div className="flex items-start gap-3 sm:col-span-4">
                      <input
                        type="checkbox"
                        aria-label={`Receive ${item.product_name}`}
                        checked={st.selected}
                        onChange={(e) => updateLine(item.id, { selected: e.target.checked })}
                        className="mt-1 h-4 w-4 rounded border-input accent-primary"
                      />
                      <div>
                        <p className="font-medium">{item.product_name}</p>
                        <p className="text-xs text-muted-foreground">
                          <span className="font-mono">{item.product_sku}</span> • Remaining:{' '}
                          <strong className="text-foreground">{item.remaining_quantity}</strong> of{' '}
                          {item.ordered_quantity}
                        </p>
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`rcv-${item.id}`} label="Received">
                        <Input
                          id={`rcv-${item.id}`}
                          type="number"
                          min="1"
                          max={item.remaining_quantity}
                          step="1"
                          disabled={!st.selected}
                          value={st.receivedQuantity}
                          onChange={(e) => {
                            const val = e.target.value
                            const dmg = Math.max(0, Number(st.damagedQuantity) || 0)
                            const acc = Math.max(0, (Number(val) || 0) - dmg)
                            updateLine(item.id, {
                              receivedQuantity: val,
                              acceptedQuantity: String(acc),
                            })
                          }}
                        />
                      </FormField>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`acc-${item.id}`} label="Accepted">
                        <Input
                          id={`acc-${item.id}`}
                          type="number"
                          min="0"
                          max={st.receivedQuantity}
                          step="1"
                          disabled={!st.selected}
                          value={st.acceptedQuantity}
                          onChange={(e) => {
                            const accVal = e.target.value
                            const rcv = Number(st.receivedQuantity) || 0
                            const dmg = Math.max(0, rcv - (Number(accVal) || 0))
                            updateLine(item.id, {
                              acceptedQuantity: accVal,
                              damagedQuantity: String(dmg),
                            })
                          }}
                        />
                      </FormField>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`dmg-${item.id}`} label="Damaged">
                        <Input
                          id={`dmg-${item.id}`}
                          type="number"
                          min="0"
                          max={st.receivedQuantity}
                          step="1"
                          disabled={!st.selected}
                          value={st.damagedQuantity}
                          onChange={(e) => {
                            const dmgVal = e.target.value
                            const rcv = Number(st.receivedQuantity) || 0
                            const acc = Math.max(0, rcv - (Number(dmgVal) || 0))
                            updateLine(item.id, {
                              damagedQuantity: dmgVal,
                              acceptedQuantity: String(acc),
                            })
                          }}
                        />
                      </FormField>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`cost-${item.id}`} label="Unit Cost">
                        <Input
                          id={`cost-${item.id}`}
                          type="number"
                          min="0"
                          step="0.0001"
                          disabled={!st.selected}
                          value={st.unitCost}
                          onChange={(e) => updateLine(item.id, { unitCost: e.target.value })}
                        />
                      </FormField>
                    </div>
                  </div>
                )
              })}

              {validationErrors.length > 0 && (
                <div
                  role="alert"
                  className="space-y-1 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  {validationErrors.map((err) => (
                    <p key={err} className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {err}
                    </p>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <Button asChild variant="outline">
                  <Link to={`/purchases/${purchase.id}`}>Cancel</Link>
                </Button>
                <Button
                  type="button"
                  disabled={validationErrors.length > 0 || receiveMutation.isPending}
                  onClick={() => setConfirmOpen(true)}
                >
                  {receiveMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  )}
                  Confirm Goods Receipt
                </Button>
              </div>
            </CardContent>
          </Card>

          <ConfirmDialog
            open={confirmOpen}
            title="Confirm Goods Receipt"
            description="Accepted quantities will increase sellable inventory, update weighted average unit costs, and record immutable StockMovement entries. Damaged quantities will be logged separately without entering sellable stock."
            confirmLabel="Commit Goods Receipt"
            isPending={receiveMutation.isPending}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => receiveMutation.mutate()}
          />
        </>
      )}
    </div>
  )
}
