import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '@/components/ThemeProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { RegisterBusinessPage } from '@/features/auth/RegisterBusinessPage'
import { AuthProvider } from '@/hooks/useAuth'
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import { ApiError } from '@/services/apiClient'
import * as authService from '@/services/authService'
import * as dashboardService from '@/services/dashboardService'
import type { AuthContextResponse } from '@/types/auth'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

const cashierContext: AuthContextResponse = {
  user: {
    id: 2,
    name: 'Rohan Cashier',
    email: 'cashier@example.com',
    phone: '+919999900001',
    is_active: true,
    is_platform_admin: false,
    last_login: null,
  },
  active_business: {
    id: 1,
    name: 'Kiran Retail Mart',
    slug: 'kiran-retail-mart',
    email: 'owner@kiran.example',
    phone: '+919999900000',
    address: 'Pune',
    gst_number: '',
    currency: 'INR',
    is_active: true,
  },
  active_membership: {
    id: 10,
    role: 'CASHIER',
    status: 'ACTIVE',
    joined_at: '2026-12-12T10:00:00+05:30',
  },
  businesses: [
    {
      id: 1,
      name: 'Kiran Retail Mart',
      slug: 'kiran-retail-mart',
      currency: 'INR',
      role: 'CASHIER',
      membership_status: 'ACTIVE',
      joined_at: '2026-12-12T10:00:00+05:30',
    },
    {
      id: 2,
      name: 'Apex Wholesale',
      slug: 'apex-wholesale',
      currency: 'INR',
      role: 'OWNER',
      membership_status: 'ACTIVE',
      joined_at: '2026-12-12T10:00:00+05:30',
    },
  ],
  permissions: {
    view_dashboard: true,
    use_pos: true,
    view_products: true,
    manage_customers: true,
    manage_settings: false,
    manage_employees: false,
    view_audit_logs: false,
    manage_suppliers: false,
  },
}

describe('Auth pages & ProtectedRoute', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('toggles password visibility and validates LoginPage inputs', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockRejectedValue(
      new ApiError('Unauthorized', 401),
    )

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    )

    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement
    expect(passwordInput.type).toBe('password')

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(passwordInput.type).toBe('text')

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => {
      expect(screen.getByText('Enter a valid email address')).toBeInTheDocument()
      expect(screen.getByText('Password is required')).toBeInTheDocument()
    })
  })

  it('validates password mismatch on RegisterBusinessPage', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockRejectedValue(
      new ApiError('Unauthorized', 401),
    )

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/register']}>
            <Routes>
              <Route path="/register" element={<RegisterBusinessPage />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    )

    fireEvent.change(screen.getByLabelText('Owner full name'), {
      target: { value: 'Asha Patel' },
    })
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'asha@example.com' },
    })
    fireEvent.change(screen.getByLabelText('Phone'), {
      target: { value: '+919820011001' },
    })
    fireEvent.change(screen.getByLabelText('Business name'), {
      target: { value: 'Patel Mart' },
    })
    fireEvent.change(screen.getByLabelText('Business address'), {
      target: { value: 'MG Road, Pune' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'StrongPass!2026' },
    })
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'MismatchPass!2026' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Create business account' }))

    await waitFor(() => {
      expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
    })
  })

  it('redirects unauthenticated users from ProtectedRoute to /login', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockRejectedValue(
      new ApiError('Unauthorized', 401),
    )

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="/login" element={<div>Login Screen</div>} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <div>Secret Workspace</div>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Login Screen')).toBeInTheDocument()
    })
  })

  it('renders permission-filtered navigation and business switcher for Cashier', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(cashierContext)
    vi.spyOn(dashboardService, 'fetchDashboardSummary').mockResolvedValue({
      range: '30d',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      kpis: {
        total_revenue: '0.00',
        range_orders_count: 0,
        todays_sales: '0.00',
        todays_orders_count: 0,
        gross_profit: null,
        total_products: 0,
        low_stock_items: 0,
        outstanding_payments: '0.00',
      },
      sales_performance: [],
      inventory_status: [],
      best_selling_products: [],
      recent_transactions: [],
      low_stock_alerts: [],
      notifications: { unread_count: 0, items: [] },
    })

    render(
      <ThemeProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <AuthProvider>
            <MemoryRouter initialEntries={['/']}>
              <Routes>
                <Route
                  path="/"
                  element={
                    <ProtectedRoute>
                      <WorkspaceLayout>
                        <div>Workspace Body</div>
                      </WorkspaceLayout>
                    </ProtectedRoute>
                  }
                />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('POS Billing')).toBeInTheDocument()
    })
    expect(screen.getByLabelText('Select business workspace')).toBeInTheDocument()
    expect(screen.getByText('Settings')).toBeInTheDocument()
    expect(screen.queryByText('Audit Logs')).not.toBeInTheDocument()
    expect(screen.queryByText('Employees')).not.toBeInTheDocument()
    expect(screen.queryByText('Suppliers')).not.toBeInTheDocument()
  })
})
