import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  CreditCard,
  Edit2,
  IndianRupee,
  ReceiptText,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'

import { DataTable, type DataTableColumn } from '@/components/shared/DataTable'
import { ErrorState } from '@/components/shared/ErrorState'
import { FormField } from '@/components/shared/FormField'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { Pagination } from '@/components/shared/Pagination'
import { StatCard } from '@/components/shared/StatCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { CustomerFormDialog } from '@/features/customers/CustomerFormDialog'
import { ApiError } from '@/services/apiClient'
import {
  fetchCustomerPayments,
  fetchCustomerReturns,
  fetchCustomerSales,
  fetchCustomerSummary,
  recordCustomerPayment,
} from '@/services/customerService'
import type {
  CustomerPaymentItem,
  CustomerReturnItem,
  CustomerSaleItem,
} from '@/types/customers'
import type { PaymentMethod } from '@/types/procurement'
import { formatDateTimeIST, formatINR } from '@/utils/formatters'

type HistoryTab = 'sales' | 'payments' | 'returns'

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>()
  const customerId = Number(id)

  const [activeTab, setActiveTab] = useState<HistoryTab>('sales')
  const [salesPage, setSalesPage] = useState(1)
  const [paymentsPage, setPaymentsPage] = useState(1)
  const [returnsPage, setReturnsPage] = useState(1)
  const [editOpen, setEditOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)

  const enabled = !Number.isNaN(customerId) && customerId > 0

  const summaryQuery = useQuery({
    queryKey: ['customers', 'summary', customerId],
    queryFn: () => fetchCustomerSummary(customerId),
    enabled,
  })

  const salesQuery = useQuery({
    queryKey: ['customers', 'sales', customerId, salesPage],
    queryFn: () => fetchCustomerSales(customerId, salesPage),
    enabled,
  })

  const paymentsQuery = useQuery({
    queryKey: ['customers', 'payments', customerId, paymentsPage],
    queryFn: () => fetchCustomerPayments(customerId, paymentsPage),
    enabled,
  })

  const returnsQuery = useQuery({
    queryKey: ['customers', 'returns', customerId, returnsPage],
    queryFn: () => fetchCustomerReturns(customerId, returnsPage),
    enabled,
  })

  if (summaryQuery.isLoading) {
    return <DashboardSkeleton />
  }

  if (summaryQuery.isError || !summaryQuery.data) {
    const msg =
      summaryQuery.error instanceof ApiError
        ? summaryQuery.error.message
        : 'Unable to load customer details'
    return <ErrorState message={msg} onRetry={() => void summaryQuery.refetch()} />
  }

  const { customer, financial_summary } = summaryQuery.data
  const salesRows = salesQuery.data?.results ?? []
  const unpaidInvoices = salesRows.filter(
    (s) => s.status !== 'VOIDED' && Number(s.outstanding_amount) > 0,
  )
  const hasOutstanding =
    Number(financial_summary.outstanding_amount) > 0 && unpaidInvoices.length > 0

  const saleColumns: DataTableColumn<CustomerSaleItem>[] = [
    {
      key: 'invoice_number',
      header: 'Invoice #',
      render: (row) => (
        <Link to={`/sales/${row.id}`} className="font-medium text-primary hover:underline tabular-nums">
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: 'created_at',
      header: 'Invoice Date',
      render: (row) => (
        <span className="tabular-nums text-xs">{formatDateTimeIST(row.created_at)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'total',
      header: 'Invoice Total',
      align: 'right',
      render: (row) => <span className="tabular-nums">{formatINR(row.total_amount)}</span>,
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-success">{formatINR(row.paid_amount)}</span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Balance Due',
      align: 'right',
      render: (row) => (
        <span
          className={`tabular-nums font-medium ${Number(row.outstanding_amount) > 0 ? 'text-warning' : ''}`}
        >
          {formatINR(row.outstanding_amount)}
        </span>
      ),
    },
    {
      key: 'created_by',
      header: 'Billed By',
      render: (row) => <span className="text-xs text-muted-foreground">{row.created_by_name}</span>,
    },
  ]

  const paymentColumns: DataTableColumn<CustomerPaymentItem>[] = [
    {
      key: 'payment_date',
      header: 'Payment Date',
      render: (row) => (
        <span className="tabular-nums text-xs">{formatDateTimeIST(row.payment_date)}</span>
      ),
    },
    {
      key: 'invoice_number',
      header: 'Invoice #',
      render: (row) => (
        <Link to={`/sales/${row.sale}`} className="font-medium text-primary hover:underline tabular-nums">
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (row) => <StatusBadge status={row.payment_method} tone="info" />,
    },
    {
      key: 'reference',
      header: 'Reference #',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.reference_number || '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => (
        <span className="tabular-nums font-semibold text-success">{formatINR(row.amount)}</span>
      ),
    },
    {
      key: 'employee',
      header: 'Recorded By',
      render: (row) => <span className="text-xs text-muted-foreground">{row.employee_name}</span>,
    },
  ]

  const returnColumns: DataTableColumn<CustomerReturnItem>[] = [
    {
      key: 'return_number',
      header: 'Return #',
      render: (row) => <span className="font-medium tabular-nums">{row.return_number}</span>,
    },
    {
      key: 'invoice_number',
      header: 'Invoice #',
      render: (row) => <span className="tabular-nums text-xs">{row.invoice_number}</span>,
    },
    {
      key: 'settlement',
      header: 'Settlement',
      render: (row) => (
        <StatusBadge
          status={row.settlement_type}
          label={row.settlement_type === 'CREDIT' ? 'Credit Adjustment' : 'Refund'}
          tone="info"
        />
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'refund_amount',
      header: 'Amount',
      align: 'right',
      render: (row) => <span className="tabular-nums font-medium">{formatINR(row.refund_amount)}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => <span className="text-xs text-muted-foreground">{row.reason}</span>,
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={customer.name}
        subtitle={`Customer account · Registered ${formatDateTimeIST(customer.created_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link to="/customers">
                <ArrowLeft className="h-4 w-4" />
                Back to Customers
              </Link>
            </Button>
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Edit2 className="h-4 w-4" />
              Edit Customer
            </Button>
            {hasOutstanding ? (
              <Button onClick={() => setPaymentModalOpen(true)}>
                <CreditCard className="h-4 w-4" />
                Record Payment
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Purchases"
          value={formatINR(financial_summary.total_purchases)}
          hint={`${financial_summary.invoice_count} active invoice(s)`}
          icon={ReceiptText}
        />
        <StatCard
          label="Total Payments"
          value={formatINR(financial_summary.total_payments)}
          hint="Completed inbound receipts"
          icon={Wallet}
          tone="success"
        />
        <StatCard
          label="Returns & Credits"
          value={formatINR(financial_summary.total_returns)}
          hint={`Credit adjustments: ${formatINR(financial_summary.credit_adjustments)}`}
          icon={RotateCcw}
        />
        <StatCard
          label="Outstanding Amount"
          value={formatINR(financial_summary.outstanding_amount)}
          hint="Calculated from live ledger"
          icon={IndianRupee}
          tone={Number(financial_summary.outstanding_amount) > 0 ? 'warning' : 'success'}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Customer Profile</CardTitle>
          <StatusBadge
            status={customer.is_active ? 'ACTIVE' : 'INACTIVE'}
            label={customer.is_active ? 'Active' : 'Inactive'}
            tone={customer.is_active ? 'success' : 'neutral'}
          />
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Phone Number</p>
            <p className="mt-0.5 font-medium tabular-nums">{customer.phone || 'Not provided'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Email Address</p>
            <p className="mt-0.5 font-medium">{customer.email || 'Not provided'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">GST Number</p>
            <p className="mt-0.5 font-medium">{customer.gst_number || 'Not provided'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Billing Address</p>
            <p className="mt-0.5 font-medium">{customer.address || 'Not provided'}</p>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sales'}
            onClick={() => setActiveTab('sales')}
            className={`rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === 'sales'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Purchase &amp; Invoice History ({salesQuery.data?.count ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'payments'}
            onClick={() => setActiveTab('payments')}
            className={`rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === 'payments'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Payment History ({paymentsQuery.data?.count ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'returns'}
            onClick={() => setActiveTab('returns')}
            className={`rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === 'returns'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Return History ({returnsQuery.data?.count ?? 0})
          </button>
        </div>

        {activeTab === 'sales' ? (
          <DataTable
            columns={saleColumns}
            data={salesRows}
            getRowKey={(r) => r.id}
            isLoading={salesQuery.isLoading}
            error={
              salesQuery.isError
                ? salesQuery.error instanceof Error
                  ? salesQuery.error.message
                  : 'Unable to load customer invoices'
                : null
            }
            onRetry={() => void salesQuery.refetch()}
            emptyTitle="No sales or invoices yet"
            emptyDescription="Invoices created in POS billing for this customer will appear here automatically."
            footer={
              (salesQuery.data?.count ?? 0) > 0 ? (
                <Pagination
                  page={salesPage}
                  pageSize={25}
                  totalCount={salesQuery.data?.count ?? 0}
                  onPageChange={setSalesPage}
                />
              ) : undefined
            }
          />
        ) : null}

        {activeTab === 'payments' ? (
          <DataTable
            columns={paymentColumns}
            data={paymentsQuery.data?.results ?? []}
            getRowKey={(r) => r.id}
            isLoading={paymentsQuery.isLoading}
            error={
              paymentsQuery.isError
                ? paymentsQuery.error instanceof Error
                  ? paymentsQuery.error.message
                  : 'Unable to load customer payments'
                : null
            }
            onRetry={() => void paymentsQuery.refetch()}
            emptyTitle="No customer payments recorded"
            emptyDescription="Inbound cash, UPI, card, or bank transfer payments for this customer will appear here."
            footer={
              (paymentsQuery.data?.count ?? 0) > 0 ? (
                <Pagination
                  page={paymentsPage}
                  pageSize={25}
                  totalCount={paymentsQuery.data?.count ?? 0}
                  onPageChange={setPaymentsPage}
                />
              ) : undefined
            }
          />
        ) : null}

        {activeTab === 'returns' ? (
          <DataTable
            columns={returnColumns}
            data={returnsQuery.data?.results ?? []}
            getRowKey={(r) => r.id}
            isLoading={returnsQuery.isLoading}
            error={
              returnsQuery.isError
                ? returnsQuery.error instanceof Error
                  ? returnsQuery.error.message
                  : 'Unable to load customer returns'
                : null
            }
            onRetry={() => void returnsQuery.refetch()}
            emptyTitle="No returns recorded"
            emptyDescription="Sales returns and credit adjustments linked to this customer's invoices will appear here."
            footer={
              (returnsQuery.data?.count ?? 0) > 0 ? (
                <Pagination
                  page={returnsPage}
                  pageSize={25}
                  totalCount={returnsQuery.data?.count ?? 0}
                  onPageChange={setReturnsPage}
                />
              ) : undefined
            }
          />
        ) : null}
      </div>

      {editOpen ? (
        <CustomerFormDialog
          key={`edit-${customer.id}`}
          customer={customer}
          onClose={() => setEditOpen(false)}
        />
      ) : null}

      {paymentModalOpen && unpaidInvoices.length > 0 ? (
        <RecordCustomerPaymentDialog
          customerId={customer.id}
          customerName={customer.name}
          unpaidInvoices={unpaidInvoices}
          onClose={() => setPaymentModalOpen(false)}
        />
      ) : null}
    </div>
  )
}

const paymentSchema = z.object({
  sale: z.string().min(1, 'Select an invoice'),
  amount: z.string().refine((v) => Number(v) > 0, {
    message: 'Payment amount must be greater than zero',
  }),
  payment_method: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
  reference_number: z.string().max(100).optional(),
  notes: z.string().optional(),
})

type PaymentFormValues = z.infer<typeof paymentSchema>

function RecordCustomerPaymentDialog({
  customerId,
  customerName,
  unpaidInvoices,
  onClose,
}: {
  customerId: number
  customerName: string
  unpaidInvoices: CustomerSaleItem[]
  onClose: () => void
}) {
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const firstInvoice = unpaidInvoices[0]
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      sale: String(firstInvoice.id),
      amount: firstInvoice.outstanding_amount,
      payment_method: 'UPI',
      reference_number: '',
      notes: '',
    },
  })

  const mutation = useMutation({
    mutationFn: (values: PaymentFormValues) =>
      recordCustomerPayment(
        customerId,
        {
          sale: Number(values.sale),
          amount: Number(values.amount).toFixed(2),
          payment_method: values.payment_method as PaymentMethod,
          reference_number: values.reference_number?.trim() ?? '',
          notes: values.notes?.trim() ?? '',
        },
        idempotencyKey,
      ),
    onSuccess: () => {
      notify({
        variant: 'success',
        title: 'Payment recorded',
        description: `Inbound payment recorded for ${customerName}.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      onClose()
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Payment failed',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-payment-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 id="customer-payment-title" className="text-base font-semibold">
            Record Customer Payment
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
          <FormField htmlFor="cp-sale" label="Invoice" required error={errors.sale?.message}>
            <select
              id="cp-sale"
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground"
              {...register('sale', {
                onChange: (e) => {
                  const inv = unpaidInvoices.find((i) => String(i.id) === e.target.value)
                  if (inv) {
                    setValue('amount', inv.outstanding_amount)
                  }
                },
              })}
            >
              {unpaidInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoice_number} — Due {formatINR(inv.outstanding_amount)}
                </option>
              ))}
            </select>
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField htmlFor="cp-amount" label="Amount (INR)" required error={errors.amount?.message}>
              <Input
                id="cp-amount"
                type="number"
                step="0.01"
                min="0.01"
                {...register('amount')}
              />
            </FormField>

            <FormField
              htmlFor="cp-method"
              label="Payment Method"
              required
              error={errors.payment_method?.message}
            >
              <select
                id="cp-method"
                className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm text-foreground"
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
            htmlFor="cp-ref"
            label="Reference / Transaction ID"
            error={errors.reference_number?.message}
          >
            <Input id="cp-ref" placeholder="UPI-1234567890" {...register('reference_number')} />
          </FormField>

          <FormField htmlFor="cp-notes" label="Notes" error={errors.notes?.message}>
            <Input id="cp-notes" placeholder="Optional payment note" {...register('notes')} />
          </FormField>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Recording...' : 'Record Payment'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
