import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  Clock,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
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
import {
  fetchEmployeeActivity,
  fetchEmployees,
  inviteEmployee,
  resendEmployeeInvite,
  updateEmployee,
} from '@/services/adminService'
import type { EmployeeMembership, MembershipStatus } from '@/types/admin'
import type { BusinessRole } from '@/types/auth'
import { formatDateTimeIST } from '@/utils/formatters'

export function EmployeesPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [activityEmployeeId, setActivityEmployeeId] = useState<number | null>(null)
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<{
    member: EmployeeMembership
    nextStatus: MembershipStatus
  } | null>(null)

  const { notify } = useToast()
  const queryClient = useQueryClient()

  const employeesQuery = useQuery({
    queryKey: ['employees', 'list', page, search, roleFilter, statusFilter],
    queryFn: () =>
      fetchEmployees({
        page,
        search: search || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
      }),
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: { role?: BusinessRole; status?: MembershipStatus }
    }) => updateEmployee(id, payload),
    onSuccess: (updated) => {
      notify({
        variant: 'success',
        title: 'Employee updated',
        description: `${updated.name} (${updated.role_label} · ${updated.status_label}).`,
      })
      setStatusConfirmTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['employees'] })
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Update blocked',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setStatusConfirmTarget(null)
    },
  })

  const resendMutation = useMutation({
    mutationFn: (id: number) => resendEmployeeInvite(id),
    onSuccess: (updated) => {
      notify({
        variant: 'success',
        title: 'Invitation resent',
        description: `Fresh expiring invitation link emailed to ${updated.email}.`,
      })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Failed to resend invitation',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const rows = employeesQuery.data?.results ?? []
  const totalCount = employeesQuery.data?.count ?? 0
  const activeCount = rows.filter((r) => r.status === 'ACTIVE').length
  const invitedCount = rows.filter((r) => r.status === 'INVITED').length
  const ownerCount = rows.filter((r) => r.role === 'OWNER' && r.status === 'ACTIVE').length

  const columns: DataTableColumn<EmployeeMembership>[] = [
    {
      key: 'name',
      header: 'Employee',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.name}</p>
          <p className="text-xs text-muted-foreground">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (row) => (
        <span className="text-xs tabular-nums text-muted-foreground">{row.phone || '—'}</span>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (row) => (
        <select
          aria-label={`Change role for ${row.name}`}
          value={row.role}
          disabled={updateMutation.isPending}
          onChange={(e) =>
            updateMutation.mutate({
              id: row.id,
              payload: { role: e.target.value as BusinessRole },
            })
          }
          className="h-8 rounded-[8px] border border-input bg-card px-2 text-xs font-medium"
        >
          <option value="OWNER">Business Owner</option>
          <option value="MANAGER">Manager</option>
          <option value="CASHIER">Cashier</option>
        </select>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge
          status={row.status}
          label={row.status_label}
          tone={
            row.status === 'ACTIVE'
              ? 'success'
              : row.status === 'INVITED'
                ? 'info'
                : 'error'
          }
        />
      ),
    },
    {
      key: 'last_login',
      header: 'Last Login',
      render: (row) => (
        <span className="text-xs tabular-nums text-muted-foreground">
          {row.last_login ? formatDateTimeIST(row.last_login) : 'Never signed in'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            title="View employee activity history"
            onClick={() => setActivityEmployeeId(row.id)}
          >
            <Activity className="h-3.5 w-3.5" />
          </Button>
          {row.status === 'INVITED' ? (
            <Button
              size="sm"
              variant="ghost"
              title="Resend invitation email"
              disabled={resendMutation.isPending}
              onClick={() => resendMutation.mutate(row.id)}
            >
              <Send className="h-3.5 w-3.5 text-primary" />
            </Button>
          ) : null}
          {row.status === 'ACTIVE' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setStatusConfirmTarget({ member: row, nextStatus: 'SUSPENDED' })
              }
            >
              Deactivate
            </Button>
          ) : row.status === 'SUSPENDED' || row.status === 'REVOKED' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setStatusConfirmTarget({ member: row, nextStatus: 'ACTIVE' })
              }
            >
              Activate
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setStatusConfirmTarget({ member: row, nextStatus: 'REVOKED' })
              }
            >
              Revoke
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <>
      <ManagementPageLayout
        title="Employees & Access"
        subtitle="Invite staff via secure single-use links, assign roles, manage membership status, and inspect activity"
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <Plus className="h-4 w-4" />
            Invite Employee
          </Button>
        }
        summaryStrip={
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total Memberships" value={totalCount} icon={Users} />
            <StatCard
              label="Active Staff"
              value={activeCount}
              icon={UserCheck}
              tone="success"
            />
            <StatCard
              label="Pending Invites"
              value={invitedCount}
              hint="Single-use 7-day expiring tokens"
              icon={Clock}
              tone="default"
            />
            <StatCard
              label="Active Owners"
              value={ownerCount}
              hint="Final active owner is protected"
              icon={ShieldCheck}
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
            searchPlaceholder="Search employee name, email, or phone..."
            hasActiveFilters={Boolean(search || roleFilter || statusFilter)}
            onResetFilters={() => {
              setSearch('')
              setRoleFilter('')
              setStatusFilter('')
              setPage(1)
            }}
          >
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Roles</option>
              <option value="OWNER">Business Owner</option>
              <option value="MANAGER">Manager</option>
              <option value="CASHIER">Cashier</option>
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INVITED">Invited</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="REVOKED">Revoked</option>
            </select>
          </FilterBar>
        }
      >
        <DataTable
          columns={columns}
          data={rows}
          getRowKey={(r) => r.id}
          isLoading={employeesQuery.isLoading}
          error={
            employeesQuery.isError
              ? employeesQuery.error instanceof Error
                ? employeesQuery.error.message
                : 'Failed to load employees'
              : null
          }
          onRetry={() => void employeesQuery.refetch()}
          emptyTitle="No employees found"
          emptyDescription="Invite your managers or cashiers via email without sharing plaintext passwords."
          emptyAction={
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <UserCog className="h-4 w-4" />
              Invite Employee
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

      {inviteOpen ? <InviteEmployeeDialog onClose={() => setInviteOpen(false)} /> : null}

      {activityEmployeeId !== null ? (
        <EmployeeActivityDialog
          employeeId={activityEmployeeId}
          onClose={() => setActivityEmployeeId(null)}
        />
      ) : null}

      <ConfirmDialog
        open={statusConfirmTarget !== null}
        title={
          statusConfirmTarget?.nextStatus === 'ACTIVE'
            ? 'Activate Employee Membership'
            : 'Deactivate Employee Membership'
        }
        description={
          statusConfirmTarget?.nextStatus === 'ACTIVE'
            ? `Restore active business access for ${statusConfirmTarget.member.name}?`
            : `Revoke/suspend business access for ${statusConfirmTarget?.member.name ?? ''}? They will immediately lose API access.`
        }
        confirmLabel={
          statusConfirmTarget?.nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate'
        }
        destructive={statusConfirmTarget?.nextStatus !== 'ACTIVE'}
        isPending={updateMutation.isPending}
        onConfirm={() =>
          statusConfirmTarget &&
          updateMutation.mutate({
            id: statusConfirmTarget.member.id,
            payload: { status: statusConfirmTarget.nextStatus },
          })
        }
        onCancel={() => setStatusConfirmTarget(null)}
      />
    </>
  )
}

const inviteSchema = z.object({
  name: z.string().trim().min(1, 'Full name is required').max(150),
  email: z.string().trim().email('Enter a valid email address'),
  phone: z.string().trim().max(20).optional(),
  role: z.enum(['OWNER', 'MANAGER', 'CASHIER']),
})

type InviteFormValues = z.infer<typeof inviteSchema>

function InviteEmployeeDialog({ onClose }: { onClose: () => void }) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: '', email: '', phone: '', role: 'CASHIER' },
  })

  const mutation = useMutation({
    mutationFn: (values: InviteFormValues) =>
      inviteEmployee({
        name: values.name.trim(),
        email: values.email.trim(),
        phone: values.phone?.trim() ?? '',
        role: values.role,
      }),
    onSuccess: (created) => {
      notify({
        variant: 'success',
        title: 'Invitation sent',
        description: `Single-use invitation emailed to ${created.email} (expires in 7 days).`,
      })
      void queryClient.invalidateQueries({ queryKey: ['employees'] })
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Invitation failed',
        description: err instanceof Error ? err.message : 'Unable to send invitation',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-emp-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            <h2 id="invite-emp-title" className="text-base font-semibold">
              Invite Employee by Email
            </h2>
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
          <FormField htmlFor="inv-name" label="Full Name" required error={errors.name?.message}>
            <Input id="inv-name" placeholder="Priya Nair" {...register('name')} />
          </FormField>

          <FormField htmlFor="inv-email" label="Email Address" required error={errors.email?.message}>
            <Input
              id="inv-email"
              type="email"
              placeholder="priya@business.com"
              {...register('email')}
            />
          </FormField>

          <FormField htmlFor="inv-phone" label="Phone (Optional)" error={errors.phone?.message}>
            <Input id="inv-phone" placeholder="+91 98200 12345" {...register('phone')} />
          </FormField>

          <FormField
            htmlFor="inv-role"
            label="Assign Role"
            required
            hint="Employee sets their own password when accepting the 7-day link."
            error={errors.role?.message}
          >
            <select
              id="inv-role"
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
              {...register('role')}
            >
              <option value="CASHIER">Cashier (POS, Customers, Own Sales)</option>
              <option value="MANAGER">Manager (Inventory, Purchases, Reports, Returns)</option>
              <option value="OWNER">Business Owner (Full Administration)</option>
            </select>
          </FormField>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Sending...' : 'Send Invitation'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function EmployeeActivityDialog({
  employeeId,
  onClose,
}: {
  employeeId: number
  onClose: () => void
}) {
  const activityQuery = useQuery({
    queryKey: ['employees', 'activity', employeeId],
    queryFn: () => fetchEmployeeActivity(employeeId),
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="emp-activity-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 id="emp-activity-title" className="text-base font-semibold">
              Employee Activity History
              {activityQuery.data ? ` — ${activityQuery.data.employee.name}` : ''}
            </h2>
            <p className="text-xs text-muted-foreground">Recent audit events in this business</p>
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

        <div className="flex-1 overflow-y-auto p-5">
          {activityQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading activity...</p>
          ) : activityQuery.isError || !activityQuery.data ? (
            <p className="text-sm text-destructive">Unable to load employee activity.</p>
          ) : activityQuery.data.results.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No recorded audit activity for this employee yet.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-[10px] border border-border">
              {activityQuery.data.results.map((item) => (
                <div key={item.id} className="p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{item.action}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatDateTimeIST(item.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-muted-foreground">
                    {item.entity_type} #{item.entity_id}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
