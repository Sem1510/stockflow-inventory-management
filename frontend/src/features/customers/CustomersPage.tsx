import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Edit2,
  Eye,
  Plus,
  Power,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { useToast } from '@/components/shared/NotificationToast'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { CustomerFormDialog } from '@/features/customers/CustomerFormDialog'
import { useAuth } from '@/hooks/useAuth'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import {
  deleteCustomer,
  fetchCustomers,
  fetchCustomerStats,
  toggleCustomerActive,
} from '@/services/customerService'
import type { Customer } from '@/types/customers'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

type StatusFilter = '' | 'active' | 'inactive' | 'outstanding'

export function CustomersPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null)

  const { auth } = useAuth()
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const canDelete = auth?.active_membership?.role !== 'CASHIER'

  const customersQuery = useQuery({
    queryKey: ['customers', 'list', page, search, statusFilter],
    queryFn: () =>
      fetchCustomers({
        page,
        search: search || undefined,
        is_active:
          statusFilter === 'active'
            ? 'true'
            : statusFilter === 'inactive'
              ? 'false'
              : undefined,
        outstanding: statusFilter === 'outstanding' ? 'true' : undefined,
      }),
  })

  const statsQuery = useQuery({
    queryKey: ['customers', 'stats'],
    queryFn: fetchCustomerStats,
  })

  const toggleMutation = useMutation({
    mutationFn: (id: number) => toggleCustomerActive(id),
    onSuccess: (updated) => {
      notify({
        variant: 'success',
        title: updated.is_active ? 'Customer activated' : 'Customer deactivated',
      })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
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
    mutationFn: (id: number) => deleteCustomer(id),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Customer deleted' })
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Cannot delete customer',
        description: err instanceof Error ? err.message : 'Delete failed',
      })
      setDeleteTarget(null)
    },
  })

  const customers = customersQuery.data?.results ?? []
  const totalCount = customersQuery.data?.count ?? 0
  const stats = statsQuery.data

  const columns: DataTableColumn<Customer>[] = [
    {
      key: 'name',
      header: 'Customer',
      render: (row) => (
        <div>
          <Link to={`/customers/${row.id}`} className="font-medium text-primary hover:underline">
            {row.name}
          </Link>
          {row.gst_number ? (
            <p className="text-xs text-muted-foreground">GST: {row.gst_number}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (row) => (
        <div className="text-xs">
          <div className="tabular-nums text-foreground">{row.phone || '—'}</div>
          <div className="text-muted-foreground">{row.email || '—'}</div>
        </div>
      ),
    },
    {
      key: 'invoices',
      header: 'Invoices',
      align: 'right',
      render: (row) => <span className="tabular-nums">{row.invoice_count}</span>,
    },
    {
      key: 'purchases',
      header: 'Total Purchases',
      align: 'right',
      render: (row) => <span className="tabular-nums">{formatINR(row.total_purchases)}</span>,
    },
    {
      key: 'payments',
      header: 'Total Payments',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-success">{formatINR(row.total_payments)}</span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      render: (row) => {
        const due = Number(row.outstanding_amount)
        return (
          <span className={`tabular-nums font-semibold ${due > 0 ? 'text-warning' : ''}`}>
            {formatINR(row.outstanding_amount)}
          </span>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge
          status={row.is_active ? 'ACTIVE' : 'INACTIVE'}
          label={row.is_active ? 'Active' : 'Inactive'}
          tone={row.is_active ? 'success' : 'neutral'}
        />
      ),
    },
    {
      key: 'created_at',
      header: 'Created',
      render: (row) => (
        <span className="tabular-nums text-xs text-muted-foreground">
          {formatDateTimeIST(row.created_at)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button asChild size="sm" variant="ghost" title="View customer details">
            <Link to={`/customers/${row.id}`}>
              <Eye className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Edit customer"
            onClick={() => {
              setEditingCustomer(row)
              setFormOpen(true)
            }}
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title={row.is_active ? 'Deactivate customer' : 'Activate customer'}
            onClick={() => toggleMutation.mutate(row.id)}
          >
            <Power className="h-3.5 w-3.5" />
          </Button>
          {canDelete ? (
            <Button
              size="sm"
              variant="ghost"
              title="Delete customer"
              onClick={() => setDeleteTarget(row)}
            >
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ]

  return (
    <>
      <ManagementPageLayout
        title="Customers"
        subtitle="Manage your customer directory, billing details, and transaction-derived balances"
        actions={
          <Button
            onClick={() => {
              setEditingCustomer(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Add Customer
          </Button>
        }
        summaryStrip={
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Total Customers"
              value={stats ? stats.total_customers : totalCount}
              hint={
                stats
                  ? `${stats.walk_in_sales_count} walk-in sale(s) supported without registration`
                  : 'Walk-in billing supported at POS'
              }
              icon={Users}
              loading={statsQuery.isLoading && customersQuery.isLoading}
            />
            <StatCard
              label="Active Customers"
              value={stats ? stats.active_customers : '—'}
              hint="Available for billing & invoicing"
              icon={UserCheck}
              tone="success"
              loading={statsQuery.isLoading}
            />
            <StatCard
              label="Customers with Outstanding"
              value={stats ? stats.customers_with_outstanding_count : '—'}
              hint={
                stats ? `Total due ${formatINR(stats.total_outstanding_amount)}` : 'From invoices'
              }
              icon={AlertCircle}
              tone={stats && stats.customers_with_outstanding_count > 0 ? 'warning' : 'default'}
              loading={statsQuery.isLoading}
            />
          </div>
        }
        filters={
          <div className="space-y-3">
            <div className="rounded-[10px] border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground">
              <strong className="font-medium text-foreground">Walk-in Customer Ready:</strong> POS
              checkout supports anonymous walk-in sales without creating a customer record, or quick
              customer creation on the spot.
            </div>
            <FilterBar
              searchValue={search}
              onSearchChange={(val) => {
                setSearch(val)
                setPage(1)
              }}
              searchPlaceholder="Search by name, phone number, or email..."
              hasActiveFilters={Boolean(search || statusFilter)}
              onResetFilters={() => {
                setSearch('')
                setStatusFilter('')
                setPage(1)
              }}
            >
              <select
                aria-label="Filter by customer status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter)
                  setPage(1)
                }}
                className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm text-foreground"
              >
                <option value="">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
                <option value="outstanding">With Outstanding Balance</option>
              </select>
            </FilterBar>
          </div>
        }
      >
        <DataTable
          columns={columns}
          data={customers}
          getRowKey={(row) => row.id}
          isLoading={customersQuery.isLoading}
          error={
            customersQuery.isError
              ? customersQuery.error instanceof Error
                ? customersQuery.error.message
                : 'Failed to load customers'
              : null
          }
          onRetry={() => void customersQuery.refetch()}
          emptyTitle="No customers yet"
          emptyDescription="Add your first registered customer or filter differently. Walk-in POS customers do not require registration."
          emptyAction={
            <Button
              size="sm"
              onClick={() => {
                setEditingCustomer(null)
                setFormOpen(true)
              }}
            >
              Add Customer
            </Button>
          }
          footer={
            totalCount > 0 ? (
              <Pagination
                page={page}
                pageSize={25}
                totalCount={totalCount}
                onPageChange={setPage}
              />
            ) : undefined
          }
        />
      </ManagementPageLayout>

      {formOpen ? (
        <CustomerFormDialog
          key={editingCustomer?.id ?? 'new'}
          customer={editingCustomer}
          onClose={() => {
            setFormOpen(false)
            setEditingCustomer(null)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Customer"
        description={`Are you sure you want to permanently delete "${deleteTarget?.name ?? ''}"? Customers with historical invoices are protected and must be deactivated instead.`}
        confirmLabel="Delete"
        destructive
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}
