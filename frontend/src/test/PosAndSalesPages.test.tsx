import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { PosBillingPage } from '@/features/sales/PosBillingPage'
import { SalesListPage } from '@/features/sales/SalesListPage'
import * as useAuthModule from '@/hooks/useAuth'
import * as catalogService from '@/services/catalogService'
import * as customerService from '@/services/customerService'
import * as salesService from '@/services/salesService'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

describe('POS Billing & Sales UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('adds product to cart, enforces customer for credit, calculates cash change, and renders checkout success', async () => {
    vi.spyOn(catalogService, 'fetchCategories').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          name: 'Hardware',
          description: '',
          is_active: true,
          product_count: 2,
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })
    vi.spyOn(catalogService, 'fetchProducts').mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        {
          id: 10,
          category: 1,
          category_name: 'Hardware',
          name: 'Wireless Mouse',
          sku: 'WM-100',
          barcode: '8901000001',
          description: '',
          selling_price: '500.00',
          tax_rate: '18.00',
          minimum_stock: 2,
          available_quantity: 5,
          stock_status: 'IN_STOCK',
          image: null,
          is_active: true,
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
        {
          id: 11,
          category: 1,
          category_name: 'Hardware',
          name: 'Sold Out Keyboard',
          sku: 'KB-000',
          barcode: null,
          description: '',
          selling_price: '900.00',
          tax_rate: '18.00',
          minimum_stock: 2,
          available_quantity: 0,
          stock_status: 'OUT_OF_STOCK',
          image: null,
          is_active: true,
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })
    vi.spyOn(customerService, 'fetchCustomers').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 4,
          name: 'Rohan Deshmukh',
          phone: '+919820012345',
          email: 'rohan@example.com',
          address: 'Pune',
          gst_number: '',
          is_active: true,
          invoice_count: 0,
          total_purchases: '0.00',
          total_payments: '0.00',
          total_returns: '0.00',
          outstanding_amount: '0.00',
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })
    vi.spyOn(salesService, 'quoteSaleCart').mockResolvedValue({
      currency: 'INR',
      tax_enabled: true,
      tax_label: 'Tax',
      subtotal: '500.00',
      discount_amount: '0.00',
      taxable_amount: '500.00',
      tax_amount: '90.00',
      total_amount: '590.00',
      lines: [
        {
          product: 10,
          product_name: 'Wireless Mouse',
          product_sku: 'WM-100',
          available_quantity: 5,
          quantity: 1,
          unit_price: '500.00',
          line_subtotal: '500.00',
          line_discount: '0.00',
          allocated_invoice_discount: '0.00',
          total_discount: '0.00',
          taxable_amount: '500.00',
          tax_rate: '18.00',
          tax_amount: '90.00',
          line_total: '590.00',
        },
      ],
    })
    const checkoutSpy = vi.spyOn(salesService, 'checkoutSale').mockResolvedValue({
      id: 99,
      invoice_number: 'INV-0099',
      customer: null,
      customer_name: 'Walk-in Customer',
      subtotal: '500.00',
      discount_amount: '0.00',
      tax_amount: '90.00',
      total_amount: '590.00',
      amount_paid: '590.00',
      outstanding_amount: '0.00',
      payment_methods: ['CASH'],
      status: 'PAID',
      item_count: 1,
      created_by_name: 'Cashier',
      created_at: '2026-12-13T00:10:00+05:30',
      updated_at: '2026-12-13T00:10:00+05:30',
      customer_snapshot: { walk_in: true, name: 'Walk-in Customer' },
      business_snapshot: { name: 'Apex Retail', currency: 'INR' },
      cash_received: '1000.00',
      change_amount: '410.00',
      credit_applied: '0.00',
      refunded_amount: '0.00',
      eligible_refundable_amount: '590.00',
      notes: '',
      items: [],
      payments: [],
      invoice_pdf_url: '/api/v1/sales/99/invoice/',
      invoice_pdf_generated: true,
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <PosBillingPage />
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Wireless Mouse')).toBeInTheDocument()
    })
    expect(screen.getByText('Out of stock')).toBeInTheDocument()

    // Add Wireless Mouse to cart
    const addButtons = screen.getAllByRole('button', { name: /add/i })
    fireEvent.click(addButtons[0])

    await waitFor(() => {
      expect(screen.getAllByText(/590\.00/).length).toBeGreaterThanOrEqual(1)
    })

    // Switching to Credit on Walk-in Customer warns and blocks checkout
    fireEvent.click(screen.getByRole('button', { name: 'Credit' }))
    expect(
      screen.getByText(/credit and partial-payment sales require/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /complete sale/i })).toBeDisabled()

    // Switch back to Cash, enter Cash Received 1000 -> Change Amount 410.00
    fireEvent.click(screen.getByRole('button', { name: 'Cash' }))
    fireEvent.change(screen.getByLabelText(/cash received/i), {
      target: { value: '1000' },
    })
    expect(screen.getByText(/410\.00/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /complete sale/i }))

    await waitFor(() => {
      expect(screen.getByText('Sale Completed Successfully')).toBeInTheDocument()
    })
    expect(checkoutSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByText('INV-0099')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /print preview/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /new sale/i })).toBeInTheDocument()
  })

  it('renders SalesListPage with invoice status and download actions', async () => {
    vi.spyOn(useAuthModule, 'useAuth').mockReturnValue({
      auth: null,
      isLoading: false,
      isAuthenticated: true,
      sessionExpired: false,
      clearSessionExpired: vi.fn(),
      setAuthContext: vi.fn(),
      logout: vi.fn(),
      isLoggingOut: false,
      switchBusiness: vi.fn(),
      isSwitchingBusiness: false,
      hasPermission: () => true,
    })
    vi.spyOn(salesService, 'fetchSalesStats').mockResolvedValue({
      total_sales_count: 1,
      total_sales_amount: '1180.00',
      paid_count: 0,
      partially_paid_count: 1,
      unpaid_count: 0,
      voided_count: 0,
      total_collected: '500.00',
      total_outstanding: '680.00',
    })
    vi.spyOn(salesService, 'fetchSales').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 42,
          invoice_number: 'INV-0042',
          customer: 4,
          customer_name: 'Rohan Deshmukh',
          subtotal: '1000.00',
          discount_amount: '0.00',
          tax_amount: '180.00',
          total_amount: '1180.00',
          amount_paid: '500.00',
          outstanding_amount: '680.00',
          payment_methods: ['UPI'],
          status: 'PARTIALLY_PAID',
          item_count: 2,
          created_by_name: 'Owner',
          created_at: '2026-12-13T00:05:00+05:30',
        },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/sales']}>
            <Routes>
              <Route path="/sales" element={<SalesListPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('INV-0042')).toBeInTheDocument()
    })
    expect(screen.getByText('Rohan Deshmukh')).toBeInTheDocument()
    expect(screen.getAllByText(/680\.00/).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByTitle('Record payment')).toBeInTheDocument()
    expect(screen.getByTitle('Process return')).toBeInTheDocument()
  })
})
