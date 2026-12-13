import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { ThemeProvider } from '@/components/ThemeProvider'
import { ProductsPage } from '@/features/catalog/ProductsPage'
import { SmartRestockingPage } from '@/features/inventory/SmartRestockingPage'
import { PosBillingPage } from '@/features/sales/PosBillingPage'
import { AuthProvider } from '@/hooks/useAuth'
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout'
import * as adminService from '@/services/adminService'
import * as authService from '@/services/authService'
import * as catalogService from '@/services/catalogService'
import * as customerService from '@/services/customerService'
import * as dashboardService from '@/services/dashboardService'
import * as procurementService from '@/services/procurementService'
import * as restockingService from '@/services/restockingService'
import * as salesService from '@/services/salesService'
import type { AuthContextResponse } from '@/types/auth'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

const OWNER_AUTH: AuthContextResponse = {
  user: {
    id: 1,
    name: 'Asha Owner',
    email: 'asha@fresh.example',
    phone: '+919800012345',
    is_active: true,
    is_platform_admin: false,
    last_login: null,
  },
  active_business: {
    id: 1,
    name: 'Fresh Mart',
    slug: 'fresh-mart',
    email: 'asha@fresh.example',
    phone: '+919800012345',
    address: 'Bengaluru',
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
    view_products: true,
    manage_products: true,
    manage_inventory: true,
    manage_restocking: true,
    manage_purchases: true,
    use_pos: true,
    view_notifications: true,
  },
}

function renderWithProviders(ui: React.ReactElement, initialPath = '/') {
  return render(
    <ThemeProvider>
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <AuthProvider>
            <MemoryRouter initialEntries={[initialPath]}>
              <Routes>
                <Route path="*" element={ui} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>
      </NotificationToastProvider>
    </ThemeProvider>,
  )
}

