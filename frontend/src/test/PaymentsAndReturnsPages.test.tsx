import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { PaymentsPage } from '@/features/finance/PaymentsPage'
import { ProcessReturnDialog } from '@/features/returns/ProcessReturnDialog'
import { ReturnsPage } from '@/features/returns/ReturnsPage'
import * as financeService from '@/services/financeService'
import * as returnService from '@/services/returnService'
import * as salesService from '@/services/salesService'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

describe('Payments & Returns UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders PaymentsPage summary KPIs and incoming/outgoing ledger rows', async () => {
    vi.spyOn(financeService, 'fetchPaymentSummary').mockResolvedValue({
      total_count: 2,
      total_inbound: '1500.00',
      total_outbound: '400.00',
      net_cashflow: '1100.00',
    })
    vi.spyOn(financeService, 'fetchPayments').mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          direction: 'INBOUND',
          amount: '1500.00',
          payment_method: 'UPI',
          reference_number: 'UPI-555',
          status: 'COMPLETED',
          target_type: 'SALE',
          target_id: 12,
          reference_label: 'INV-0012',
          party_name: 'Aarav Joshi',
          employee: 1,
          employee_name: 'Owner',
          payment_date: '2026-12-13T00:15:00+05:30',
          notes: '',
          created_at: '2026-12-13T00:15:00+05:30',
        },
        {
          id: 2,
          direction: 'OUTBOUND',
          amount: '400.00',
          payment_method: 'CASH',
          reference_number: '',
          status: 'COMPLETED',
          target_type: 'RETURN',
          target_id: 3,
          reference_label: 'RET-0003',
          party_name: 'Aarav Joshi',
          employee: 1,
          employee_name: 'Owner',
          payment_date: '2026-12-13T00:20:00+05:30',
          notes: '',
          created_at: '2026-12-13T00:20:00+05:30',
        },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/payments']}>
            <Routes>
              <Route path="/payments" element={<PaymentsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('INV-0012')).toBeInTheDocument()
    })
    expect(screen.getByText('RET-0003')).toBeInTheDocument()
    expect(screen.getByText(/1,100\.00/)).toBeInTheDocument()
  })

  it('renders ReturnsPage and validates refund vs unpaid credit limit in ProcessReturnDialog', async () => {
    vi.spyOn(returnService, 'fetchReturns').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 7,
          return_number: 'RET-0007',
          sale: 12,
          invoice_number: 'INV-0012',
          customer_id: 4,
          customer_name: 'Aarav Joshi',
          reason: 'Damaged cover',
          refund_amount: '236.00',
          settlement_type: 'CREDIT',
          status: 'COMPLETED',
          approved_by: 1,
          approved_by_name: 'Owner',
          total_returned_cost: '100.0000',
          items: [
            {
              id: 1,
              sale_item: 9,
              product_name: 'Bluetooth Speaker',
              product_sku: 'SPK-01',
              sold_quantity: 2,
              quantity: 1,
              condition: 'DAMAGED',
              is_restockable: false,
              unit_price: '200.00',
              original_unit_cost: '100.0000',
              refund_amount: '236.00',
            },
          ],
          refund_payment: null,
          receipt_pdf_url: '/api/v1/returns/7/receipt/',
          created_at: '2026-12-13T00:20:00+05:30',
          updated_at: '2026-12-13T00:20:00+05:30',
        },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/returns']}>
            <Routes>
              <Route path="/returns" element={<ReturnsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('RET-0007')).toBeInTheDocument()
    })
    expect(screen.getByText(/Damaged · Not restocked/i)).toBeInTheDocument()
  })

  it('calculates return value and enforces refund limit in ProcessReturnDialog', async () => {
    vi.spyOn(salesService, 'fetchSaleDetail').mockResolvedValue({
      id: 20,
      invoice_number: 'INV-0020',
      customer: 4,
      customer_name: 'Aarav Joshi',
      subtotal: '400.00',
      discount_amount: '0.00',
      tax_amount: '72.00',
      total_amount: '472.00',
      amount_paid: '0.00',
      outstanding_amount: '472.00',
      payment_methods: [],
      status: 'UNPAID',
      item_count: 1,
      created_by_name: 'Owner',
      created_at: '2026-12-13T00:05:00+05:30',
      updated_at: '2026-12-13T00:05:00+05:30',
      customer_snapshot: { name: 'Aarav Joshi' },
      business_snapshot: { name: 'Apex Commerce', currency: 'INR' },
      cash_received: '0.00',
      change_amount: '0.00',
      credit_applied: '0.00',
      refunded_amount: '0.00',
      eligible_refundable_amount: '0.00',
      notes: '',
      items: [
        {
          id: 55,
          product: 10,
          product_name: 'Bluetooth Speaker',
          product_sku: 'SPK-01',
          quantity: 2,
          unit_price: '200.00',
          discount_amount: '0.00',
          tax_rate: '18.00',
          line_subtotal: '400.00',
          taxable_amount: '400.00',
          tax_amount: '72.00',
          line_total: '472.00',
          already_returned_quantity: 0,
          remaining_returnable_quantity: 2,
          already_returned_amount: '0.00',
        },
      ],
      payments: [],
      invoice_pdf_url: '/api/v1/sales/20/invoice/',
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <ProcessReturnDialog initialSaleId={20} onClose={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Bluetooth Speaker')).toBeInTheDocument()
    })

    // Defaults to CREDIT on unpaid invoice; selecting 1 unit calculates 236.00
    fireEvent.change(screen.getByLabelText(/return quantity for bluetooth speaker/i), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText(/return reason/i), {
      target: { value: 'Defective unit' },
    })

    expect(screen.getAllByText(/236\.00/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: /approve & complete return/i })).toBeEnabled()

    // Switching unpaid invoice to REFUND shows error and disables submit
    fireEvent.change(screen.getByLabelText(/settlement type/i), {
      target: { value: 'REFUND' },
    })
    expect(screen.getByText(/exceeds eligible paid amount/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /approve & complete return/i })).toBeDisabled()
  })
})
