import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, Loader2, X } from 'lucide-react'
import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { adjustInventoryStock } from '@/services/catalogService'
import type { AdjustmentType, InventoryRecord } from '@/types/catalog'

const adjustmentSchema = z.object({
  product_id: z.string().min(1, 'Select a product'),
  adjustment_type: z.enum(['MANUAL_INCREASE', 'MANUAL_DECREASE', 'DAMAGE', 'LOSS']),
  quantity: z
    .string()
    .refine((v) => Number.isInteger(Number(v)) && Number(v) >= 1, {
      message: 'Quantity must be a whole number >= 1',
    }),
  unit_cost: z
    .string()
    .optional()
    .refine((v) => !v || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
      message: 'Unit cost must be 0 or greater',
    }),
  reason: z.string().trim().min(3, 'A clear reason is mandatory').max(255),
})

type AdjustmentFormValues = z.infer<typeof adjustmentSchema>

interface StockAdjustmentDialogProps {
  open: boolean
  inventories: InventoryRecord[]
  preselectedProductId?: number | null
  onClose: () => void
}

const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  MANUAL_INCREASE: 'Manual Increase (+)',
  MANUAL_DECREASE: 'Manual Decrease (-)',
  DAMAGE: 'Damage (-)',
  LOSS: 'Loss / Shrinkage (-)',
}

export function StockAdjustmentDialog({
  open,
  inventories,
  preselectedProductId,
  onClose,
}: StockAdjustmentDialogProps) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<AdjustmentFormValues>({
    resolver: zodResolver(adjustmentSchema),
    defaultValues: {
      product_id: '',
      adjustment_type: 'MANUAL_INCREASE',
      quantity: '1',
      unit_cost: '',
      reason: '',
    },
  })

  useEffect(() => {
    if (!open) return
    const targetId =
      preselectedProductId ?? (inventories[0] ? inventories[0].product_id : '')
    const matched = inventories.find((i) => i.product_id === Number(targetId))
    reset({
      product_id: targetId ? String(targetId) : '',
      adjustment_type: 'MANUAL_INCREASE',
      quantity: '1',
      unit_cost: matched?.average_unit_cost ?? '',
      reason: '',
    })
  }, [open, preselectedProductId, inventories, reset])

  const selectedProductId = useWatch({ control, name: 'product_id' })
  const adjustmentType = useWatch({ control, name: 'adjustment_type' })
  const quantityStr = useWatch({ control, name: 'quantity' })

  const selectedInventory = inventories.find(
    (inv) => inv.product_id === Number(selectedProductId),
  )
  const currentQty = selectedInventory?.available_quantity ?? 0
  const parsedQty = Number.isInteger(Number(quantityStr)) ? Number(quantityStr) : 0
  const isIncrease = adjustmentType === 'MANUAL_INCREASE'
  const resultingQty = isIncrease ? currentQty + parsedQty : currentQty - parsedQty
  const wouldBeNegative = resultingQty < 0

  const adjustMutation = useMutation({
    mutationFn: (values: AdjustmentFormValues) =>
      adjustInventoryStock({
        product_id: Number(values.product_id),
        adjustment_type: values.adjustment_type,
        quantity: Number(values.quantity),
        unit_cost:
          values.adjustment_type === 'MANUAL_INCREASE' && values.unit_cost
            ? Number(values.unit_cost).toFixed(4)
            : undefined,
        reason: values.reason.trim(),
      }),
    onSuccess: (data) => {
      notify({
        variant: 'success',
        title: 'Stock adjusted successfully',
        description: `${data.inventory.product_name}: ${data.movement.previous_quantity} → ${data.movement.new_quantity} units`,
      })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Stock adjustment failed',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-adjust-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 id="stock-adjust-title" className="text-base font-semibold">
              Adjust Stock Level
            </h2>
            <p className="text-xs text-muted-foreground">
              Every adjustment writes an immutable StockMovement ledger entry.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close adjustment dialog"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit((values) => adjustMutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          <FormField
            htmlFor="adj-product"
            label="Product"
            required
            error={errors.product_id?.message}
          >
            <select
              id="adj-product"
              className="flex h-10 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...register('product_id')}
            >
              <option value="">Select product...</option>
              {inventories.map((inv) => (
                <option key={inv.product_id} value={inv.product_id}>
                  {inv.product_name} ({inv.sku}) — {inv.available_quantity} in stock
                </option>
              ))}
            </select>
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              htmlFor="adj-type"
              label="Adjustment Type"
              required
              error={errors.adjustment_type?.message}
            >
              <select
                id="adj-type"
                className="flex h-10 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                {...register('adjustment_type')}
              >
                {(Object.keys(ADJUSTMENT_LABELS) as AdjustmentType[]).map((key) => (
                  <option key={key} value={key}>
                    {ADJUSTMENT_LABELS[key]}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              htmlFor="adj-qty"
              label="Quantity"
              required
              error={errors.quantity?.message}
            >
              <Input id="adj-qty" type="number" step="1" min="1" {...register('quantity')} />
            </FormField>
          </div>

          {isIncrease && (
            <FormField
              htmlFor="adj-cost"
              label="Unit Cost (₹)"
              hint="Updates weighted average cost when stock increases"
              error={errors.unit_cost?.message}
            >
              <Input
                id="adj-cost"
                type="number"
                step="0.0001"
                min="0"
                placeholder={selectedInventory?.average_unit_cost ?? '0.0000'}
                {...register('unit_cost')}
              />
            </FormField>
          )}

          <FormField
            htmlFor="adj-reason"
            label="Mandatory Reason"
            required
            error={errors.reason?.message}
          >
            <textarea
              id="adj-reason"
              rows={2}
              placeholder="Explain why stock is being adjusted (e.g., Physical count reconciliation)"
              className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...register('reason')}
            />
          </FormField>

          {/* Live Resulting Stock Preview */}
          {selectedInventory && (
            <div
              className={
                wouldBeNegative
                  ? 'rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive'
                  : 'rounded-[8px] border border-border bg-muted/40 p-3 text-sm'
              }
            >
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Resulting Stock Preview
              </p>
              <div className="mt-1.5 flex items-center gap-2 font-semibold tabular-nums">
                <span>{currentQty} units</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                <span
                  className={
                    wouldBeNegative
                      ? 'text-destructive'
                      : isIncrease
                        ? 'text-success'
                        : 'text-warning'
                  }
                >
                  {resultingQty} units
                </span>
              </div>
              {wouldBeNegative && (
                <p className="mt-1 flex items-center gap-1.5 text-xs">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Cannot deduct more than available stock (negative inventory is blocked).
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!selectedInventory || wouldBeNegative || adjustMutation.isPending}
            >
              {adjustMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm Adjustment
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
