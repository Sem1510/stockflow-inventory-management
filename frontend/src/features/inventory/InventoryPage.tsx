import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  IndianRupee,
  PackageCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { useState } from 'react'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { FilterBar } from '@/components/shared/FilterBar'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { StockAdjustmentDialog } from '@/features/inventory/StockAdjustmentDialog'
import { useAuth } from '@/hooks/useAuth'
import { ManagementPageLayout } from '@/layouts/ManagementPageLayout'
import { ApiError } from '@/services/apiClient'
import {
  fetchInventoryList,
  fetchInventoryValuation,
  fetchStockMovements,
} from '@/services/catalogService'
import type { InventoryRecord, StockMovementRecord } from '@/types/catalog'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

const MOVEMENT_TYPE_OPTIONS = [
  'OPENING_STOCK',
  'PURCHASE_RECEIVED',
  'SALE',
  'SALE_RETURN',
  'PURCHASE_RETURN',
  'MANUAL_INCREASE',
  'MANUAL_DECREASE',
  'DAMAGE',
  'LOSS',
] as const

export function InventoryPage() {
  const [activeTab, setActiveTab] = useState<'inventory' | 'movements'>('inventory')
  const [invPage, setInvPage] = useState(1)
  const [invSearch, setInvSearch] = useState('')
  const [stockFilter, setStockFilter] = useState('')

  const [movPage, setMovPage] = useState(1)
  const [movSearch, setMovSearch] = useState('')
  const [movTypeFilter, setMovTypeFilter] = useState('')

  const [adjustOpen, setAdjustOpen] = useState(false)
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null)

  const { hasPermission } = useAuth()
  const canManageInventory = hasPermission('manage_inventory')

  const valuationQuery = useQuery({
    queryKey: ['inventory', 'valuation'],
    queryFn: fetchInventoryValuation,
    enabled: canManageInventory,
  })

  const inventoryQuery = useQuery({
    queryKey: ['inventory', 'list', invPage, invSearch, stockFilter],
    queryFn: () =>
      fetchInventoryList({
        page: invPage,
        search: invSearch || undefined,
        stock_status: stockFilter || undefined,
      }),
  })

  const movementsQuery = useQuery({
    queryKey: ['inventory', 'movements', movPage, movSearch, movTypeFilter],
    queryFn: () =>
      fetchStockMovements({
        page: movPage,
        search: movSearch || undefined,
        movement_type: movTypeFilter || undefined,
      }),
    enabled: canManageInventory,
  })

  const valuation = valuationQuery.data
  const invRows = inventoryQuery.data?.results ?? []
  const invCount = inventoryQuery.data?.count ?? 0
  const movRows = movementsQuery.data?.results ?? []
  const movCount = movementsQuery.data?.count ?? 0

  const inventoryColumns: DataTableColumn<InventoryRecord>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.product_name}</p>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono">{row.sku}</span> • {row.category_name}
          </p>
        </div>
      ),
    },
    {
      key: 'available_quantity',
      header: 'Available Qty',
      align: 'right',
      render: (row) => <span className="font-semibold">{row.available_quantity}</span>,
    },
    {
      key: 'minimum_stock',
      header: 'Min Stock',
      align: 'right',
      render: (row) => <span className="text-muted-foreground">{row.minimum_stock}</span>,
    },
    ...(canManageInventory
      ? [
          {
            key: 'average_unit_cost',
            header: 'Avg Unit Cost',
            align: 'right' as const,
            render: (row: InventoryRecord) => (
              <span className="text-muted-foreground">
                {formatINR(row.average_unit_cost ?? '0.0000')}
              </span>
            ),
          },
          {
            key: 'stock_valuation',
            header: 'Valuation',
            align: 'right' as const,
            render: (row: InventoryRecord) => (
              <span className="font-semibold">
                {formatINR(row.stock_valuation ?? '0.00')}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.stock_status} />,
    },
    ...(canManageInventory
      ? [
          {
            key: 'actions',
            header: 'Action',
            align: 'right' as const,
            render: (row: InventoryRecord) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedProductId(row.product_id)
                  setAdjustOpen(true)
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Adjust
              </Button>
            ),
          },
        ]
      : []),
  ]

  const movementColumns: DataTableColumn<StockMovementRecord>[] = [
    {
      key: 'created_at',
      header: 'Timestamp (IST)',
      render: (row) => (
        <span className="tabular-nums text-xs text-muted-foreground">
          {formatDateTimeIST(row.created_at)}
        </span>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.product_name}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.sku}</p>
        </div>
      ),
    },
    {
      key: 'movement_type',
      header: 'Movement Type',
      render: (row) => <Badge variant="outline">{row.movement_type}</Badge>,
    },
    {
      key: 'quantity_change',
      header: 'Change',
      align: 'right',
      render: (row) => (
        <span
          className={
            row.quantity_change > 0
              ? 'font-semibold text-success'
              : 'font-semibold text-destructive'
          }
        >
          {row.quantity_change > 0 ? `+${row.quantity_change}` : row.quantity_change}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'Prev → New',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-xs text-muted-foreground">
          {row.previous_quantity} → <strong className="text-foreground">{row.new_quantity}</strong>
        </span>
      ),
    },
    {
      key: 'unit_cost',
      header: 'Unit Cost',
      align: 'right',
      render: (row) => <span className="text-xs text-muted-foreground">{formatINR(row.unit_cost)}</span>,
    },
    {
      key: 'reason',
      header: 'Reason / By',
      render: (row) => (
        <div className="max-w-xs">
          <p className="truncate text-xs text-foreground">{row.reason || '—'}</p>
          <p className="text-[11px] text-muted-foreground">{row.employee_name}</p>
        </div>
      ),
    },
  ]

  const invError =
    inventoryQuery.error instanceof ApiError
      ? inventoryQuery.error.message
      : inventoryQuery.error instanceof Error
        ? inventoryQuery.error.message
        : null

  const movError =
    movementsQuery.error instanceof ApiError
      ? movementsQuery.error.message
      : movementsQuery.error instanceof Error
        ? movementsQuery.error.message
        : null

  return (
    <ManagementPageLayout
      title="Stock Management"
      subtitle="Real-time inventory levels, weighted-average valuation, adjustments, and movement ledger."
      actions={
        canManageInventory ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setSelectedProductId(null)
              setAdjustOpen(true)
            }}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Adjust Stock
          </Button>
        ) : undefined
      }
      summaryStrip={
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard
            label="Total Units"
            value={valuation ? valuation.total_inventory_units : '—'}
            icon={Boxes}
            loading={valuationQuery.isLoading}
          />
          <StatCard
            label="Total Valuation"
            value={valuation ? formatINR(valuation.total_stock_valuation) : '—'}
            icon={IndianRupee}
            tone="default"
            loading={valuationQuery.isLoading}
          />
          <StatCard
            label="In-Stock"
            value={valuation ? valuation.in_stock_products : '—'}
            icon={PackageCheck}
            tone="success"
            loading={valuationQuery.isLoading}
          />
          <StatCard
            label="Low-Stock"
            value={valuation ? valuation.low_stock_products : '—'}
            icon={AlertTriangle}
            tone="warning"
            loading={valuationQuery.isLoading}
          />
          <StatCard
            label="Out-of-Stock"
            value={valuation ? valuation.out_of_stock_products : '—'}
            icon={AlertTriangle}
            tone="error"
            loading={valuationQuery.isLoading}
          />
        </div>
      }
      filters={
        <div className="space-y-4">
          {/* Tab Switcher */}
          <div className="flex items-center gap-2 border-b border-border pb-2">
            <Button
              type="button"
              variant={activeTab === 'inventory' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setActiveTab('inventory')}
            >
              <Boxes className="h-4 w-4" aria-hidden="true" />
              Inventory Levels
            </Button>
            {canManageInventory && (
              <Button
                type="button"
                variant={activeTab === 'movements' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setActiveTab('movements')}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Movement History
              </Button>
            )}
          </div>

          {activeTab === 'inventory' ? (
            <FilterBar
              searchValue={invSearch}
              onSearchChange={(val) => {
                setInvSearch(val)
                setInvPage(1)
              }}
              searchPlaceholder="Search inventory by product, SKU, or barcode..."
              hasActiveFilters={Boolean(invSearch || stockFilter)}
              onResetFilters={() => {
                setInvSearch('')
                setStockFilter('')
                setInvPage(1)
              }}
            >
              <select
                aria-label="Filter inventory by stock status"
                value={stockFilter}
                onChange={(e) => {
                  setStockFilter(e.target.value)
                  setInvPage(1)
                }}
                className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
              >
                <option value="">All stock levels</option>
                <option value="in_stock">In Stock</option>
                <option value="low_stock">Low Stock</option>
                <option value="out_of_stock">Out of Stock</option>
              </select>
            </FilterBar>
          ) : (
            <FilterBar
              searchValue={movSearch}
              onSearchChange={(val) => {
                setMovSearch(val)
                setMovPage(1)
              }}
              searchPlaceholder="Search movements by SKU, product, or reason..."
              hasActiveFilters={Boolean(movSearch || movTypeFilter)}
              onResetFilters={() => {
                setMovSearch('')
                setMovTypeFilter('')
                setMovPage(1)
              }}
            >
              <select
                aria-label="Filter by movement type"
                value={movTypeFilter}
                onChange={(e) => {
                  setMovTypeFilter(e.target.value)
                  setMovPage(1)
                }}
                className="h-9 rounded-[8px] border border-border bg-card px-3 text-sm text-foreground"
              >
                <option value="">All movement types</option>
                {MOVEMENT_TYPE_OPTIONS.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt}
                  </option>
                ))}
              </select>
            </FilterBar>
          )}
        </div>
      }
    >
      {activeTab === 'inventory' ? (
        <DataTable
          columns={inventoryColumns}
          data={invRows}
          getRowKey={(row) => row.id}
          isLoading={inventoryQuery.isLoading}
          error={invError}
          onRetry={() => void inventoryQuery.refetch()}
          emptyTitle="No inventory records yet"
          emptyDescription="Create products with opening stock to populate your inventory ledger."
          footer={
            invCount > 0 ? (
              <Pagination
                page={invPage}
                pageSize={25}
                totalCount={invCount}
                onPageChange={setInvPage}
              />
            ) : undefined
          }
        />
      ) : (
        <DataTable
          columns={movementColumns}
          data={movRows}
          getRowKey={(row) => row.id}
          isLoading={movementsQuery.isLoading}
          error={movError}
          onRetry={() => void movementsQuery.refetch()}
          emptyTitle="No stock movements recorded yet"
          emptyDescription="Opening stock, receipts, sales, and manual adjustments will log here."
          footer={
            movCount > 0 ? (
              <Pagination
                page={movPage}
                pageSize={25}
                totalCount={movCount}
                onPageChange={setMovPage}
              />
            ) : undefined
          }
        />
      )}

      <StockAdjustmentDialog
        open={adjustOpen}
        inventories={invRows}
        preselectedProductId={selectedProductId}
        onClose={() => {
          setAdjustOpen(false)
          setSelectedProductId(null)
        }}
      />
    </ManagementPageLayout>
  )
}
