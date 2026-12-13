import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Barcode,
  Download,
  Edit2,
  Eye,
  Package,
  Plus,
  Power,
  Trash2,
  Upload,
} from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { useToast } from '@/components/shared/NotificationToast'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { BarcodeLabelDialog } from '@/features/catalog/BarcodeLabelDialog'
import { CsvImportDialog } from '@/features/catalog/CsvImportDialog'
import { ProductDetailDialog } from '@/features/catalog/ProductDetailDialog'
import { ProductFormDialog } from '@/features/catalog/ProductFormDialog'
import { useAuth } from '@/hooks/useAuth'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { ApiError } from '@/services/apiClient'
import {
  deleteProduct,
  fetchCategories,
  fetchInventoryValuation,
  fetchProducts,
  getProductsExportCsvUrl,
  toggleProductActive,
} from '@/services/catalogService'
import type { Product } from '@/types/catalog'
import { formatINR } from '@/utils/formatters'

export function ProductsPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [stockFilter, setStockFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [ordering, setOrdering] = useState('name')

  const [formOpen, setFormOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null)
  const [labelProduct, setLabelProduct] = useState<Product | null>(null)
  const [csvImportOpen, setCsvImportOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null)

  const { hasPermission } = useAuth()
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const canManage = hasPermission('manage_products')
  const canViewCosts = hasPermission('view_cost_prices')
  const canManageInventory = hasPermission('manage_inventory')

  const productsQuery = useQuery({
    queryKey: [
      'products',
      page,
      search,
      categoryFilter,
      stockFilter,
      activeFilter,
      ordering,
    ],
    queryFn: () =>
      fetchProducts({
        page,
        search: search || undefined,
        category: categoryFilter || undefined,
        stock_status: stockFilter || undefined,
        is_active: activeFilter || undefined,
        ordering,
      }),
  })

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'all'],
    queryFn: () => fetchCategories({ page: 1 }),
  })

  const valuationQuery = useQuery({
    queryKey: ['inventory', 'valuation'],
    queryFn: fetchInventoryValuation,
    enabled: canManageInventory,
  })

  const toggleMutation = useMutation({
    mutationFn: (id: number) => toggleProductActive(id),
    onSuccess: (updated) => {
      notify({
        variant: 'success',
        title: updated.is_active ? 'Product activated' : 'Product deactivated',
      })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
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
    mutationFn: (id: number) => deleteProduct(id),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Product deleted' })
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Cannot delete product',
        description: err instanceof Error ? err.message : 'Request failed',
      })
      setDeleteTarget(null)
    },
  })

  const products = productsQuery.data?.results ?? []
  const totalCount = productsQuery.data?.count ?? 0
  const categories = categoriesQuery.data?.results ?? []
  const valuation = valuationQuery.data

  const columns: DataTableColumn<Product>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div className="flex items-center gap-3">
          {row.image ? (
            <img
              src={row.image}
              alt={row.name}
              className="h-10 w-10 shrink-0 rounded-[8px] border border-border object-cover"
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-border bg-muted/40 text-muted-foreground">
              <Package className="h-4 w-4" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{row.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span className="font-mono">{row.sku}</span>
              {row.barcode ? ` • ${row.barcode}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => <span className="text-muted-foreground">{row.category_name}</span>,
    },
    ...(canViewCosts
      ? [
          {
            key: 'purchase_price',
            header: 'Purchase',
            align: 'right' as const,
            render: (row: Product) => (
              <span className="text-muted-foreground">
                {formatINR(row.purchase_price ?? '0.00')}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'selling_price',
      header: 'Selling Price',
      align: 'right',
      render: (row) => (
        <div>
          <span className="font-semibold text-foreground">{formatINR(row.selling_price)}</span>
          <span className="block text-[11px] text-muted-foreground">Tax {row.tax_rate}%</span>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Stock',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-2">
          <span className="font-medium tabular-nums">{row.available_quantity}</span>
          <StatusBadge status={row.stock_status} />
        </div>
      ),
    },
    {
      key: 'is_active',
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
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setViewingProduct(row)}
            aria-label={`View ${row.name}`}
          >
            <Eye className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setLabelProduct(row)}
            aria-label={`Print barcode label for ${row.name}`}
            title="Print Barcode / SKU Label"
          >
            <Barcode className="h-3.5 w-3.5" />
          </Button>
          {canManage && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingProduct(row)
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
                disabled={toggleMutation.isPending}
                aria-label={row.is_active ? `Deactivate ${row.name}` : `Activate ${row.name}`}
                title={row.is_active ? 'Deactivate' : 'Activate'}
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
            </>
          )}
        </div>
      ),
    },
  ]

  const errorMessage =
    productsQuery.error instanceof ApiError
      ? productsQuery.error.message
      : productsQuery.error instanceof Error
        ? productsQuery.error.message
        : null

  const exportUrl = getProductsExportCsvUrl({
    search: search || undefined,
    category: categoryFilter || undefined,
    stock_status: stockFilter || undefined,
    is_active: activeFilter || undefined,
    ordering,
  })

  return (
    <ManagementPageLayout
      title="Products"
      subtitle="Manage SKUs, barcodes, pricing, tax slabs, images, and stock thresholds."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={exportUrl} download="stockflow-products.csv">
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </a>
          </Button>
          {canManage && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCsvImportOpen(true)}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Import CSV
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingProduct(null)
                  setFormOpen(true)
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Product
              </Button>
            </>
          )}
        </div>
      }
      summaryStrip={
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Matching Products"
            value={totalCount}
            icon={Package}
            loading={productsQuery.isLoading}
          />
          <StatCard
            label="In Stock"
            value={valuation ? valuation.in_stock_products : '—'}
            icon={Package}
            tone="success"
            loading={canManageInventory && valuationQuery.isLoading}
          />
          <StatCard
            label="Low Stock"
            value={valuation ? valuation.low_stock_products : '—'}
            icon={AlertTriangle}
            tone="warning"
            loading={canManageInventory && valuationQuery.isLoading}
          />
          <StatCard
            label="Out of Stock"
            value={valuation ? valuation.out_of_stock_products : '—'}
            icon={AlertTriangle}
            tone="error"
            loading={canManageInventory && valuationQuery.isLoading}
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
          searchPlaceholder="Search name, SKU, or barcode..."
          hasActiveFilters={Boolean(
            search || categoryFilter || stockFilter || activeFilter || ordering !== 'name',
          )}
          onResetFilters={() => {
            setSearch('')
            setCategoryFilter('')
            setStockFilter('')
            setActiveFilter('')
            setOrdering('name')
            setPage(1)
          }}
        >
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by stock status"
            value={stockFilter}
            onChange={(e) => {
              setStockFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="">All stock levels</option>
            <option value="in_stock">In Stock</option>
            <option value="low_stock">Low Stock</option>
            <option value="out_of_stock">Out of Stock</option>
          </select>

          <select
            aria-label="Filter by active status"
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>

          <select
            aria-label="Sort products"
            value={ordering}
            onChange={(e) => {
              setOrdering(e.target.value)
              setPage(1)
            }}
            className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
          >
            <option value="name">Name (A–Z)</option>
            <option value="-name">Name (Z–A)</option>
            <option value="selling_price">Price (Low–High)</option>
            <option value="-selling_price">Price (High–Low)</option>
            <option value="available_quantity">Stock (Low–High)</option>
            <option value="-available_quantity">Stock (High–Low)</option>
            <option value="-created_at">Newest First</option>
          </select>
        </FilterBar>
      }
    >
      <DataTable
        compact
        columns={columns}
        data={products}
        getRowKey={(row) => row.id}
        isLoading={productsQuery.isLoading}
        error={errorMessage}
        onRetry={() => void productsQuery.refetch()}
        emptyTitle="No products found"
        emptyDescription="Add products individually or import a CSV catalog to start tracking inventory."
        emptyAction={
          canManage ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditingProduct(null)
                setFormOpen(true)
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Product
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

      <ProductFormDialog
        open={formOpen}
        product={editingProduct}
        categories={categories}
        onClose={() => {
          setFormOpen(false)
          setEditingProduct(null)
        }}
      />

      <ProductDetailDialog
        product={viewingProduct}
        onClose={() => setViewingProduct(null)}
        onEdit={(prod) => {
          setEditingProduct(prod)
          setFormOpen(true)
        }}
      />

      <CsvImportDialog open={csvImportOpen} onClose={() => setCsvImportOpen(false)} />

      <BarcodeLabelDialog product={labelProduct} onClose={() => setLabelProduct(null)} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Product"
        description={`Attempt to delete "${deleteTarget?.name}"? Products with historical stock or transactions cannot be deleted and must be deactivated instead.`}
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
