import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { CustomerDetailPage } from '@/features/customers/CustomerDetailPage'
import { CustomersPage } from '@/features/customers/CustomersPage'
import * as useAuthModule from '@/hooks/useAuth'
import * as customerService from '@/services/customerService'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

function mockAuthRole(role: 'OWNER' | 'MANAGER' | 'CASHIER' = 'OWNER') {
  vi.spyOn(useAuthModule, 'useAuth').mockReturnValue({
    auth: {
      user: {
        id: 1,
        name: 'Test User',
        email: 'user@example.com',
        phone: '+919820011001',
        is_active: true,
        is_platform_admin: false,
        last_login: null,
      },
      active_business: {
        id: 1,
        name: 'Apex Retail',
        slug: 'apex-retail',
        email: 'biz@example.com',
        phone: '+919820011001',
        address: 'Pune',
        gst_number: '',
        currency: 'INR',
        is_active: true,
      },
      active_membership: {
        id: 1,
        role,
        status: 'ACTIVE',
        joined_at: '2026-12-12T10:00:00+05:30',
      },
      businesses: [],
      permissions: { manage_customers: true, manage_payments: true },
    },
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
}

describe('Customer Management UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders CustomersPage KPIs, customer table, search, and Add Customer modal', async () => {
    mockAuthRole('OWNER')
    vi.spyOn(customerService, 'fetchCustomers').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 5,
          name: 'Rohan Deshmukh',
          phone: '+919820012345',
          email: 'rohan@example.com',
          address: 'Baner, Pune',
          gst_number: '27AABCR1234F1Z9',
          is_active: true,
          invoice_count: 2,
          total_purchases: '2500.00',
          total_payments: '1500.00',
          total_returns: '0.00',
          outstanding_amount: '1000.00',
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })
    vi.spyOn(customerService, 'fetchCustomerStats').mockResolvedValue({
      total_customers: 4,
      active_customers: 3,
      customers_with_outstanding_count: 1,
      total_outstanding_amount: '1000.00',
      walk_in_sales_count: 2,
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <CustomersPage />
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Rohan Deshmukh')).toBeInTheDocument()
    })
    expect(screen.getByText(/2 walk-in sale\(s\) supported/i)).toBeInTheDocument()
    expect(screen.getAllByText(/1,000\.00/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByTitle('Delete customer')).toBeInTheDocument()

    // Open Add Customer modal and test validation
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /create customer/i }))

    await waitFor(() => {
      expect(screen.getByText(/customer full name is required/i)).toBeInTheDocument()
    })
  })

  it('hides delete action for Cashier role while allowing customer creation', async () => {
    mockAuthRole('CASHIER')
    vi.spyOn(customerService, 'fetchCustomers').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 9,
          name: 'POS Walk-In Regular',
          phone: '+919900112233',
          email: '',
          address: '',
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
    vi.spyOn(customerService, 'fetchCustomerStats').mockResolvedValue({
      total_customers: 1,
      active_customers: 1,
      customers_with_outstanding_count: 0,
      total_outstanding_amount: '0.00',
      walk_in_sales_count: 0,
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <CustomersPage />
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('POS Walk-In Regular')).toBeInTheDocument()
    })
    expect(screen.queryByTitle('Delete customer')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add customer/i })).toBeInTheDocument()
  })

  it('renders CustomerDetailPage with transaction-derived summary and honest empty states', async () => {
    vi.spyOn(customerService, 'fetchCustomerSummary').mockResolvedValue({
      customer: {
        id: 5,
        name: 'Ananya Iyer',
        phone: null,
        email: 'ananya@example.com',
        address: 'Indiranagar, Bengaluru',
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
      financial_summary: {
        invoice_count: 0,
        total_purchases: '0.00',
        total_payments: '0.00',
        total_returns: '0.00',
        credit_adjustments: '0.00',
        outstanding_amount: '0.00',
        walk_in_supported: true,
      },
    })
    vi.spyOn(customerService, 'fetchCustomerSales').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(customerService, 'fetchCustomerPayments').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(customerService, 'fetchCustomerReturns').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/customers/5']}>
            <Routes>
              <Route path="/customers/:id" element={<CustomerDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Ananya Iyer')).toBeInTheDocument()
    })
    expect(screen.getByText('No sales or invoices yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /record payment/i })).not.toBeInTheDocument()

    // Switch to Payment History and Return History tabs
    fireEvent.click(screen.getByRole('tab', { name: /payment history/i }))
    await waitFor(() => {
      expect(screen.getByText('No customer payments recorded')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('tab', { name: /return history/i }))
    await waitFor(() => {
      expect(screen.getByText('No returns recorded')).toBeInTheDocument()
    })
  })
})
