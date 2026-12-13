import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { FormField } from '@/components/shared/FormField'
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { fetchProducts } from '@/services/catalogService'
import { createPurchaseOrder, fetchSuppliers } from '@/services/procurementService'
import { formatINR } from '@/utils/formatters'

interface LineDraft {
  key: string
  productId: string
  orderedQuantity: string
  unitCost: string
  taxRate: string
}

export function PurchaseCreatePage() {
  const [searchParams] = useSearchParams()
  const preselectedSupplier = searchParams.get('supplier') || ''

  const [supplierId, setSupplierId] = useState(preselectedSupplier)
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('')
  const [expectedDate, setExpectedDate] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([
    {
      key: 'line-1',
      productId: '',
      orderedQuantity: '1',
      unitCost: '0.00',
      taxRate: '0.00',
    },
  ])

  const navigate = useNavigate()
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', 'active'],
    queryFn: () => fetchSuppliers({ is_active: 'true', page: 1 }),
  })

  const productsQuery = useQuery({
    queryKey: ['products', 'active-for-po'],
    queryFn: () => fetchProducts({ is_active: 'true', page: 1 }),
  })

  const suppliers = suppliersQuery.data?.results ?? []
  const products = productsQuery.data?.results ?? []

  const createMutation = useMutation({
    mutationFn: (targetStatus: 'DRAFT' | 'ORDERED') => {
      if (!supplierId) {
        throw new Error('Select an active supplier.')
      }
      const validLines = lines.filter((l) => l.productId)
      if (validLines.length === 0) {
        throw new Error('Add at least one product line item.')
      }
      return createPurchaseOrder({
        supplier: Number(supplierId),
        status: targetStatus,
        supplier_invoice_number: supplierInvoiceNumber.trim(),
        expected_date: expectedDate || null,
        notes: notes.trim(),
        items: validLines.map((l) => ({
          product: Number(l.productId),
          ordered_quantity: Number(l.orderedQuantity),
          unit_cost: Number(l.unitCost).toFixed(4),
          tax_rate: Number(l.taxRate).toFixed(2),
        })),
      })
    },
    onSuccess: (created) => {
      notify({
        variant: 'success',
        title: `Purchase order ${created.purchase_number} created`,
      })
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      navigate(`/purchases/${created.id}`, { replace: true })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to create purchase order',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const handleProductSelect = (key: string, productIdStr: string) => {
    const matched = products.find((p) => p.id === Number(productIdStr))
    setLines((prev) =>
      prev.map((l) =>
        l.key === key
          ? {
              ...l,
              productId: productIdStr,
              unitCost: matched?.purchase_price ?? l.unitCost,
              taxRate: matched?.tax_rate ?? l.taxRate,
            }
          : l,
      ),
    )
  }

  const updateLine = (key: string, field: keyof LineDraft, value: string) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, [field]: value } : l)))
  }

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length + 1}`,
        productId: '',
        orderedQuantity: '1',
        unitCost: '0.00',
        taxRate: '0.00',
      },
    ])
  }

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev))
  }

  // Live preview totals (backend recalculates authoritatively on submit)
  let previewSubtotal = 0
  let previewTax = 0
  for (const line of lines) {
    if (!line.productId) continue
    const qty = Math.max(0, Number(line.orderedQuantity) || 0)
    const cost = Math.max(0, Number(line.unitCost) || 0)
    const rate = Math.max(0, Number(line.taxRate) || 0)
    const sub = qty * cost
    const tax = (sub * rate) / 100
    previewSubtotal += sub
    previewTax += tax
  }
  const previewTotal = previewSubtotal + previewTax

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Purchase Order"
        subtitle="Creating a purchase order records the commitment without adding stock until goods are received."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/purchases">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Purchases
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Order Details</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField htmlFor="po-supplier" label="Supplier" required>
                <select
                  id="po-supplier"
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="flex h-10 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="">Select active supplier...</option>
                  {suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name} {sup.company_name ? `(${sup.company_name})` : ''}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField htmlFor="po-expected" label="Expected Delivery Date">
                <Input
                  id="po-expected"
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                />
              </FormField>

              <FormField htmlFor="po-inv" label="Supplier Invoice / Ref (Optional)">
                <Input
                  id="po-inv"
                  placeholder="SUP-INV-2026-01"
                  value={supplierInvoiceNumber}
                  onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                />
              </FormField>

              <FormField htmlFor="po-notes" label="Notes">
                <Input
                  id="po-notes"
                  placeholder="Delivery instructions or payment terms"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle>Order Line Items</CardTitle>
              <Button type="button" variant="outline" size="sm" onClick={addLine}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Product
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {lines.map((line, index) => {
                const sub =
                  (Number(line.orderedQuantity) || 0) * (Number(line.unitCost) || 0)
                const tax = (sub * (Number(line.taxRate) || 0)) / 100
                const lineTotal = sub + tax
                return (
                  <div
                    key={line.key}
                    className="grid items-end gap-3 rounded-[8px] border border-border p-3 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-5">
                      <FormField htmlFor={`prod-${line.key}`} label={`Product #${index + 1}`} required>
                        <select
                          id={`prod-${line.key}`}
                          value={line.productId}
                          onChange={(e) => handleProductSelect(line.key, e.target.value)}
                          className="flex h-10 w-full rounded-[8px] border border-input bg-card px-2.5 text-sm text-foreground"
                        >
                          <option value="">Select product...</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sku})
                            </option>
                          ))}
                        </select>
                      </FormField>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`qty-${line.key}`} label="Qty" required>
                        <Input
                          id={`qty-${line.key}`}
                          type="number"
                          min="1"
                          step="1"
                          value={line.orderedQuantity}
                          onChange={(e) => updateLine(line.key, 'orderedQuantity', e.target.value)}
                        />
                      </FormField>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`cost-${line.key}`} label="Unit Cost" required>
                        <Input
                          id={`cost-${line.key}`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unitCost}
                          onChange={(e) => updateLine(line.key, 'unitCost', e.target.value)}
                        />
                      </FormField>
                    </div>

                    <div className="sm:col-span-2">
                      <FormField htmlFor={`tax-${line.key}`} label="Tax %">
                        <Input
                          id={`tax-${line.key}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={line.taxRate}
                          onChange={(e) => updateLine(line.key, 'taxRate', e.target.value)}
                        />
                      </FormField>
                    </div>

                    <div className="flex items-center justify-between gap-2 sm:col-span-1 sm:justify-end">
                      <span className="text-xs font-semibold tabular-nums sm:hidden">
                        {formatINR(lineTotal)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeLine(line.key)}
                        disabled={lines.length <= 1}
                        aria-label="Remove product line"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </div>

        <div>
          <Card className="sticky top-20">
            <CardHeader className="pb-3">
              <CardTitle>Order Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium tabular-nums">{formatINR(previewSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Estimated Tax</span>
                <span className="font-medium tabular-nums">{formatINR(previewTax)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-3 text-base font-bold">
                <span>Grand Total</span>
                <span className="tabular-nums">{formatINR(previewTotal)}</span>
              </div>

              <div className="space-y-2 pt-2">
                <Button
                  type="button"
                  className="w-full"
                  disabled={createMutation.isPending}
                  onClick={() => createMutation.mutate('ORDERED')}
                >
                  {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create &amp; Confirm Order
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={createMutation.isPending}
                  onClick={() => createMutation.mutate('DRAFT')}
                >
                  Save as Draft
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
