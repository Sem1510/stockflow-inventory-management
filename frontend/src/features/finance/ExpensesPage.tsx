import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Calendar,
  Download,
  Edit2,
  Paperclip,
  Plus,
  Trash2,
  TrendingDown,
  Wallet,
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
  createExpense,
  deleteExpense,
  downloadExpensesCsv,
  fetchExpenses,
  fetchExpenseSummary,
  updateExpense,
} from '@/services/expenseService'
import {
  EXPENSE_CATEGORY_OPTIONS,
  type Expense,
  type ExpenseCategory,
} from '@/types/expenses'
import type { PaymentMethod } from '@/types/procurement'
import { formatINR } from '@/utils/formatters'

export function ExpensesPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [methodFilter, setMethodFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null)

  const { notify } = useToast()
  const queryClient = useQueryClient()

  const filterParams = {
    search: search || undefined,
    category: categoryFilter || undefined,
    payment_method: methodFilter || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
  }

  const expensesQuery = useQuery({
    queryKey: ['expenses', 'list', page, filterParams],
    queryFn: () => fetchExpenses({ page, ...filterParams }),
  })

  const summaryQuery = useQuery({
    queryKey: ['expenses', 'summary', filterParams],
    queryFn: () => fetchExpenseSummary(filterParams),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteExpense(id),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Expense deleted' })
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['expenses'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unable to delete expense',
      })
      setDeleteTarget(null)
    },
  })

  const rows = expensesQuery.data?.results ?? []
  const totalCount = expensesQuery.data?.count ?? 0
  const summary = summaryQuery.data
  const topCat = summary?.by_category?.[0]

  const columns: DataTableColumn<Expense>[] = [
    {
      key: 'expense_date',
      header: 'Date',
      render: (row) => <span className="text-xs tabular-nums">{row.expense_date}</span>,
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => <StatusBadge status={row.category} label={row.category_label} tone="info" />,
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-foreground">{row.description}</span>
          {row.receipt_attachment ? (
            <a
              href={row.receipt_attachment}
              target="_blank"
              rel="noopener noreferrer"
              title="Open receipt attachment"
              className="text-primary hover:underline"
            >
              <Paperclip className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
      ),
    },
    {
      key: 'payment_method',
      header: 'Method',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.payment_method_label}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span className="font-semibold tabular-nums">{formatINR(row.amount)}</span>
      ),
    },
    {
      key: 'created_by',
      header: 'Recorded By',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.created_by_name}</span>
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
            title="Edit expense"
            onClick={() => {
              setEditingExpense(row)
              setFormOpen(true)
            }}
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Delete expense"
            onClick={() => setDeleteTarget(row)}
          >
            <Trash2 className="h-3.5 w-3.5 text-destructive" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <>
      <ManagementPageLayout
        title="Expenses"
        subtitle="Track operational expenses, attach receipts, and feed accurate operating profit reports"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void downloadExpensesCsv(filterParams)}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button
              onClick={() => {
                setEditingExpense(null)
                setFormOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Add Expense
            </Button>
          </div>
        }
        summaryStrip={
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Filtered Expenses"
              value={summary ? formatINR(summary.total_amount) : '—'}
              hint={summary ? `${summary.total_count} expense entry(s)` : ''}
              icon={Wallet}
              tone="warning"
              loading={summaryQuery.isLoading}
            />
            <StatCard
              label="This Month"
              value={summary ? formatINR(summary.this_month_amount) : '—'}
              hint="Current calendar month total"
              icon={Calendar}
              loading={summaryQuery.isLoading}
            />
            <StatCard
              label="Top Expense Category"
              value={topCat ? formatINR(topCat.total) : '—'}
              hint={
                topCat
                  ? EXPENSE_CATEGORY_OPTIONS.find((c) => c.value === topCat.category)?.label ??
                    topCat.category
                  : 'No expenses in range'
              }
              icon={TrendingDown}
              loading={summaryQuery.isLoading}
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
            searchPlaceholder="Search expense description or staff..."
            hasActiveFilters={Boolean(
              search || categoryFilter || methodFilter || dateFrom || dateTo,
            )}
            onResetFilters={() => {
              setSearch('')
              setCategoryFilter('')
              setMethodFilter('')
              setDateFrom('')
              setDateTo('')
              setPage(1)
            }}
          >
            <select
              aria-label="Filter by expense category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Categories</option>
              {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="">All Methods</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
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
          isLoading={expensesQuery.isLoading}
          error={
            expensesQuery.isError
              ? expensesQuery.error instanceof Error
                ? expensesQuery.error.message
                : 'Failed to load expenses'
              : null
          }
          onRetry={() => void expensesQuery.refetch()}
          emptyTitle="No expenses recorded yet"
          emptyDescription="Add rent, electricity, salaries, transportation, or supplies to monitor operating profit."
          emptyAction={
            <Button
              size="sm"
              onClick={() => {
                setEditingExpense(null)
                setFormOpen(true)
              }}
            >
              Add Expense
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
        <ExpenseFormDialog
          key={editingExpense?.id ?? 'new-expense'}
          expense={editingExpense}
          onClose={() => {
            setFormOpen(false)
            setEditingExpense(null)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Expense"
        description={`Delete "${deleteTarget?.description ?? ''}" (${deleteTarget ? formatINR(deleteTarget.amount) : ''})? This action is audit-logged.`}
        confirmLabel="Delete"
        destructive
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}

const expenseSchema = z.object({
  category: z.string().min(1, 'Category is required'),
  description: z.string().trim().min(1, 'Description is required').max(255),
  amount: z.string().refine((v) => Number(v) > 0, { message: 'Amount must exceed zero' }),
  payment_method: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
  expense_date: z.string().min(1, 'Expense date is required'),
})

type ExpenseFormValues = z.infer<typeof expenseSchema>

function ExpenseFormDialog({
  expense,
  onClose,
}: {
  expense?: Expense | null
  onClose: () => void
}) {
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [todayIso] = useState(() => new Date().toISOString().slice(0, 10))

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: expense
      ? {
          category: expense.category,
          description: expense.description,
          amount: expense.amount,
          payment_method: expense.payment_method,
          expense_date: expense.expense_date,
        }
      : {
          category: 'RENT',
          description: '',
          amount: '',
          payment_method: 'UPI',
          expense_date: todayIso,
        },
  })

  const mutation = useMutation({
    mutationFn: (values: ExpenseFormValues) => {
      const payload = {
        category: values.category as ExpenseCategory,
        description: values.description.trim(),
        amount: Number(values.amount).toFixed(2),
        payment_method: values.payment_method as PaymentMethod,
        expense_date: values.expense_date,
        receipt_attachment: receiptFile,
      }
      return expense ? updateExpense(expense.id, payload) : createExpense(payload)
    },
    onSuccess: () => {
      notify({
        variant: 'success',
        title: expense ? 'Expense updated' : 'Expense added',
      })
      void queryClient.invalidateQueries({ queryKey: ['expenses'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to save expense',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 id="expense-modal-title" className="text-base font-semibold">
            {expense ? 'Edit Expense' : 'Add Expense'}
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
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField htmlFor="exp-cat" label="Category" required error={errors.category?.message}>
              <select
                id="exp-cat"
                className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
                {...register('category')}
              >
                {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              htmlFor="exp-date"
              label="Expense Date"
              required
              error={errors.expense_date?.message}
            >
              <Input id="exp-date" type="date" {...register('expense_date')} />
            </FormField>

            <FormField htmlFor="exp-amt" label="Amount (INR)" required error={errors.amount?.message}>
              <Input id="exp-amt" type="number" step="0.01" min="0.01" {...register('amount')} />
            </FormField>

            <FormField
              htmlFor="exp-method"
              label="Payment Method"
              required
              error={errors.payment_method?.message}
            >
              <select
                id="exp-method"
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
            htmlFor="exp-desc"
            label="Description"
            required
            error={errors.description?.message}
          >
            <Input
              id="exp-desc"
              placeholder="Monthly storefront rent / Electricity bill"
              {...register('description')}
            />
          </FormField>

          <FormField
            htmlFor="exp-receipt"
            label="Receipt Attachment (Optional)"
            hint="PDF, PNG, or JPG up to 5 MB"
          >
            <Input
              id="exp-receipt"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
            />
          </FormField>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving...' : expense ? 'Save Changes' : 'Add Expense'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
