import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Edit2, FolderTree, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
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
import { useAuth } from '@/hooks/useAuth'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { ApiError } from '@/services/apiClient'
import {
  createCategory,
  deleteCategory,
  fetchCategories,
  updateCategory,
} from '@/services/catalogService'
import type { Category } from '@/types/catalog'

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(120),
  description: z.string().optional(),
  is_active: z.boolean(),
})

type CategoryFormValues = z.infer<typeof categorySchema>

export function CategoriesPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null)

  const { hasPermission } = useAuth()
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const canManage = hasPermission('manage_products')

  const categoriesQuery = useQuery({
    queryKey: ['categories', page, search, activeFilter],
    queryFn: () =>
      fetchCategories({
        page,
        search: search || undefined,
        is_active: activeFilter || undefined,
      }),
  })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: '', description: '', is_active: true },
  })

  useEffect(() => {
    if (!formOpen) return
    if (editingCategory) {
      reset({
        name: editingCategory.name,
        description: editingCategory.description,
        is_active: editingCategory.is_active,
      })
    } else {
      reset({ name: '', description: '', is_active: true })
    }
  }, [formOpen, editingCategory, reset])

  const saveMutation = useMutation({
    mutationFn: (values: CategoryFormValues) =>
      editingCategory
        ? updateCategory(editingCategory.id, values)
        : createCategory(values),
    onSuccess: () => {
      notify({
        variant: 'success',
        title: editingCategory ? 'Category updated' : 'Category created',
      })
      setFormOpen(false)
      setEditingCategory(null)
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to save category',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteCategory(id),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Category deleted' })
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Cannot delete category',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setDeleteTarget(null)
    },
  })

  const rows = categoriesQuery.data?.results ?? []
  const totalCount = categoriesQuery.data?.count ?? 0
  const activeCount = rows.filter((c) => c.is_active).length

  const columns: DataTableColumn<Category>[] = [
    {
      key: 'name',
      header: 'Category Name',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.name}</p>
          {row.description && (
            <p className="max-w-md truncate text-xs text-muted-foreground">{row.description}</p>
          )}
        </div>
      ),
    },
    {
      key: 'product_count',
      header: 'Products',
      align: 'right',
      render: (row) => <span className="font-medium">{row.product_count}</span>,
    },
    {
      key: 'is_active',
      header: 'Status',
      render: (row) => <StatusBadge status={row.is_active ? 'ACTIVE' : 'SUSPENDED'} label={row.is_active ? 'Active' : 'Inactive'} />,
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (row: Category) => (
              <div className="flex justify-end gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingCategory(row)
                    setFormOpen(true)
                  }}
                >
                  <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(row)}
                  aria-label={`Delete ${row.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ]

  const errorMessage =
    categoriesQuery.error instanceof ApiError
      ? categoriesQuery.error.message
      : categoriesQuery.error instanceof Error
        ? categoriesQuery.error.message
        : null

  return (
    <ManagementPageLayout
      title="Categories"
      subtitle="Organize your product catalog by business-scoped categories."
      actions={
        canManage ? (
          <Button
            type="button"
            onClick={() => {
              setEditingCategory(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Category
          </Button>
        ) : undefined
      }
      summaryStrip={
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard
            label="Total Categories"
            value={totalCount}
            icon={FolderTree}
            loading={categoriesQuery.isLoading}
          />
          <StatCard
            label="Active on Page"
            value={activeCount}
            icon={FolderTree}
            tone="success"
            loading={categoriesQuery.isLoading}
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
          searchPlaceholder="Search categories..."
          hasActiveFilters={Boolean(search || activeFilter)}
          onResetFilters={() => {
            setSearch('')
            setActiveFilter('')
            setPage(1)
          }}
        >
          <select
            aria-label="Filter by status"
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
        isLoading={categoriesQuery.isLoading}
        error={errorMessage}
        onRetry={() => void categoriesQuery.refetch()}
        emptyTitle="No categories found"
        emptyDescription="Create categories to structure your product catalog."
        emptyAction={
          canManage ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditingCategory(null)
                setFormOpen(true)
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Category
            </Button>
          ) : undefined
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

      {/* Add/Edit Category Dialog */}
      {formOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setFormOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="category-dialog-title" className="text-base font-semibold">
                {editingCategory ? 'Edit Category' : 'Add Category'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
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
              <FormField htmlFor="cat-name" label="Category Name" required error={errors.name?.message}>
                <Input id="cat-name" placeholder="Electronics" {...register('name')} />
              </FormField>

              <FormField htmlFor="cat-desc" label="Description" error={errors.description?.message}>
                <textarea
                  id="cat-desc"
                  rows={3}
                  className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Optional category notes"
                  {...register('description')}
                />
              </FormField>

              <div className="flex items-center gap-2">
                <input
                  id="cat-active"
                  type="checkbox"
                  className="h-4 w-4 rounded border-input accent-primary"
                  {...register('is_active')}
                />
                <label htmlFor="cat-active" className="text-sm text-foreground">
                  Category is active
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? 'Saving...' : editingCategory ? 'Save Changes' : 'Create Category'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Category"
        description={`Delete "${deleteTarget?.name}"? Categories with linked products cannot be deleted.`}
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
