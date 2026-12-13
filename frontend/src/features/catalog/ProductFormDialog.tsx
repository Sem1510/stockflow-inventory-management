import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Loader2, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/hooks/useAuth'
import { createProduct, updateProduct } from '@/services/catalogService'
import type { Category, Product } from '@/types/catalog'

const productSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(200),
  category: z.string().min(1, 'Category is required'),
  sku: z.string().trim().min(1, 'SKU is required').max(64),
  barcode: z.string().trim().max(64).optional(),
  description: z.string().optional(),
  purchase_price: z.string().refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, {
    message: 'Purchase price must be 0 or greater',
  }),
  selling_price: z.string().refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, {
    message: 'Selling price must be 0 or greater',
  }),
  tax_rate: z.string().refine(
    (v) => !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100,
    { message: 'Tax rate must be between 0 and 100' },
  ),
  opening_stock: z
    .string()
    .refine((v) => Number.isInteger(Number(v)) && Number(v) >= 0, {
      message: 'Opening stock must be a whole number >= 0',
    }),
  minimum_stock: z
    .string()
    .refine((v) => Number.isInteger(Number(v)) && Number(v) >= 0, {
      message: 'Minimum stock must be a whole number >= 0',
    }),
  is_active: z.boolean(),
})

type ProductFormValues = z.infer<typeof productSchema>

interface ProductFormDialogProps {
  open: boolean
  product: Product | null
  categories: Category[]
  onClose: () => void
}

export function ProductFormDialog({
  open,
  product,
  categories,
  onClose,
}: ProductFormDialogProps) {
  if (!open) return null
  return (
    <ProductFormDialogInner
      key={product ? `edit-${product.id}` : 'create-product'}
      product={product}
      categories={categories}
      onClose={onClose}
    />
  )
}

