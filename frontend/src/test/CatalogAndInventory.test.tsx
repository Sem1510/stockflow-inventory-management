import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { ThemeProvider } from '@/components/ThemeProvider'
import { ProductsPage } from '@/features/catalog/ProductsPage'
import { StockAdjustmentDialog } from '@/features/inventory/StockAdjustmentDialog'
import { AuthProvider } from '@/hooks/useAuth'
import * as authService from '@/services/authService'
import * as catalogService from '@/services/catalogService'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

describe('Catalog & Inventory UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows resulting stock preview and blocks negative stock in StockAdjustmentDialog', async () => {
    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <StockAdjustmentDialog
            open
            onClose={vi.fn()}
            inventories={[
              {
                id: 1,
                product_id: 10,
                product_name: 'Wireless Mouse',
                sku: 'WM-01',
                barcode: null,
                category_name: 'Electronics',
                available_quantity: 5,
                minimum_stock: 2,
                average_unit_cost: '350.0000',
                selling_price: '599.00',
                stock_valuation: '1750.00',
                stock_status: 'IN_STOCK',
                is_active: true,
                updated_at: '2026-12-12T10:00:00+05:30',
              },
            ]}
          />
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    expect(screen.getByText('5 units')).toBeInTheDocument()
    expect(screen.getByText('6 units')).toBeInTheDocument()

    // Switch to DAMAGE and enter quantity 10 (> 5 available) -> resulting -5 and button disabled
    fireEvent.change(screen.getByLabelText(/^Adjustment Type/), {
      target: { value: 'DAMAGE' },
    })
    fireEvent.change(screen.getByLabelText(/^Quantity/), {
      target: { value: '10' },
    })

    await waitFor(() => {
      expect(screen.getByText('-5 units')).toBeInTheDocument()
      expect(
        screen.getByText(/negative inventory is blocked/i),
      ).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Confirm Adjustment' })).toBeDisabled()
  })

  it('hides Add Product & purchase cost columns for Cashier on ProductsPage', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue({
      user: {
        id: 5,
        name: 'Cashier',
        email: 'cashier@test.example',
        phone: '',
        is_active: true,
        is_platform_admin: false,
        last_login: null,
      },
      active_business: {
        id: 1,
        name: 'Test Store',
        slug: 'test-store',
        email: '',
        phone: '',
        address: '',
        gst_number: '',
        currency: 'INR',
        is_active: true,
      },
      active_membership: {
        id: 5,
        role: 'CASHIER',
        status: 'ACTIVE',
        joined_at: '2026-12-12T10:00:00+05:30',
      },
      businesses: [],
      permissions: {
        view_products: true,
        manage_products: false,
        view_cost_prices: false,
        manage_inventory: false,
      },
    })

    vi.spyOn(catalogService, 'fetchCategories').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          name: 'General',
          description: '',
          is_active: true,
          product_count: 1,
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })

    vi.spyOn(catalogService, 'fetchProducts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 10,
          category: 1,
          category_name: 'General',
          name: 'Notebook',
          sku: 'NB-100',
          barcode: null,
          description: '',
          selling_price: '50.00',
          tax_rate: '5.00',
          minimum_stock: 5,
          available_quantity: 20,
          stock_status: 'IN_STOCK',
          image: null,
          is_active: true,
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })

    render(
      <ThemeProvider>
        <NotificationToastProvider>
          <QueryClientProvider client={makeQueryClient()}>
            <AuthProvider>
              <MemoryRouter>
                <ProductsPage />
              </MemoryRouter>
            </AuthProvider>
          </QueryClientProvider>
        </NotificationToastProvider>
      </ThemeProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Notebook')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: /Add Product/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Purchase')).not.toBeInTheDocument()
  })
})