describe('Smart Restocking, Barcode Scanning, Labels & Interactive Notifications', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('renders SmartRestockingPage calculations, confirmation PO flow, and Pandas MAE forecast tab', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(OWNER_AUTH)
    vi.spyOn(restockingService, 'fetchSmartRestocking').mockResolvedValue({
      parameters: {
        lookback_days: 30,
        coverage_days: 30,
        safety_stock_days: 3,
        default_lead_time_days: 3,
        timezone: 'Asia/Kolkata',
        currency: 'INR',
      },
      summary: {
        total_products: 2,
        out_of_stock_count: 0,
        critical_count: 1,
        warning_count: 0,
        low_history_count: 1,
        needs_reorder_count: 1,
        total_suggested_units: 26,
        estimated_reorder_cost: '10400.00',
      },
      results: [
        {
          product_id: 5,
          name: 'Basmati Rice 5kg',
          sku: 'RICE-5',
          barcode: '8901234567890',
          category_name: 'Groceries',
          current_stock: 2,
          incoming_stock: 5,
          effective_stock: 7,
          minimum_stock: 5,
          units_sold_lookback: 30,
          sales_orders_count: 5,
          avg_daily_sales: '1.00',
          supplier_id: 9,
          supplier_name: 'Metro Wholesale',
          lead_time_days: 4,
          lead_time_source: 'supplier',
          safety_stock: 3,
          reorder_point: 7,
          estimated_days_until_stockout: 2.0,
          projected_days_with_incoming: 7.0,
          suggested_purchase_quantity: 26,
          purchase_price: '400.00',
          tax_rate: '0.00',
          estimated_order_cost: '10400.00',
          stock_risk: 'CRITICAL',
          has_sufficient_history: true,
          history_note: '30 unit(s) sold across 5 order(s) in 30d.',
        },
        {
          product_id: 6,
          name: 'Artisan Honey',
          sku: 'HON-1',
          barcode: '',
          category_name: 'Groceries',
          current_stock: 8,
          incoming_stock: 0,
          effective_stock: 8,
          minimum_stock: 5,
          units_sold_lookback: 0,
          sales_orders_count: 0,
          avg_daily_sales: '0.00',
          supplier_id: null,
          supplier_name: null,
          lead_time_days: 3,
          lead_time_source: 'default',
          safety_stock: 5,
          reorder_point: 5,
          estimated_days_until_stockout: null,
          projected_days_with_incoming: null,
          suggested_purchase_quantity: 0,
          purchase_price: '200.00',
          tax_rate: '0.00',
          estimated_order_cost: '0.00',
          stock_risk: 'LOW_HISTORY',
          has_sufficient_history: false,
          history_note: 'No completed sales in the last 30 day(s).',
        },
      ],
    })
    vi.spyOn(procurementService, 'fetchSuppliers').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 9,
          name: 'Metro Wholesale',
          company_name: 'Metro Wholesale Pvt Ltd',
          phone: '9800011122',
          email: 'orders@metro.example',
          address: 'Pune',
          gst_number: '',
          delivery_lead_time_days: 4,
          is_active: true,
          purchase_count: 1,
          documented_liability: '0.00',
          total_paid: '0.00',
          outstanding_balance: '0.00',
          created_at: '2026-12-10T10:00:00+05:30',
          updated_at: '2026-12-10T10:00:00+05:30',
        },
      ],
    })
    const createPoSpy = vi.spyOn(procurementService, 'createPurchaseOrder').mockResolvedValue({
      id: 42,
      supplier: 9,
      supplier_name: 'Metro Wholesale',
      supplier_company: 'Metro Wholesale Pvt Ltd',
      purchase_number: 'PO-0042',
      supplier_invoice_number: '',
      subtotal: '10400.00',
      tax_amount: '0.00',
      total_amount: '10400.00',
      documented_liability: '0.00',
      paid_total: '0.00',
      remaining_payable: '0.00',
      status: 'ORDERED',
      order_date: '2026-12-13',
      expected_date: null,
      item_count: 1,
      notes: '',
      created_by_name: 'Asha Owner',
      items: [],
      goods_receipts: [],
      payments: [],
      created_at: '2026-12-13T10:00:00+05:30',
      updated_at: '2026-12-13T10:00:00+05:30',
    })
    vi.spyOn(catalogService, 'fetchProducts').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(restockingService, 'fetchDemandForecast').mockResolvedValue({
      scope: {
        product_id: null,
        label: 'All Active Store Products',
        lookback_days: 90,
        horizon_days: 14,
        window: 7,
        alpha: 0.3,
        timezone: 'Asia/Kolkata',
      },
      sufficient_history: true,
      history_summary: {
        span_days: 30,
        active_sale_days: 22,
        total_units_observed: 65,
        train_days: 24,
        test_days: 6,
        reason: 'Evaluated on 24 training days and 6 chronological test days.',
      },
      evaluation: {
        selected_model: 'exponential_smoothing',
        selected_model_label: 'Exponential Smoothing (alpha=0.30)',
        baseline_label: 'Training Period Mean Baseline',
        baseline_mae: 1.45,
        moving_average_mae: 1.22,
        exponential_smoothing_mae: 1.1,
        selected_model_mae: 1.1,
        mae_improvement_vs_baseline: 0.35,
        beats_baseline: true,
        projected_daily_units: 2.5,
        projected_horizon_total_units: 35,
      },
      series: [
        {
          date: '2026-12-12',
          label: '12 Dec',
          actual: 3,
          predicted: 2.4,
          baseline: 2.1,
          forecast: null,
          split: 'test',
        },
        {
          date: '2026-12-14',
          label: '14 Dec',
          actual: null,
          predicted: null,
          baseline: 2.1,
          forecast: 2.5,
          split: 'forecast',
        },
      ],
      forecast: [],
      limitations: ['Forecasts rely strictly on completed historical sales inside StockFlow.'],
    })

    renderWithProviders(<SmartRestockingPage />, '/restocking')

    await waitFor(() => {
      expect(screen.getByText('Basmati Rice 5kg')).toBeInTheDocument()
    })
    expect(screen.getByText('Insufficient data')).toBeInTheDocument()

    // Click Create PO -> must open confirmation dialog first
    const createBtns = screen.getAllByRole('button', { name: /create po/i })
    fireEvent.click(createBtns[0])
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText(/confirm purchase order from restocking plan/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /confirm & create purchase order/i }))
    await waitFor(() => {
      expect(createPoSpy).toHaveBeenCalled()
    })

    // Switch to Demand Forecasting tab
    fireEvent.click(screen.getByRole('tab', { name: /demand forecasting/i }))
    await waitFor(() => {
      expect(screen.getByText('Exponential Smoothing (alpha=0.30)')).toBeInTheDocument()
    })
    expect(screen.getByText('1.1 units/d')).toBeInTheDocument()
    expect(screen.getByText('1.45 units/d')).toBeInTheDocument()
  })

  it('supports dedicated USB barcode scan lookup and adding product to POS cart', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(OWNER_AUTH)
    vi.spyOn(catalogService, 'fetchProducts').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(catalogService, 'fetchCategories').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(customerService, 'fetchCustomers').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    const lookupSpy = vi.spyOn(catalogService, 'lookupProductByBarcode').mockResolvedValue({
      id: 77,
      name: 'Filter Coffee 250g',
      sku: 'FC-250',
      barcode: '8909998887771',
      category: 1,
      category_name: 'Beverages',
      description: '',
      selling_price: '240.00',
      tax_rate: '5.00',
      minimum_stock: 5,
      available_quantity: 18,
      stock_status: 'IN_STOCK',
      image: null,
      is_active: true,
      created_at: '2026-12-10T10:00:00+05:30',
      updated_at: '2026-12-10T10:00:00+05:30',
    })
    vi.spyOn(salesService, 'quoteSaleCart').mockResolvedValue({
      currency: 'INR',
      tax_enabled: true,
      tax_label: 'GST',
      subtotal: '240.00',
      discount_amount: '0.00',
      taxable_amount: '240.00',
      tax_amount: '12.00',
      total_amount: '252.00',
      lines: [
        {
          product: 77,
          product_name: 'Filter Coffee 250g',
          product_sku: 'FC-250',
          available_quantity: 18,
          quantity: 1,
          unit_price: '240.00',
          line_subtotal: '240.00',
          line_discount: '0.00',
          allocated_invoice_discount: '0.00',
          total_discount: '0.00',
          taxable_amount: '240.00',
          tax_rate: '5.00',
          tax_amount: '12.00',
          line_total: '252.00',
        },
      ],
    })

    renderWithProviders(<PosBillingPage />, '/pos')

    const scannerInput = screen.getByLabelText(/scan barcode with usb scanner/i)
    fireEvent.change(scannerInput, { target: { value: '8909998887771' } })
    fireEvent.submit(scannerInput.closest('form')!)

    await waitFor(() => {
      expect(lookupSpy).toHaveBeenCalledWith('8909998887771')
    })
    await waitFor(() => {
      expect(screen.getAllByText('Filter Coffee 250g').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('opens BarcodeLabelDialog on ProductsPage without inventing missing external barcodes', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(OWNER_AUTH)
    vi.spyOn(catalogService, 'fetchProducts').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 14,
          name: 'Organic Jaggery',
          sku: 'JAG-1KG',
          barcode: null,
          category: 1,
          category_name: 'Groceries',
          description: '',
          purchase_price: '70.00',
          selling_price: '95.00',
          tax_rate: '0.00',
          minimum_stock: 5,
          available_quantity: 20,
          stock_status: 'IN_STOCK',
          image: null,
          is_active: true,
          created_at: '2026-12-10T10:00:00+05:30',
          updated_at: '2026-12-10T10:00:00+05:30',
        },
      ],
    })
    vi.spyOn(catalogService, 'fetchCategories').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(catalogService, 'fetchInventoryValuation').mockResolvedValue({
      currency: 'INR',
      total_inventory_units: 20,
      total_stock_valuation: '1400.00',
      total_retail_value: '1900.00',
      in_stock_products: 1,
      low_stock_products: 0,
      out_of_stock_products: 0,
      total_active_products: 1,
    })

    renderWithProviders(<ProductsPage />, '/products')

    await waitFor(() => {
      expect(screen.getByText('Organic Jaggery')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByLabelText(/print barcode label for organic jaggery/i))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText(/internal sku code128 label/i)).toBeInTheDocument()
    expect(screen.getByText(/without fabricating registered retail barcode/i)).toBeInTheDocument()
  })

  it('supports unread badge, Mark read, and Mark all read in WorkspaceLayout Notification Bell', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(OWNER_AUTH)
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
        low_stock_items: 1,
        outstanding_payments: '0.00',
      },
      sales_performance: [],
      inventory_status: [],
      best_selling_products: [],
      recent_transactions: [],
      low_stock_alerts: [],
      notifications: {
        unread_count: 1,
        items: [
          {
            id: 99,
            type: 'PO_OVERDUE',
            reference_type: 'Purchase',
            reference_id: 42,
            action_url: '/purchases/42',
            message: 'Purchase order PO-0042 is 2 day(s) overdue.',
            is_read: false,
            is_resolved: false,
            created_at: '2026-12-13T09:00:00+05:30',
          },
        ],
      },
    })
    const markAllSpy = vi
      .spyOn(adminService, 'markAllNotificationsRead')
      .mockResolvedValue({ marked_read: 1 })
    const markReadSpy = vi.spyOn(adminService, 'markNotificationRead').mockResolvedValue({
      id: 99,
      notification_type: 'PO_OVERDUE',
      product: null,
      product_name: null,
      message: 'Purchase order PO-0042 is 2 day(s) overdue.',
      is_read: true,
      is_resolved: false,
      created_at: '2026-12-13T09:00:00+05:30',
    })

    renderWithProviders(
      <WorkspaceLayout>
        <div>Body</div>
      </WorkspaceLayout>,
      '/',
    )

    await waitFor(() => {
      expect(screen.getByText('1')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /notifications/i }))
    expect(screen.getByText(/purchase order po-0042 is 2 day\(s\) overdue/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /mark notification 99 as read/i }))
    await waitFor(() => {
      expect(markReadSpy).toHaveBeenCalledWith(99)
    })

    fireEvent.click(screen.getByRole('button', { name: /mark all read/i }))
    await waitFor(() => {
      expect(markAllSpy).toHaveBeenCalled()
    })
  })
})
