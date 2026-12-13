import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Pagination } from '@/components/shared/Pagination'
import { ThemeProvider, useTheme } from '@/components/ThemeProvider'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { AuthProvider } from '@/hooks/useAuth'
import * as authService from '@/services/authService'
import * as dashboardService from '@/services/dashboardService'

function ThemeTester() {
  const { theme, setTheme } = useTheme()
  return (
    <div>
      <span>current:{theme}</span>
      <button type="button" onClick={() => setTheme('dark')}>
        Dark
      </button>
    </div>
  )
}

describe('Dashboard & shared enterprise components', () => {
  it('switches light/dark/system theme cleanly via ThemeProvider', () => {
    window.localStorage.removeItem('stockflow-theme')
    render(
      <ThemeProvider>
        <ThemeTester />
      </ThemeProvider>,
    )
    expect(screen.getByText('current:light')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(screen.getByText('current:dark')).toBeInTheDocument()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('renders Pagination counts and ConfirmDialog actions', () => {
    const onPage = vi.fn()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <div>
        <Pagination page={2} pageSize={25} totalCount={60} onPageChange={onPage} />
        <ConfirmDialog
          open
          title="Delete item"
          description="Confirm removal"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </div>,
    )

    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPage).toHaveBeenCalledWith(3)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('renders honest empty states on DashboardPage when business has no transactions', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue({
      user: {
        id: 1,
        name: 'Owner User',
        email: 'owner@fresh.example',
        phone: '+919800012345',
        is_active: true,
        is_platform_admin: false,
        last_login: null,
      },
      active_business: {
        id: 1,
        name: 'Fresh Store',
        slug: 'fresh-store',
        email: 'owner@fresh.example',
        phone: '+919800012345',
        address: 'Pune',
        gst_number: '',
        currency: 'INR',
        is_active: true,
      },
      active_membership: {
        id: 1,
        role: 'OWNER',
        status: 'ACTIVE',
        joined_at: '2026-12-12T10:00:00+05:30',
      },
      businesses: [],
      permissions: {
        view_dashboard: true,
        use_pos: true,
        manage_products: true,
      },
    })

    vi.spyOn(dashboardService, 'fetchDashboardSummary').mockResolvedValue({
      range: '30d',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      kpis: {
        total_revenue: '0.00',
        range_orders_count: 0,
        todays_sales: '0.00',
        todays_orders_count: 0,
        gross_profit: '0.00',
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

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <MemoryRouter>
              <DashboardPage />
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('No sales recorded in this period')).toBeInTheDocument()
    })
    expect(screen.getByText('No products in catalog yet')).toBeInTheDocument()
    expect(screen.getByText('No product sales yet')).toBeInTheDocument()
    expect(screen.getByText('No transactions yet')).toBeInTheDocument()
    expect(screen.getByText('All stock levels healthy')).toBeInTheDocument()
  })
})
