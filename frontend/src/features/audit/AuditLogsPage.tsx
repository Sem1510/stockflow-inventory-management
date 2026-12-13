import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { Pagination } from '@/components/shared/Pagination'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Input } from '@/components/ui/input'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { fetchAuditLogFilters, fetchAuditLogs } from '@/services/adminService'
import type { AuditLogEntry } from '@/types/admin'
import { formatDateTimeIST } from '@/utils/formatters'

export function AuditLogsPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [userFilter, setUserFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const logsQuery = useQuery({
    queryKey: ['audit-logs', 'list', page, search, actionFilter, userFilter, dateFrom, dateTo],
    queryFn: () =>
      fetchAuditLogs({
        page,
        search: search || undefined,
        action: actionFilter || undefined,
        user: userFilter || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  })

  const metaQuery = useQuery({
    queryKey: ['audit-logs', 'filters'],
    queryFn: fetchAuditLogFilters,
  })

  const rows = logsQuery.data?.results ?? []
  const totalCount = logsQuery.data?.count ?? 0
  const meta = metaQuery.data

  const columns: DataTableColumn<AuditLogEntry>[] = [
    {
      key: 'created_at',
      header: 'Timestamp (IST)',
      render: (row) => (
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatDateTimeIST(row.created_at)}
        </span>
      ),
    },
    {
      key: 'user_name',
      header: 'User',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium text-foreground">{row.user_name}</p>
          <p className="text-muted-foreground">{row.user_email || '—'}</p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => <StatusBadge status={row.action} tone="info" />,
    },
    {
      key: 'entity',
      header: 'Entity',
      render: (row) => (
        <span className="text-xs font-medium">
          {row.entity_type} #{row.entity_id}
        </span>
      ),
    },
    {
      key: 'changes',
      header: 'Recorded Values (Old → New)',
      render: (row) => (
        <div className="max-w-md space-y-0.5 text-[11px] font-mono text-muted-foreground">
          {row.old_values ? (
            <div className="truncate" title={JSON.stringify(row.old_values)}>
              <strong className="text-warning">Old:</strong> {JSON.stringify(row.old_values)}
            </div>
          ) : null}
          {row.new_values ? (
            <div className="truncate" title={JSON.stringify(row.new_values)}>
              <strong className="text-success">New:</strong> {JSON.stringify(row.new_values)}
            </div>
          ) : null}
        </div>
      ),
    },
  ]

  return (
    <ManagementPageLayout
      title="Audit Logs"
      subtitle="Immutable trail of logins, pricing edits, stock movements, sales, payments, returns, staff, and settings"
      filters={
        <FilterBar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val)
            setPage(1)
          }}
          searchPlaceholder="Search action, entity ID, or user..."
          hasActiveFilters={Boolean(search || actionFilter || userFilter || dateFrom || dateTo)}
          onResetFilters={() => {
            setSearch('')
            setActionFilter('')
            setUserFilter('')
            setDateFrom('')
            setDateTo('')
            setPage(1)
          }}
        >
          <select
            aria-label="Filter by user"
            value={userFilter}
            onChange={(e) => {
              setUserFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
          >
            <option value="">All Users</option>
            {(meta?.users ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
          >
            <option value="">All Actions</option>
            {(meta?.actions ?? []).map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>

          <Input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value)
              setPage(1)
            }}
            className="h-9 w-36"
          />
          <Input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value)
              setPage(1)
            }}
            className="h-9 w-36"
          />
        </FilterBar>
      }
    >
      <DataTable
        columns={columns}
        data={rows}
        getRowKey={(r) => r.id}
        isLoading={logsQuery.isLoading}
        error={
          logsQuery.isError
            ? logsQuery.error instanceof Error
              ? logsQuery.error.message
              : 'Failed to load audit logs'
            : null
        }
        onRetry={() => void logsQuery.refetch()}
        emptyTitle="No matching audit events"
        emptyDescription="Adjust date, user, or action filters to inspect business audit records."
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
  )
}
