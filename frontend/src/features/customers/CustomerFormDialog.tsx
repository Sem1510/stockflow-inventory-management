import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/apiClient'
import { createCustomer, updateCustomer } from '@/services/customerService'
import type { Customer } from '@/types/customers'

const customerSchema = z.object({
  name: z.string().trim().min(1, 'Customer full name is required').max(150),
  phone: z.string().trim().max(20).optional(),
  email: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
      message: 'Enter a valid email address',
    }),
  address: z.string().optional(),
  gst_number: z.string().trim().max(32).optional(),
  is_active: z.boolean(),
})

type CustomerFormValues = z.infer<typeof customerSchema>

interface CustomerFormDialogProps {
  customer?: Customer | null
  onClose: () => void
  onSaved?: (customer: Customer) => void
}

export function CustomerFormDialog({ customer, onClose, onSaved }: CustomerFormDialogProps) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: customer
      ? {
          name: customer.name,
          phone: customer.phone ?? '',
          email: customer.email ?? '',
          address: customer.address ?? '',
          gst_number: customer.gst_number ?? '',
          is_active: customer.is_active,
        }
      : {
          name: '',
          phone: '',
          email: '',
          address: '',
          gst_number: '',
          is_active: true,
        },
  })

  const saveMutation = useMutation({
    mutationFn: (values: CustomerFormValues) => {
      const cleanedPhone = values.phone?.trim() || null
      const payload = {
        name: values.name.trim(),
        phone: cleanedPhone,
        email: values.email?.trim() ?? '',
        address: values.address?.trim() ?? '',
        gst_number: values.gst_number?.trim() ?? '',
        is_active: values.is_active,
      }
      return customer ? updateCustomer(customer.id, payload) : createCustomer(payload)
    },
    onSuccess: (saved) => {
      notify({
        variant: 'success',
        title: customer ? 'Customer updated' : 'Customer created',
        description: `${saved.name} saved successfully.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      onSaved?.(saved)
      onClose()
    },
    onError: (err) => {
      if (err instanceof ApiError && err.details && typeof err.details === 'object') {
        const details = err.details as Record<string, unknown>
        if (Array.isArray(details.phone) && typeof details.phone[0] === 'string') {
          setError('phone', { message: details.phone[0] })
        }
        if (Array.isArray(details.name) && typeof details.name[0] === 'string') {
          setError('name', { message: details.name[0] })
        }
      }
      notify({
        variant: 'error',
        title: 'Unable to save customer',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 id="customer-modal-title" className="text-base font-semibold">
            {customer ? `Edit Customer — ${customer.name}` : 'Add Customer'}
          </h2>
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
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              htmlFor="cust-name"
              label="Full Name"
              required
              error={errors.name?.message}
            >
              <Input id="cust-name" placeholder="Rohan Deshmukh" {...register('name')} />
            </FormField>

            <FormField
              htmlFor="cust-phone"
              label="Phone Number"
              hint="Unique per business when provided"
              error={errors.phone?.message}
            >
              <Input id="cust-phone" placeholder="+91 98200 12345" {...register('phone')} />
            </FormField>

            <FormField htmlFor="cust-email" label="Email Address" error={errors.email?.message}>
              <Input
                id="cust-email"
                type="email"
                placeholder="customer@example.com"
                {...register('email')}
              />
            </FormField>

            <FormField
              htmlFor="cust-gst"
              label="GST Number (Optional)"
              error={errors.gst_number?.message}
            >
              <Input id="cust-gst" placeholder="27AABCU9603R1ZM" {...register('gst_number')} />
            </FormField>
          </div>

          <FormField
            htmlFor="cust-address"
            label="Billing Address"
            error={errors.address?.message}
          >
            <textarea
              id="cust-address"
              rows={2}
              placeholder="Street, city, state, PIN"
              className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...register('address')}
            />
          </FormField>

          <div className="flex items-center gap-2">
            <input
              id="cust-active"
              type="checkbox"
              className="h-4 w-4 rounded border-input accent-primary"
              {...register('is_active')}
            />
            <label htmlFor="cust-active" className="text-sm text-foreground">
              Customer account is active
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? 'Saving...'
                : customer
                  ? 'Save Changes'
                  : 'Create Customer'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
