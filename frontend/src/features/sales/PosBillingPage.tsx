import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Barcode,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  LayoutGrid,
  List,
  Minus,
  Package,
  PauseCircle,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { useToast } from '@/components/shared/NotificationToast'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { CustomerFormDialog } from '@/features/customers/CustomerFormDialog'
import { CameraBarcodeDialog } from '@/features/sales/CameraBarcodeDialog'
import { InvoicePreviewModal } from '@/features/sales/InvoicePreviewModal'
import {
  fetchCategories,
  fetchProducts,
  lookupProductByBarcode,
} from '@/services/catalogService'
import { fetchCustomers } from '@/services/customerService'
import {
  checkoutSale,
  deleteHeldCart,
  downloadSaleInvoicePdf,
  fetchHeldCarts,
  holdPosCart,
  quoteSaleCart,
  resumeHeldCart,
} from '@/services/salesService'
import type { Product } from '@/types/catalog'
import type { Customer } from '@/types/customers'
import type { PaymentMethod } from '@/types/procurement'
import type {
  InvoicePdfLayout,
  PosPaymentMode,
  SaleDetail,
} from '@/types/sales'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

interface CartEntry {
  product: Product
  quantity: number
}

type UiPaymentTab = 'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'PARTIAL'

export function PosBillingPage() {
  const [search, setSearch] = useState('')
  const [barcodeInput, setBarcodeInput] = useState('')
  const [barcodeBusy, setBarcodeBusy] = useState(false)
  const [cameraScanOpen, setCameraScanOpen] = useState(false)
  const [heldCartsOpen, setHeldCartsOpen] = useState(false)
  const [holdDialogOpen, setHoldDialogOpen] = useState(false)
  const [holdLabelInput, setHoldLabelInput] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [mobileCartOpen, setMobileCartOpen] = useState(false)

  const [cart, setCart] = useState<CartEntry[]>([])
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null)
  const [quickAddOpen, setQuickAddOpen] = useState(false)

  const [discountInput, setDiscountInput] = useState('0')
  const [paymentTab, setPaymentTab] = useState<UiPaymentTab>('CASH')
  const [partialMethod, setPartialMethod] = useState<PaymentMethod>('CASH')
  const [partialAmountInput, setPartialAmountInput] = useState('')
  const [cashReceivedInput, setCashReceivedInput] = useState('')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [completedSale, setCompletedSale] = useState<SaleDetail | null>(null)
  const [previewLayout, setPreviewLayout] = useState<InvoicePdfLayout | null>(null)

  const searchRef = useRef<HTMLInputElement>(null)
  const barcodeRef = useRef<HTMLInputElement>(null)
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const productsQuery = useQuery({
    queryKey: ['products', 'pos', search, categoryId],
    queryFn: () =>
      fetchProducts({
        is_active: 'true',
        search: search || undefined,
        category: categoryId || undefined,
        ordering: 'name',
      }),
  })

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'pos'],
    queryFn: () => fetchCategories({ is_active: 'true' }),
  })

  const customersQuery = useQuery({
    queryKey: ['customers', 'pos-list'],
    queryFn: () => fetchCustomers({ is_active: 'true', page: 1 }),
  })

  const heldCartsQuery = useQuery({
    queryKey: ['sales', 'held-carts'],
    queryFn: fetchHeldCarts,
  })

  const quotePayload = useMemo(
    () => ({
      items: cart.map((entry) => ({
        product: entry.product.id,
        quantity: entry.quantity,
        expected_unit_price: entry.product.selling_price,
        expected_tax_rate: entry.product.tax_rate,
      })),
      discount_amount:
        Number(discountInput) > 0 ? Number(discountInput).toFixed(2) : '0.00',
    }),
    [cart, discountInput],
  )

  const quoteQuery = useQuery({
    queryKey: ['sales', 'quote', quotePayload],
    queryFn: () => quoteSaleCart(quotePayload),
    enabled: cart.length > 0,
    retry: false,
  })

  const rotateKey = () => {
    setIdempotencyKey(crypto.randomUUID())
  }

  const addProductToCart = (product: Product) => {
    if (product.available_quantity <= 0) {
      notify({
        variant: 'warning',
        title: 'Out of stock',
        description: `${product.name} has 0 available units.`,
      })
      return
    }
    const existing = cart.find((c) => c.product.id === product.id)
    if (existing && existing.quantity >= product.available_quantity) {
      notify({
        variant: 'warning',
        title: 'Stock limit reached',
        description: `Only ${product.available_quantity} unit(s) of ${product.name} available.`,
      })
      return
    }
    setCart((prev) => {
      const found = prev.find((c) => c.product.id === product.id)
      if (!found) return [...prev, { product, quantity: 1 }]
      return prev.map((c) =>
        c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c,
      )
    })
    rotateKey()
  }

  const updateCartQuantity = (productId: number, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId))
      rotateKey()
      return
    }
    setCart((prev) =>
      prev.map((c) => {
        if (c.product.id !== productId) return c
        const clamped = Math.min(nextQty, Math.max(1, c.product.available_quantity))
        if (nextQty > c.product.available_quantity) {
          notify({
            variant: 'warning',
            title: 'Insufficient stock',
            description: `Maximum available stock for ${c.product.name} is ${c.product.available_quantity}.`,
          })
        }
        return { ...c, quantity: clamped }
      }),
    )
    rotateKey()
  }

  const removeFromCart = (productId: number) => {
    setCart((prev) => prev.filter((c) => c.product.id !== productId))
    rotateKey()
  }

  const products = productsQuery.data?.results ?? []
  const categories = categoriesQuery.data?.results ?? []
  const customers = customersQuery.data?.results ?? []

  // Authoritative quote totals (with local fallback while quote request is in flight)
  const fallbackSubtotal = cart.reduce(
    (sum, item) => sum + Number(item.product.selling_price) * item.quantity,
    0,
  )
  const subtotalNum = quoteQuery.data ? Number(quoteQuery.data.subtotal) : fallbackSubtotal
  const discountNum = quoteQuery.data
    ? Number(quoteQuery.data.discount_amount)
    : Math.max(0, Number(discountInput) || 0)
  const taxNum = quoteQuery.data ? Number(quoteQuery.data.tax_amount) : 0
  const grandTotalNum = quoteQuery.data
    ? Number(quoteQuery.data.total_amount)
    : Math.max(0, fallbackSubtotal - discountNum)

  const quoteLinesByProduct = useMemo(() => {
    const map = new Map<number, { line_total: string; total_discount: string; tax_amount: string }>()
    for (const line of quoteQuery.data?.lines ?? []) {
      map.set(line.product, line)
    }
    return map
  }, [quoteQuery.data])

  const isCreditOrPartial = paymentTab === 'CREDIT' || paymentTab === 'PARTIAL'
  const needsCustomerWarning = isCreditOrPartial && selectedCustomerId === null

  const effectivePaymentMode: PosPaymentMode =
    paymentTab === 'PARTIAL' ? partialMethod : paymentTab
  const amountDueNow =
    paymentTab === 'CREDIT'
      ? 0
      : paymentTab === 'PARTIAL'
        ? Math.max(0, Number(partialAmountInput) || 0)
        : grandTotalNum
  const showCashTendered =
    paymentTab === 'CASH' || (paymentTab === 'PARTIAL' && partialMethod === 'CASH')
  const cashReceivedNum =
    cashReceivedInput !== '' ? Number(cashReceivedInput) || 0 : amountDueNow
  const changeAmountNum = showCashTendered
    ? Math.max(0, cashReceivedNum - amountDueNow)
    : 0

  const canCheckout =
    cart.length > 0 &&
    !quoteQuery.isLoading &&
    !quoteQuery.isError &&
    !needsCustomerWarning &&
    (!showCashTendered || cashReceivedNum >= amountDueNow) &&
    (paymentTab !== 'PARTIAL' ||
      (amountDueNow > 0 && amountDueNow < grandTotalNum))

  const checkoutMutation = useMutation({
    mutationFn: () => {
      const payload = {
        customer: selectedCustomerId,
        items: cart.map((entry) => ({
          product: entry.product.id,
          quantity: entry.quantity,
          expected_unit_price: entry.product.selling_price,
          expected_tax_rate: entry.product.tax_rate,
        })),
        discount_amount:
          Number(discountInput) > 0 ? Number(discountInput).toFixed(2) : '0.00',
        expected_total: quoteQuery.data?.total_amount,
        payment_mode: effectivePaymentMode,
        amount_paid:
          paymentTab === 'CREDIT'
            ? '0.00'
            : paymentTab === 'PARTIAL'
              ? amountDueNow.toFixed(2)
              : undefined,
        cash_received: showCashTendered ? cashReceivedNum.toFixed(2) : undefined,
        reference_number:
          paymentTab === 'UPI' || paymentTab === 'CARD' || (paymentTab === 'PARTIAL' && partialMethod !== 'CASH')
            ? referenceNumber.trim()
            : '',
        notes: notes.trim(),
      }
      return checkoutSale(payload, idempotencyKey)
    },
    onSuccess: (sale) => {
      setCompletedSale(sale)
      setMobileCartOpen(false)
      notify({
        variant: 'success',
        title: sale.idempotent_replay ? 'Sale retrieved' : 'Sale completed',
        description: `Invoice ${sale.invoice_number} (${formatINR(sale.total_amount)}) recorded.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Checkout failed',
        description: err instanceof Error ? err.message : 'Unable to complete sale',
      })
    },
  })

  const startNewSale = () => {
    setCompletedSale(null)
    setCart([])
    setSelectedCustomerId(null)
    setDiscountInput('0')
    setPaymentTab('CASH')
    setPartialMethod('CASH')
    setPartialAmountInput('')
    setCashReceivedInput('')
    setReferenceNumber('')
    setNotes('')
    rotateKey()
    setTimeout(() => barcodeRef.current?.focus(), 50)
  }

  const holdCartMutation = useMutation({
    mutationFn: () =>
      holdPosCart({
        customer: selectedCustomerId,
        hold_label: holdLabelInput.trim(),
        discount_amount: Number(discountInput) > 0 ? Number(discountInput).toFixed(2) : '0.00',
        notes: notes.trim(),
        items: cart.map((entry) => ({
          product: entry.product.id,
          quantity: entry.quantity,
        })),
      }),
    onSuccess: (held) => {
      setHoldDialogOpen(false)
      setHoldLabelInput('')
      startNewSale()
      void queryClient.invalidateQueries({ queryKey: ['sales', 'held-carts'] })
      notify({
        variant: 'success',
        title: 'Cart held',
        description: `${held.hold_label} saved with ${held.total_units} unit(s).`,
      })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to hold cart',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const resumeCartMutation = useMutation({
    mutationFn: (id: number) => resumeHeldCart(id),
    onSuccess: (resumed) => {
      setCart(
        resumed.items.map((item) => ({
          product: item.product,
          quantity: item.quantity,
        })),
      )
      setSelectedCustomerId(resumed.customer)
      setDiscountInput(Number(resumed.discount_amount) > 0 ? resumed.discount_amount : '0')
      setNotes(resumed.notes || '')
      setHeldCartsOpen(false)
      rotateKey()
      void queryClient.invalidateQueries({ queryKey: ['sales', 'held-carts'] })

      if (resumed.warnings.length > 0) {
        notify({
          variant: 'warning',
          title: 'Resumed with stock/price updates',
          description: resumed.warnings.join(' '),
        })
      } else {
        notify({
          variant: 'success',
          title: 'Held cart resumed',
          description: `${resumed.hold_label} revalidated against live stock & pricing.`,
        })
      }
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Unable to resume cart',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const deleteHeldMutation = useMutation({
    mutationFn: (id: number) => deleteHeldCart(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales', 'held-carts'] })
      notify({ variant: 'success', title: 'Held cart discarded' })
    },
  })

  // Keyboard shortcuts for cashier speed
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (completedSale) return
      if (event.key === 'F2') {
        event.preventDefault()
        barcodeRef.current?.focus()
      } else if (event.key === 'F4') {
        event.preventDefault()
        searchRef.current?.focus()
      } else if (event.key === 'F8' && cart.length > 0) {
        event.preventDefault()
        setHoldDialogOpen(true)
      } else if (event.key === 'F9' && canCheckout && !checkoutMutation.isPending) {
        event.preventDefault()
        checkoutMutation.mutate()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [completedSale, cart.length, canCheckout, checkoutMutation])

  const resolveScannedBarcode = useCallback(
    async (rawCode: string) => {
      const cleaned = rawCode.trim()
      if (!cleaned) return
      const normalized = cleaned.toLowerCase()
      const localMatch = products.find(
        (p) =>
          p.barcode?.toLowerCase() === normalized ||
          p.sku.toLowerCase() === normalized,
      )
      if (localMatch) {
        addProductToCart(localMatch)
        notify({
          variant: 'success',
          title: 'Scanned & added to cart',
          description: `${localMatch.name} (${localMatch.sku})`,
        })
        return
      }
      setBarcodeBusy(true)
      try {
        const matched = await lookupProductByBarcode(cleaned)
        addProductToCart(matched)
        notify({
          variant: 'success',
          title: 'Scanned & added to cart',
          description: `${matched.name} (${matched.sku})`,
        })
      } catch (err) {
        notify({
          variant: 'error',
          title: 'Barcode not matched',
          description:
            err instanceof Error ? err.message : `No active product matched '${cleaned}'.`,
        })
      } finally {
        setBarcodeBusy(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [products, cart],
  )

  const handleDedicatedBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!barcodeInput.trim()) return
    const code = barcodeInput.trim()
    setBarcodeInput('')
    void resolveScannedBarcode(code)
    barcodeRef.current?.focus()
  }

  const handleBarcodeSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = search.trim().toLowerCase()
    if (!trimmed) return
    const exact = products.find(
      (p) =>
        p.barcode?.toLowerCase() === trimmed ||
        p.sku.toLowerCase() === trimmed,
    )
    if (exact) {
      addProductToCart(exact)
      setSearch('')
    } else if (products.length === 1) {
      addProductToCart(products[0])
      setSearch('')
    } else {
      void resolveScannedBarcode(search.trim())
      setSearch('')
    }
  }

  if (completedSale) {
    return (
      <div className="mx-auto max-w-2xl py-6">
        <Card className="border-success/40 shadow-sm">
          <CardContent className="space-y-6 p-6 sm:p-8">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h1 className="mt-3 text-2xl font-semibold text-foreground">
                Sale Completed Successfully
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Invoice <strong className="text-foreground">{completedSale.invoice_number}</strong>{' '}
                · {formatDateTimeIST(completedSale.created_at)}
              </p>
              <div className="mt-2">
                <StatusBadge status={completedSale.status} />
              </div>
            </div>

            <div className="grid gap-3 rounded-[10px] border border-border bg-muted/30 p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">Customer</p>
                <p className="font-medium">{completedSale.customer_name}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Invoice Total</p>
                <p className="font-semibold tabular-nums">
                  {formatINR(completedSale.total_amount)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Amount Paid</p>
                <p className="font-semibold tabular-nums text-success">
                  {formatINR(completedSale.amount_paid)}
                </p>
              </div>
              {Number(completedSale.change_amount) > 0 ? (
                <div>
                  <p className="text-xs text-muted-foreground">Cash Change Returned</p>
                  <p className="font-semibold tabular-nums text-primary">
                    {formatINR(completedSale.change_amount)}
                  </p>
                </div>
              ) : (
                <div>
                  <p className="text-xs text-muted-foreground">Outstanding Balance</p>
                  <p
                    className={`font-semibold tabular-nums ${
                      Number(completedSale.outstanding_amount) > 0 ? 'text-warning' : ''
                    }`}
                  >
                    {formatINR(completedSale.outstanding_amount)}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" onClick={() => setPreviewLayout('a4')}>
                <Printer className="h-4 w-4" />
                Print Preview (A4 / 80mm)
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void downloadSaleInvoicePdf(
                    completedSale.id,
                    completedSale.invoice_number,
                    'a4',
                  )
                }
              >
                <Download className="h-4 w-4" />
                Download A4 PDF
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void downloadSaleInvoicePdf(
                    completedSale.id,
                    completedSale.invoice_number,
                    'thermal',
                  )
                }
              >
                <Download className="h-4 w-4" />
                80mm Receipt
              </Button>
              <Button asChild variant="ghost">
                <Link to={`/sales/${completedSale.id}`}>View Invoice Details</Link>
              </Button>
            </div>

            <div className="border-t border-border pt-4 text-center">
              <Button size="lg" className="w-full sm:w-auto" onClick={startNewSale}>
                <RotateCcw className="h-4 w-4" />
                New Sale
              </Button>
            </div>
          </CardContent>
        </Card>

        {previewLayout ? (
          <InvoicePreviewModal
            saleId={completedSale.id}
            invoiceNumber={completedSale.invoice_number}
            initialLayout={previewLayout}
            onClose={() => setPreviewLayout(null)}
          />
        ) : null}
      </div>
    )
  }

  const renderCartPanel = () => (
    <div className="flex h-full flex-col rounded-[12px] border border-border bg-card shadow-sm">
      {/* Customer Selection */}
      <div className="border-b border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="pos-customer-select" className="text-xs font-medium text-muted-foreground">
            Customer
          </label>
          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Quick Add Customer
          </button>
        </div>
        <select
          id="pos-customer-select"
          value={selectedCustomerId === null ? '' : String(selectedCustomerId)}
          onChange={(e) => {
            const val = e.target.value
            setSelectedCustomerId(val ? Number(val) : null)
          }}
          className="mt-1.5 flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground"
        >
          <option value="">Walk-in Customer (No account required)</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.phone ? ` · ${c.phone}` : ''}
            </option>
          ))}
        </select>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto p-4">
        {cart.length === 0 ? (
          <div className="flex h-44 flex-col items-center justify-center text-center text-sm text-muted-foreground">
            <ShoppingBag className="mb-2 h-8 w-8 opacity-40" />
            <p className="font-medium text-foreground">Cart is empty</p>
            <p className="text-xs">Select products on the left or scan a barcode/SKU.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {cart.map((entry) => {
              const qLine = quoteLinesByProduct.get(entry.product.id)
              const lineTotal =
                qLine?.line_total ??
                (Number(entry.product.selling_price) * entry.quantity).toFixed(2)
              return (
                <div
                  key={entry.product.id}
                  className="rounded-[10px] border border-border bg-muted/20 p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {entry.product.name}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {entry.product.sku} · {formatINR(entry.product.selling_price)} each · Stock{' '}
                        {entry.product.available_quantity}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(entry.product.id)}
                      aria-label={`Remove ${entry.product.name}`}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between">
                    <div className="inline-flex items-center rounded-[8px] border border-border bg-card">
                      <button
                        type="button"
                        aria-label={`Decrease ${entry.product.name}`}
                        onClick={() =>
                          updateCartQuantity(entry.product.id, entry.quantity - 1)
                        }
                        className="px-2 py-1 text-muted-foreground hover:bg-muted"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[2.25rem] text-center text-sm font-medium tabular-nums">
                        {entry.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${entry.product.name}`}
                        disabled={entry.quantity >= entry.product.available_quantity}
                        onClick={() =>
                          updateCartQuantity(entry.product.id, entry.quantity + 1)
                        }
                        className="px-2 py-1 text-muted-foreground hover:bg-muted disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums">
                        {formatINR(lineTotal)}
                      </p>
                      {qLine && Number(qLine.tax_amount) > 0 ? (
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          incl. {formatINR(qLine.tax_amount)} tax
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Totals + Payment + Sticky Checkout Button */}
      <div className="space-y-2.5 border-t border-border bg-card p-3.5">
        <div className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatINR(subtotalNum)}</span>
          </div>

          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <label htmlFor="pos-discount-input">Discount (INR)</label>
            <Input
              id="pos-discount-input"
              type="number"
              min="0"
              step="0.01"
              value={discountInput}
              onChange={(e) => {
                setDiscountInput(e.target.value)
                rotateKey()
              }}
              className="h-7 w-28 text-right tabular-nums"
            />
          </div>

          <div className="flex items-center justify-between text-muted-foreground">
            <span>{quoteQuery.data?.tax_label ?? 'Tax'}</span>
            <span className="tabular-nums">{formatINR(taxNum)}</span>
          </div>

          {quoteQuery.isError ? (
            <p className="text-xs text-destructive">
              {quoteQuery.error instanceof Error
                ? quoteQuery.error.message
                : 'Invalid discount or cart item'}
            </p>
          ) : null}

          <div className="flex items-center justify-between border-t border-border pt-2 text-base font-bold text-foreground">
            <span>Final Payable</span>
            <span className="tabular-nums text-primary">{formatINR(grandTotalNum)}</span>
          </div>
        </div>

        {/* Payment Method Selector */}
        <div className="space-y-2">
          <span className="block text-xs font-medium text-muted-foreground">Payment Method</span>
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                ['CASH', 'Cash'],
                ['UPI', 'UPI'],
                ['CARD', 'Card'],
                ['CREDIT', 'Credit'],
                ['PARTIAL', 'Partial'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setPaymentTab(key)
                  rotateKey()
                }}
                className={`rounded-[8px] border px-1.5 py-1.5 text-xs font-medium transition-colors ${
                  paymentTab === key
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {needsCustomerWarning ? (
            <p className="rounded-[8px] border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs text-warning">
              Credit and partial-payment sales require selecting or quick-adding a registered
              customer.
            </p>
          ) : null}

          {paymentTab === 'PARTIAL' ? (
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Partial payment method"
                value={partialMethod}
                onChange={(e) => setPartialMethod(e.target.value as PaymentMethod)}
                className="h-9 rounded-[8px] border border-input bg-card px-2.5 text-xs"
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                aria-label="Partial amount paid"
                placeholder="Amount paid"
                value={partialAmountInput}
                onChange={(e) => {
                  setPartialAmountInput(e.target.value)
                  rotateKey()
                }}
                className="h-9 tabular-nums"
              />
            </div>
          ) : null}

          {showCashTendered ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="pos-cash-received"
                  className="mb-1 block text-[11px] text-muted-foreground"
                >
                  Cash Received (INR)
                </label>
                <Input
                  id="pos-cash-received"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={amountDueNow.toFixed(2)}
                  value={cashReceivedInput}
                  onChange={(e) => {
                    setCashReceivedInput(e.target.value)
                    rotateKey()
                  }}
                  className="h-9 tabular-nums"
                />
              </div>
              <div className="rounded-[8px] border border-border bg-muted/30 px-3 py-1.5">
                <span className="block text-[11px] text-muted-foreground">Change Amount</span>
                <span className="text-sm font-semibold tabular-nums text-success">
                  {formatINR(changeAmountNum)}
                </span>
              </div>
            </div>
          ) : null}

          {paymentTab === 'UPI' ||
          paymentTab === 'CARD' ||
          (paymentTab === 'PARTIAL' && partialMethod !== 'CASH') ? (
            <Input
              aria-label="Manual payment reference number"
              placeholder="Manual UPI / Card approval reference (optional)"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              className="h-9 text-xs"
            />
          ) : null}

          <Input
            aria-label="Invoice note"
            placeholder="Optional invoice note..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-8 text-xs"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={cart.length === 0}
            onClick={() => setHoldDialogOpen(true)}
            title="Hold Cart (F8)"
          >
            <PauseCircle className="h-4 w-4" />
            Hold
          </Button>
          <Button
            size="lg"
            className="col-span-2 w-full"
            disabled={!canCheckout || checkoutMutation.isPending}
            onClick={() => checkoutMutation.mutate()}
            title="Complete Sale (F9)"
          >
            <CreditCard className="h-4 w-4" />
            {checkoutMutation.isPending
              ? 'Processing...'
              : `Complete Sale · ${formatINR(grandTotalNum)}`}
          </Button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex flex-col gap-3 pb-20 lg:h-[calc(100vh-10rem)] lg:min-h-[560px] lg:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">POS Billing</h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Fast cashier checkout · Shortcuts:{' '}
            <kbd className="rounded border border-border bg-muted px-1 text-[10px]">F2</kbd> Scan ·{' '}
            <kbd className="rounded border border-border bg-muted px-1 text-[10px]">F4</kbd> Search ·{' '}
            <kbd className="rounded border border-border bg-muted px-1 text-[10px]">F8</kbd> Hold ·{' '}
            <kbd className="rounded border border-border bg-muted px-1 text-[10px]">F9</kbd> Pay
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHeldCartsOpen(true)}
          >
            <Clock className="h-4 w-4" />
            Held Carts ({heldCartsQuery.data?.count ?? heldCartsQuery.data?.results.length ?? 0})
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/sales">Sales &amp; Invoices</Link>
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-12">
        {/* LEFT PANEL: Product Discovery & Catalog */}
        <div className="flex min-h-0 flex-col gap-3 lg:col-span-7 xl:col-span-8">
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleDedicatedBarcodeSubmit} className="relative w-full sm:w-64">
              <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
              <Input
                ref={barcodeRef}
                aria-label="Scan barcode with USB scanner"
                placeholder="Scan barcode + Enter..."
                value={barcodeInput}
                disabled={barcodeBusy}
                onChange={(e) => setBarcodeInput(e.target.value)}
                className="border-primary/40 pl-9 font-mono text-xs"
              />
            </form>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCameraScanOpen(true)}
              aria-label="Scan barcode with camera"
              title="Scan using mobile/webcam camera"
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline">Camera Scan</span>
            </Button>

            <form onSubmit={handleBarcodeSearchSubmit} className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                autoFocus
                aria-label="Search products by name, SKU, or barcode"
                placeholder="Search name, SKU, or barcode..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </form>

            <div className="inline-flex rounded-[8px] border border-border bg-card p-0.5">
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={`rounded-[6px] p-1.5 ${
                  viewMode === 'grid'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={`rounded-[6px] p-1.5 ${
                  viewMode === 'list'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Category Pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategoryId('')}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                categoryId === ''
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryId(String(cat.id))}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                  categoryId === String(cat.id)
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Product Grid / List */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {productsQuery.isLoading ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={n}
                    className="h-36 animate-pulse rounded-[12px] border border-border bg-muted/40"
                  />
                ))}
              </div>
            ) : productsQuery.isError ? (
              <ErrorState
                message={
                  productsQuery.error instanceof Error
                    ? productsQuery.error.message
                    : 'Failed to load products'
                }
                onRetry={() => void productsQuery.refetch()}
              />
            ) : products.length === 0 ? (
              <EmptyState
                title="No matching products"
                description="Try clearing the category filter or searching another name, SKU, or barcode."
              />
            ) : viewMode === 'grid' ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {products.map((product) => {
                  const outOfStock = product.available_quantity <= 0
                  const inCartQty =
                    cart.find((c) => c.product.id === product.id)?.quantity ?? 0
                  return (
                    <Card
                      key={product.id}
                      className={`overflow-hidden transition-shadow ${
                        outOfStock ? 'opacity-65' : 'hover:shadow-md'
                      }`}
                    >
                      <CardContent className="flex h-full flex-col justify-between gap-3 p-3.5">
                        <div className="flex gap-3">
                          {product.image ? (
                            <img
                              src={product.image}
                              alt={product.name}
                              className="h-14 w-14 shrink-0 rounded-[8px] border border-border object-cover"
                            />
                          ) : (
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-border bg-muted/40 text-muted-foreground">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {product.name}
                            </p>
                            <p className="text-xs text-muted-foreground">{product.sku}</p>
                            <div className="mt-1 flex items-center gap-2">
                              <StatusBadge
                                status={product.stock_status}
                                label={
                                  outOfStock
                                    ? 'Out of stock'
                                    : `${product.available_quantity} left`
                                }
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between border-t border-border pt-2.5">
                          <div>
                            <p className="text-base font-bold tabular-nums text-foreground">
                              {formatINR(product.selling_price)}
                            </p>
                            {Number(product.tax_rate) > 0 ? (
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                +{product.tax_rate}% tax
                              </p>
                            ) : null}
                          </div>

                          <Button
                            size="sm"
                            disabled={outOfStock || inCartQty >= product.available_quantity}
                            onClick={() => addProductToCart(product)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {inCartQty > 0 ? `Add (${inCartQty})` : 'Add'}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            ) : (
              <div className="divide-y divide-border rounded-[12px] border border-border bg-card">
                {products.map((product) => {
                  const outOfStock = product.available_quantity <= 0
                  const inCartQty =
                    cart.find((c) => c.product.id === product.id)?.quantity ?? 0
                  return (
                    <div
                      key={product.id}
                      className={`flex items-center justify-between gap-3 p-3 ${
                        outOfStock ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {product.image ? (
                          <img
                            src={product.image}
                            alt={product.name}
                            className="h-10 w-10 shrink-0 rounded-[8px] border border-border object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-border bg-muted/40 text-muted-foreground">
                            <Package className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {product.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {product.sku} · {product.category_name}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <StatusBadge
                          status={product.stock_status}
                          label={
                            outOfStock ? 'Out of stock' : `${product.available_quantity} in stock`
                          }
                        />
                        <span className="min-w-[5rem] text-right text-sm font-semibold tabular-nums">
                          {formatINR(product.selling_price)}
                        </span>
                        <Button
                          size="sm"
                          disabled={outOfStock || inCartQty >= product.available_quantity}
                          onClick={() => addProductToCart(product)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {inCartQty > 0 ? `Add (${inCartQty})` : 'Add'}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANEL (Desktop) */}
        <div className="hidden min-h-0 lg:col-span-5 lg:block xl:col-span-4">
          {renderCartPanel()}
        </div>
      </div>

      {/* MOBILE STICKY BOTTOM CHECKOUT BAR */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between border-t border-border bg-card px-4 py-3 shadow-lg lg:hidden">
        <div>
          <p className="text-xs text-muted-foreground">
            {cart.reduce((s, c) => s + c.quantity, 0)} item(s)
          </p>
          <p className="text-base font-bold tabular-nums text-foreground">
            {formatINR(grandTotalNum)}
          </p>
        </div>
        <Button onClick={() => setMobileCartOpen(true)}>
          <ShoppingCart className="h-4 w-4" />
          Review Cart &amp; Pay ({cart.length})
        </Button>
      </div>

      {/* MOBILE CART DRAWER */}
      {mobileCartOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="POS Cart Drawer"
          className="fixed inset-0 z-50 flex justify-end lg:hidden"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileCartOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-full max-w-md flex-col bg-background p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-sm font-semibold">Current Bill</span>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                aria-label="Close cart drawer"
                className="rounded p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1">{renderCartPanel()}</div>
          </div>
        </div>
      ) : null}

      {/* QUICK ADD CUSTOMER DIALOG */}
      {quickAddOpen ? (
        <CustomerFormDialog
          onClose={() => setQuickAddOpen(false)}
          onSaved={(created: Customer) => {
            setSelectedCustomerId(created.id)
          }}
        />
      ) : null}

      <CameraBarcodeDialog
        open={cameraScanOpen}
        onDetected={(code) => void resolveScannedBarcode(code)}
        onClose={() => setCameraScanOpen(false)}
      />

      {/* HOLD ACTIVE CART DIALOG */}
      {holdDialogOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hold-cart-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setHoldDialogOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-xl">
            <h2 id="hold-cart-dialog-title" className="text-base font-semibold">
              Hold Current Cart
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Saves draft cart items to the database without deducting stock. Stock &amp; prices are
              revalidated on resume.
            </p>
            <div className="mt-4 space-y-3">
              <Input
                aria-label="Hold cart label"
                placeholder="Optional counter/customer label (e.g. Counter 1 - Ananya)"
                value={holdLabelInput}
                onChange={(e) => setHoldLabelInput(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setHoldDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={holdCartMutation.isPending}
                  onClick={() => holdCartMutation.mutate()}
                >
                  {holdCartMutation.isPending ? 'Saving...' : 'Save Held Cart'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* HELD CARTS LIST DIALOG */}
      {heldCartsOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="held-carts-list-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setHeldCartsOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h2 id="held-carts-list-title" className="text-base font-semibold">
                  Persistent Held Carts
                </h2>
                <p className="text-xs text-muted-foreground">
                  Resuming revalidates current inventory availability and active selling prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHeldCartsOpen(false)}
                aria-label="Close held carts dialog"
                className="rounded p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {(heldCartsQuery.data?.results.length ?? 0) === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No held carts in this workspace.
                </p>
              ) : (
                <ul className="space-y-3">
                  {heldCartsQuery.data?.results.map((hc) => (
                    <li
                      key={hc.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border p-3 text-xs"
                    >
                      <div>
                        <p className="text-sm font-semibold text-foreground">{hc.hold_label}</p>
                        <p className="mt-0.5 text-muted-foreground">
                          {hc.customer_name} · {hc.item_count} SKU(s) · {hc.total_units} unit(s) ·{' '}
                          {formatDateTimeIST(hc.updated_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={deleteHeldMutation.isPending}
                          onClick={() => deleteHeldMutation.mutate(hc.id)}
                        >
                          Discard
                        </Button>
                        <Button
                          size="sm"
                          disabled={resumeCartMutation.isPending}
                          onClick={() => resumeCartMutation.mutate(hc.id)}
                        >
                          <Play className="h-3.5 w-3.5" />
                          Resume
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