function ProductFormDialogInner({
  product,
  categories,
  onClose,
}: Omit<ProductFormDialogProps, 'open'>) {
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(product?.image ?? null)

  const { hasPermission } = useAuth()
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const canViewCosts = hasPermission('view_cost_prices')

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: product
      ? {
          name: product.name,
          category: String(product.category),
          sku: product.sku,
          barcode: product.barcode ?? '',
          description: product.description ?? '',
          purchase_price: product.purchase_price ?? '0.00',
          selling_price: product.selling_price,
          tax_rate: product.tax_rate,
          opening_stock: '0',
          minimum_stock: String(product.minimum_stock),
          is_active: product.is_active,
        }
      : {
          name: '',
          category: categories[0] ? String(categories[0].id) : '',
          sku: '',
          barcode: '',
          description: '',
          purchase_price: '0.00',
          selling_price: '0.00',
          tax_rate: '0.00',
          opening_stock: '0',
          minimum_stock: '10',
          is_active: true,
        },
  })

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  const saveMutation = useMutation({
    mutationFn: (values: ProductFormValues) => {
      const formData = new FormData()
      formData.append('name', values.name.trim())
      formData.append('category', values.category)
      formData.append('sku', values.sku.trim())
      formData.append('barcode', values.barcode?.trim() ?? '')
      formData.append('description', values.description?.trim() ?? '')
      if (canViewCosts) {
        formData.append('purchase_price', Number(values.purchase_price).toFixed(2))
      }
      formData.append('selling_price', Number(values.selling_price).toFixed(2))
      formData.append('tax_rate', Number(values.tax_rate).toFixed(2))
      formData.append('minimum_stock', String(Number(values.minimum_stock)))
      formData.append('is_active', values.is_active ? 'true' : 'false')
      if (!product) {
        formData.append('opening_stock', String(Number(values.opening_stock)))
      }
      if (imageFile) {
        formData.append('image', imageFile)
      }
      return product ? updateProduct(product.id, formData) : createProduct(formData)
    },
    onSuccess: () => {
      notify({
        variant: 'success',
        title: product ? 'Product updated' : 'Product created',
      })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to save product',
        description: err instanceof Error ? err.message : 'Validation failed',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 id="product-form-title" className="text-lg font-semibold">
              {product ? `Edit Product — ${product.sku}` : 'Add New Product'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {product
                ? 'Update catalog pricing, details, and image. Stock changes must use Stock Management.'
                : 'Product creation and opening stock are recorded atomically in the ledger.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product dialog"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
          className="space-y-6"
          noValidate
        >
          {/* Section 1: Basic Information */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              1. Basic Information
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                htmlFor="prod-name"
                label="Product Name"
                required
                error={errors.name?.message}
              >
                <Input id="prod-name" placeholder="Wireless Optical Mouse" {...register('name')} />
              </FormField>

              <FormField
                htmlFor="prod-category"
                label="Category"
                required
                error={errors.category?.message}
              >
                <select
                  id="prod-category"
                  className="flex h-10 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  {...register('category')}
                >
                  <option value="">Select category...</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField htmlFor="prod-sku" label="Unique SKU" required error={errors.sku?.message}>
                <Input id="prod-sku" placeholder="SKU-1001" {...register('sku')} />
              </FormField>

              <FormField
                htmlFor="prod-barcode"
                label="Barcode"
                hint="Optional; must be unique when supplied"
                error={errors.barcode?.message}
              >
                <Input id="prod-barcode" placeholder="8901234567890" {...register('barcode')} />
              </FormField>
            </div>

            <FormField htmlFor="prod-desc" label="Description" error={errors.description?.message}>
              <textarea
                id="prod-desc"
                rows={2}
                placeholder="Optional product specifications or packaging details"
                className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                {...register('description')}
              />
            </FormField>
          </section>

          {/* Section 2: Pricing */}
          <section className="space-y-3 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              2. Pricing &amp; Tax (INR)
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {canViewCosts && (
                <FormField
                  htmlFor="prod-purchase-price"
                  label="Purchase Price (₹)"
                  required
                  error={errors.purchase_price?.message}
                >
                  <Input
                    id="prod-purchase-price"
                    type="number"
                    step="0.01"
                    min="0"
                    {...register('purchase_price')}
                  />
                </FormField>
              )}

              <FormField
                htmlFor="prod-selling-price"
                label="Selling Price (₹)"
                required
                error={errors.selling_price?.message}
              >
                <Input
                  id="prod-selling-price"
                  type="number"
                  step="0.01"
                  min="0"
                  {...register('selling_price')}
                />
              </FormField>

              <FormField
                htmlFor="prod-tax-rate"
                label="Tax Rate (%)"
                required
                error={errors.tax_rate?.message}
              >
                <Input
                  id="prod-tax-rate"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  {...register('tax_rate')}
                />
              </FormField>
            </div>
          </section>

          {/* Section 3: Stock Settings */}
          <section className="space-y-3 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              3. Stock Settings
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {!product ? (
                <FormField
                  htmlFor="prod-opening-stock"
                  label="Opening Stock (Units)"
                  hint="Creates an OPENING_STOCK ledger entry"
                  error={errors.opening_stock?.message}
                >
                  <Input
                    id="prod-opening-stock"
                    type="number"
                    step="1"
                    min="0"
                    {...register('opening_stock')}
                  />
                </FormField>
              ) : (
                <FormField
                  htmlFor="prod-current-stock"
                  label="Current Stock (Locked)"
                  hint="Edit stock via Stock Management adjustments"
                >
                  <Input
                    id="prod-current-stock"
                    value={`${product.available_quantity} units`}
                    disabled
                  />
                </FormField>
              )}

              <FormField
                htmlFor="prod-min-stock"
                label="Minimum Stock Level"
                required
                error={errors.minimum_stock?.message}
              >
                <Input
                  id="prod-min-stock"
                  type="number"
                  step="1"
                  min="0"
                  {...register('minimum_stock')}
                />
              </FormField>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                id="prod-active"
                type="checkbox"
                className="h-4 w-4 rounded border-input accent-primary"
                {...register('is_active')}
              />
              <label htmlFor="prod-active" className="text-sm text-foreground">
                Product is active and available for transactions
              </label>
            </div>
          </section>

          {/* Section 4: Product Image */}
          <section className="space-y-3 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              4. Product Image
            </h3>
            <div className="flex flex-wrap items-center gap-4">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Product preview"
                  className="h-20 w-20 rounded-[8px] border border-border object-cover"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-[8px] border border-dashed border-border bg-muted/40 text-muted-foreground">
                  <ImagePlus className="h-6 w-6" aria-hidden="true" />
                </div>
              )}

              <div className="space-y-2">
                <input
                  id="prod-image"
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  aria-label="Upload product image"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null
                    setImageFile(file)
                    if (file) {
                      setPreviewUrl(URL.createObjectURL(file))
                    }
                  }}
                  className="block text-xs text-muted-foreground file:mr-3 file:rounded-[8px] file:border file:border-border file:bg-card file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-muted"
                />
                {imageFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageFile(null)
                      setPreviewUrl(product?.image ?? null)
                    }}
                    className="inline-flex items-center gap-1 text-xs text-destructive hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove selected image
                  </button>
                )}
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {product ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
