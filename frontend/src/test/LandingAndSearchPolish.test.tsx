import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { ThemeProvider } from '@/components/ThemeProvider'
import { LandingPage } from '@/features/public/LandingPage'
import { AuthProvider } from '@/hooks/useAuth'
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout'
import * as authService from '@/services/authService'
import * as dashboardService from '@/services/dashboardService'
import * as searchService from '@/services/searchService'
import type { AuthContextResponse } from '@/types/auth'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

const DEMO_OWNER_AUTH: AuthContextResponse = {
  user: {
    id: 99,
    name: 'Demo Business Owner',
    email: 'demo.owner@stockflow.demo',
    phone: '+919000000001',
    is_active: true,
    is_platform_admin: false,
    last_login: null,
  },
  active_business: {
    id: 7,
    name: 'Apex Retail Demo Mart',
    slug: 'stockflow-demo-workspace',
    email: 'contact@demo.stockflow.local',
    phone: '+919000000001',
    address: 'Indiranagar, Bengaluru',
    gst_number: '',
    currency: 'INR',
    is_demo: true,
    is_active: true,
  },
  active_membership: {
    id: 7,
    role: 'OWNER',
    status: 'ACTIVE',
    joined_at: '2026-12-13T09:00:00+05:30',
  },
  businesses: [],
  permissions: {
    view_dashboard: true,
    view_products: true,
    use_pos: true,
    view_notifications: true,
  },
}

describe('Landing Page, Isolated Demo Entry & Global Search', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('renders required LandingPage copy, FAQ toggle, and triggers isolated Explore Demo', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(DEMO_OWNER_AUTH)
    const demoSpy = vi.spyOn(authService, 'enterDemoWorkspace').mockResolvedValue(DEMO_OWNER_AUTH)

    render(
      <ThemeProvider>
        <NotificationToastProvider>
          <QueryClientProvider client={makeQueryClient()}>
            <AuthProvider>
              <MemoryRouter initialEntries={['/home']}>
                <Routes>
                  <Route path="/home" element={<LandingPage />} />
                  <Route path="/" element={<div>Demo Dashboard Ready</div>} />
                </Routes>
              </MemoryRouter>
            </AuthProvider>
          </QueryClientProvider>
        </NotificationToastProvider>
      </ThemeProvider>,
    )

    expect(
      screen.getByRole('heading', { name: 'Manage your inventory. Simplify your billing.' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'A smarter way to manage stock, sales, purchases and profits — all in one place.',
      ),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Get Started/i }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByRole('link', { name: /Sign In/i }).length).toBeGreaterThanOrEqual(1)

    fireEvent.click(screen.getAllByRole('button', { name: 'Explore Demo' })[0])
    await waitFor(() => {
      expect(demoSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('renders isolated demo banner and live global search results inside WorkspaceLayout', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(DEMO_OWNER_AUTH)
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
    const searchSpy = vi.spyOn(searchService, 'fetchGlobalSearch').mockResolvedValue({
      query: 'Basmati',
      results: [
        {
          type: 'product',
          id: 1,
          title: 'Demo Basmati Rice 5kg',
          subtitle: 'SKU DM-RICE-5K · 42 in stock · INR 520.00',
          url: '/products?search=DM-RICE-5K',
        },
      ],
    })

    render(
      <ThemeProvider>
        <NotificationToastProvider>
          <QueryClientProvider client={makeQueryClient()}>
            <AuthProvider>
              <MemoryRouter initialEntries={['/']}>
                <Routes>
                  <Route
                    path="/"
                    element={
                      <WorkspaceLayout>
                        <div>Workspace Content</div>
                      </WorkspaceLayout>
                    }
                  />
                </Routes>
              </MemoryRouter>
            </AuthProvider>
          </QueryClientProvider>
        </NotificationToastProvider>
      </ThemeProvider>,
    )

    await waitFor(() => {
      expect(
        screen.getByText(/Isolated Demo Workspace \(Apex Retail Demo Mart\)/i),
      ).toBeInTheDocument()
    })

    const searchInput = screen.getByLabelText('Global module search')
    fireEvent.focus(searchInput)
    fireEvent.change(searchInput, { target: { value: 'Basmati' } })

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith('Basmati')
      expect(screen.getByText('Demo Basmati Rice 5kg')).toBeInTheDocument()
    })
  })
})
