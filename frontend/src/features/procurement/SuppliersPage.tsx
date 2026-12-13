import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Edit2, Eye, IndianRupee, Plus, Power, Trash2, Truck, X } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { ApiError } from '@/services/apiClient'
import {
  createSupplier,
  deleteSupplier,
  fetchSuppliers,
  toggleSupplierActive,
  updateSupplier,
} from '@/services/procurementService'
import type { Supplier } from '@/types/procurement'
import { formatINR } from '@/utils/formatters'

const supplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(150),
  company_name: z.string().trim().max(180).optional(),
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
  delivery_lead_time_days: z
    .string()
    .refine((v) => Number.isInteger(Number(v)) && Number(v) >= 0, {
      message: 'Lead time must be a whole number >= 0',
    }),
  is_active: z.boolean(),
})

type SupplierFormValues = z.infer<typeof supplierSchema>

export function SuppliersPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null)

  const { notify } = useToast()
  const queryClient = useQueryClient()

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', page, search, activeFilter],
    queryFn: () =>
      fetchSuppliers({
        page,
        search: search || undefined,
        is_active: activeFilter || undefined,
      }),
  })

  const toggleMutation = useMutation({
    mutationFn: (id: number) => toggleSupplierActive(id),
    onSuccess: (updated) => {
      notify({
        variant: 'success',
        title: updated.is_active ? 'Supplier activated' : 'Supplier deactivated',
      })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteSupplier(id),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Supplier deleted' })
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Cannot delete supplier',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setDeleteTarget(null)
    },
  })

  const rows = suppliersQuery.data?.results ?? []
  const totalCount = suppliersQuery.data?.count ?? 0
  const activeCount = rows.filter((s) => s.is_active).length
  const totalOutstanding = rows.reduce(
    (acc, s) => acc + Number(s.outstanding_balance || 0),
    0,
  )

  const columns: DataTableColumn<Supplier>[] = [
    {
      key: 'name',
      header: 'Supplier',
      render: (row) => (
        <div>
          <Link
            to={`/suppliers/${row.id}`}
            className="font-medium text-primary hover:underline"
          >
            {row.name}
          </Link>
          <p className="text-xs text-muted-foreground">
            {row.company_name || 'Individual vendor'}
            {row.gst_number ? ` • GST: ${row.gst_number}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (row) => (
        <div className="text-xs text-muted-foreground">
          <p className="text-foreground">{row.phone || '—'}</p>
          <p>{row.email || '—'}</p>
        </div>
      ),
    },
    {
      key: 'lead_time',
      header: 'Lead Time',
      align: 'right',
      render: (row) => <span className="text-xs">{row.delivery_lead_time_days} days</span>,
    },
    {
      key: 'purchases',
      header: 'Orders',
      align: 'right',
      render: (row) => <span className="font-medium">{row.purchase_count}</span>,
    },
    {
      key: 'balance',
      header: 'Outstanding',
      align: 'right',
      render: (row) => (
        <span
          className={
            Number(row.outstanding_balance) > 0
              ? 'font-semibold text-warning'
              : 'font-medium text-muted-foreground'
          }
        >
          {formatINR(row.outstanding_balance)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge
          status={row.is_active ? 'ACTIVE' : 'SUSPENDED'}
          label={row.is_active ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button asChild variant="ghost" size="sm" aria-label={`View ${row.name}`}>
            <Link to={`/suppliers/${row.id}`}>
              <Eye className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingSupplier(row)
              setFormOpen(true)
            }}
            aria-label={`Edit ${row.name}`}
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => toggleMutation.mutate(row.id)}
            aria-label={row.is_active ? `Deactivate ${row.name}` : `Activate ${row.name}`}
          >
            <Power className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            aria-label={`Delete ${row.name}`}
          >
            <Trash2 className="h-3.5 w-3.5 text-destructive" />
          </Button>
        </div>
      ),
    },
  ]

  const errorMessage =
    suppliersQuery.error instanceof ApiError
      ? suppliersQuery.error.message
      : suppliersQuery.error instanceof Error
        ? suppliersQuery.error.message
        : null

  return (
    <ManagementPageLayout
      title="Suppliers"
      subtitle="Manage vendor directories, lead times, documented payables, and payment ledgers."
      actions={
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setEditingSupplier(null)
            setFormOpen(true)
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Supplier
        </Button>
      }
      summaryStrip={
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Total Suppliers"
            value={totalCount}
            icon={Truck}
            loading={suppliersQuery.isLoading}
          />
          <StatCard
            label="Active on Page"
            value={activeCount}
            icon={Truck}
            tone="success"
            loading={suppliersQuery.isLoading}
          />
          <StatCard
            label="Outstanding Balance (Page)"
            value={formatINR(totalOutstanding)}
            hint="Documented GRN liabilities minus payments"
            icon={IndianRupee}
            tone={totalOutstanding > 0 ? 'warning' : 'success'}
            loading={suppliersQuery.isLoading}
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
          searchPlaceholder="Search supplier, company, GST, or phone..."
          hasActiveFilters={Boolean(search || activeFilter)}
          onResetFilters={() => {
            setSearch('')
            setActiveFilter('')
            setPage(1)
          }}
        >
          <select
            aria-label="Filter suppliers by status"
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="">All statuses</option>
            <option value="true">Active only</option>
            <option value="false">Inactive only</option>
          </select>
        </FilterBar>
      }
    >
      <DataTable
        columns={columns}
        data={rows}
        getRowKey={(row) => row.id}
        isLoading={suppliersQuery.isLoading}
        error={errorMessage}
        onRetry={() => void suppliersQuery.refetch()}
        emptyTitle="No suppliers found"
        emptyDescription="Add your first vendor to start creating purchase orders and receiving goods."
        emptyAction={
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingSupplier(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Supplier
          </Button>
        }
        footer={
          totalCount > 0 ? (
            <Pagination page={page} pageSize={25} totalCount={totalCount} onPageChange={setPage} />
          ) : undefined
        }
      />

      {formOpen && (
        <SupplierFormModal
          key={editingSupplier ? `edit-sup-${editingSupplier.id}` : 'new-sup'}
          supplier={editingSupplier}
          onClose={() => {
            setFormOpen(false)
            setEditingSupplier(null)
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Supplier"
        description={`Delete "${deleteTarget?.name}"? Suppliers with purchase history cannot be deleted and must be deactivated instead.`}
        confirmLabel="Delete"
        destructive
        isPending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </ManagementPageLayout>
  )
}

function SupplierFormModal({
  supplier,
  onClose,
}: {
  supplier: Supplier | null
  onClose: () => void
}) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierSchema),
    defaultValues: supplier
      ? {
          name: supplier.name,
          company_name: supplier.company_name,
          phone: supplier.phone,
          email: supplier.email,
          address: supplier.address,
          gst_number: supplier.gst_number,
          delivery_lead_time_days: String(supplier.delivery_lead_time_days),
          is_active: supplier.is_active,
        }
      : {
          name: '',
          company_name: '',
          phone: '',
          email: '',
          address: '',
          gst_number: '',
          delivery_lead_time_days: '3',
          is_active: true,
        },
  })

  const saveMutation = useMutation({
    mutationFn: (values: SupplierFormValues) => {
      const payload = {
        name: values.name.trim(),
        company_name: values.company_name?.trim() ?? '',
        phone: values.phone?.trim() ?? '',
        email: values.email?.trim() ?? '',
        address: values.address?.trim() ?? '',
        gst_number: values.gst_number?.trim() ?? '',
        delivery_lead_time_days: Number(values.delivery_lead_time_days),
        is_active: values.is_active,
      }
      return supplier ? updateSupplier(supplier.id, payload) : createSupplier(payload)
    },
    onSuccess: () => {
      notify({
        variant: 'success',
        title: supplier ? 'Supplier updated' : 'Supplier created',
      })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to save supplier',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="supplier-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 id="supplier-modal-title" className="text-base font-semibold">
            {supplier ? `Edit Supplier — ${supplier.name}` : 'Add New Supplier'}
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
            <FormField htmlFor="sup-name" label="Supplier Name" required error={errors.name?.message}>
              <Input id="sup-name" placeholder="Western Tech Distributors" {...register('name')} />
            </FormField>
            <FormField
              htmlFor="sup-company"
              label="Company Name"
              error={errors.company_name?.message}
            >
              <Input id="sup-company" placeholder="Western Tech Pvt Ltd" {...register('company_name')} />
            </FormField>
            <FormField htmlFor="sup-phone" label="Phone" error={errors.phone?.message}>
              <Input id="sup-phone" placeholder="+91 98200 99001" {...register('phone')} />
            </FormField>
            <FormField htmlFor="sup-email" label="Email" error={errors.email?.message}>
              <Input id="sup-email" type="email" placeholder="orders@vendor.com" {...register('email')} />
            </FormField>
            <FormField
              htmlFor="sup-gst"
              label="GST Number (Optional)"
              error={errors.gst_number?.message}
            >
              <Input id="sup-gst" placeholder="27AABCW9999D1Z1" {...register('gst_number')} />
            </FormField>
            <FormField
              htmlFor="sup-lead"
              label="Delivery Lead Time (Days)"
              required
              error={errors.delivery_lead_time_days?.message}
            >
              <Input
                id="sup-lead"
                type="number"
                step="1"
                min="0"
                {...register('delivery_lead_time_days')}
              />
            </FormField>
          </div>

          <FormField htmlFor="sup-address" label="Address" error={errors.address?.message}>
            <textarea
              id="sup-address"
              rows={2}
              className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...register('address')}
            />
          </FormField>

          <div className="flex items-center gap-2">
            <input
              id="sup-active"
              type="checkbox"
              className="h-4 w-4 rounded border-input accent-primary"
              {...register('is_active')}
            />
            <label htmlFor="sup-active" className="text-sm text-foreground">
              Supplier is active
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : supplier ? 'Save Changes' : 'Create Supplier'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
