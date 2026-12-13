import { useQuery } from '@tanstack/react-query'
import { Package, X } from 'lucide-react'

import { StatusBadge } from '@/components/shared/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { fetchStockMovements } from '@/services/catalogService'
import type { Product } from '@/types/catalog'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

interface ProductDetailDialogProps {
  product: Product | null
  onClose: () => void
  onEdit?: (product: Product) => void
}

export function ProductDetailDialog({
  product,
  onClose,
  onEdit,
}: ProductDetailDialogProps) {
  const { hasPermission } = useAuth()
  const canViewMovements = hasPermission('manage_inventory')
  const canManage = hasPermission('manage_products')

  const movementsQuery = useQuery({
    queryKey: ['inventory', 'movements', 'product', product?.id],
    queryFn: () => fetchStockMovements({ product: product!.id }),
    enabled: Boolean(product && canViewMovements),
  })

  if (!product) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-4">
            {product.image ? (
              <img
                src={product.image}
                alt={product.name}
                className="h-16 w-16 rounded-[8px] border border-border object-cover"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-[8px] border border-border bg-muted/40 text-muted-foreground">
                <Package className="h-7 w-7" aria-hidden="true" />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="product-detail-title" className="text-lg font-semibold">
                  {product.name}
                </h2>
                <StatusBadge status={product.stock_status} />
                <Badge variant={product.is_active ? 'success' : 'outline'}>
                  {product.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                SKU: <span className="font-mono">{product.sku}</span>
                {product.barcode ? ` • Barcode: ${product.barcode}` : ''} • Category:{' '}
                {product.category_name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-[8px] border border-border p-3">
            <p className="text-xs text-muted-foreground">Selling Price</p>
            <p className="mt-1 text-base font-semibold tabular-nums">
              {formatINR(product.selling_price)}
            </p>
          </div>

          {product.purchase_price !== undefined && (
            <div className="rounded-[8px] border border-border p-3">
              <p className="text-xs text-muted-foreground">Purchase / Avg Cost</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                {formatINR(product.purchase_price)}
                {product.average_unit_cost && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Avg: {formatINR(product.average_unit_cost)}
                  </span>
                )}
              </p>
            </div>
          )}

          <div className="rounded-[8px] border border-border p-3">
            <p className="text-xs text-muted-foreground">Stock On Hand</p>
            <p className="mt-1 text-base font-semibold tabular-nums">
              {product.available_quantity} units
              <span className="block text-xs font-normal text-muted-foreground">
                Min threshold: {product.minimum_stock} • Tax: {product.tax_rate}%
              </span>
            </p>
          </div>
        </div>

        {product.description && (
          <div className="mt-4 rounded-[8px] border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
            {product.description}
          </div>
        )}

        {canViewMovements && (
          <div className="mt-5 space-y-2 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">Recent Stock Movements</h3>
            {movementsQuery.isLoading ? (
              <div className="h-20 animate-pulse rounded bg-muted" />
            ) : (movementsQuery.data?.results.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">No stock movements recorded yet.</p>
            ) : (
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {movementsQuery.data?.results.slice(0, 6).map((mov) => (
                  <li
                    key={mov.id}
                    className="flex items-center justify-between rounded-[8px] border border-border px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium">
                        {mov.movement_type} •{' '}
                        <span
                          className={
                            mov.quantity_change > 0 ? 'text-success' : 'text-destructive'
                          }
                        >
                          {mov.quantity_change > 0
                            ? `+${mov.quantity_change}`
                            : mov.quantity_change}
                        </span>{' '}
                        ({mov.previous_quantity} → {mov.new_quantity})
                      </p>
                      <p className="text-muted-foreground">{mov.reason}</p>
                    </div>
                    <span className="tabular-nums text-muted-foreground">
                      {formatDateTimeIST(mov.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {canManage && onEdit && (
            <Button
              type="button"
              onClick={() => {
                onClose()
                onEdit(product)
              }}
            >
              Edit Product
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
