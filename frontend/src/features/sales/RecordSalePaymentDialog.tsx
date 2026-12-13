import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { recordSalePayment } from '@/services/salesService'
import type { PaymentMethod } from '@/types/procurement'
import { formatINR } from '@/utils/formatters'

interface RecordSalePaymentDialogProps {
  saleId: number
  invoiceNumber: string
  customerName: string
  outstandingAmount: string
  onClose: () => void
  onSuccess?: () => void
}

export function RecordSalePaymentDialog({
  saleId,
  invoiceNumber,
  customerName,
  outstandingAmount,
  onClose,
  onSuccess,
}: RecordSalePaymentDialogProps) {
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const maxDue = Number(outstandingAmount)
  const paymentSchema = z.object({
    amount: z
      .string()
      .refine((v) => Number(v) > 0, { message: 'Amount must be greater than zero' })
      .refine((v) => Number(v) <= maxDue + 0.0001, {
        message: `Amount cannot exceed balance due (${formatINR(outstandingAmount)})`,
      }),
    payment_method: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
    reference_number: z.string().max(100).optional(),
    notes: z.string().optional(),
  })

  type FormValues = z.infer<typeof paymentSchema>

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: outstandingAmount,
      payment_method: 'UPI',
      reference_number: '',
      notes: '',
    },
  })

  const mutation = useMutation({
    mutationFn: (values: FormValues) =>
      recordSalePayment(
        saleId,
        {
          amount: Number(values.amount).toFixed(2),
          payment_method: values.payment_method as PaymentMethod,
          reference_number: values.reference_number?.trim() ?? '',
          notes: values.notes?.trim() ?? '',
        },
        idempotencyKey,
      ),
    onSuccess: (res) => {
      notify({
        variant: 'success',
        title: res.idempotent_replay ? 'Payment already recorded' : 'Payment recorded',
        description: `${invoiceNumber} status: ${res.sale.status}.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['payments'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onSuccess?.()
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Payment failed',
        description: err instanceof Error ? err.message : 'Unable to record payment',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-payment-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 id="sale-payment-title" className="text-base font-semibold">
              Record Payment — {invoiceNumber}
            </h2>
            <p className="text-xs text-muted-foreground">
              {customerName} · Due {formatINR(outstandingAmount)}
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

        <form
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField htmlFor="sp-amount" label="Amount (INR)" required error={errors.amount?.message}>
              <Input
                id="sp-amount"
                type="number"
                step="0.01"
                min="0.01"
                max={outstandingAmount}
                {...register('amount')}
              />
            </FormField>

            <FormField
              htmlFor="sp-method"
              label="Payment Method"
              required
              error={errors.payment_method?.message}
            >
              <select
                id="sp-method"
                className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                {...register('payment_method')}
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </FormField>
          </div>

          <FormField
            htmlFor="sp-ref"
            label="Reference / Transaction ID"
            error={errors.reference_number?.message}
          >
            <Input id="sp-ref" placeholder="UPI-1234567890" {...register('reference_number')} />
          </FormField>

          <FormField htmlFor="sp-notes" label="Notes" error={errors.notes?.message}>
            <Input id="sp-notes" placeholder="Optional payment note" {...register('notes')} />
          </FormField>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Recording...' : 'Record Payment'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
