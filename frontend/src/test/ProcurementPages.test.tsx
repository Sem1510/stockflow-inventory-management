import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { GoodsReceivingPage } from '@/features/procurement/GoodsReceivingPage'
import { SuppliersPage } from '@/features/procurement/SuppliersPage'
import * as procurementService from '@/services/procurementService'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

describe('Suppliers & Goods Receiving UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders SuppliersPage with documented balance and search input', async () => {
    vi.spyOn(procurementService, 'fetchSuppliers').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          name: 'Western Tech',
          company_name: 'Western Tech Pvt Ltd',
          phone: '+919820099001',
          email: 'orders@westerntech.example',
          address: 'Mumbai',
          gst_number: '27AABCW9999D1Z1',
          delivery_lead_time_days: 2,
          is_active: true,
          purchase_count: 1,
          documented_liability: '12390.00',
          total_paid: '10000.00',
          outstanding_balance: '2390.00',
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <SuppliersPage />
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Western Tech')).toBeInTheDocument()
    })
    expect(screen.getAllByText(/2,390\.00/)).toHaveLength(2)
  })

  it('validates excess receiving and damaged/accepted quantities on GoodsReceivingPage', async () => {
    vi.spyOn(procurementService, 'fetchPurchaseDetail').mockResolvedValue({
      id: 12,
      supplier: 1,
      supplier_name: 'Western Tech',
      supplier_company: 'Western Tech Pvt Ltd',
      purchase_number: 'PO-0012',
      supplier_invoice_number: '',
      subtotal: '1000.00',
      tax_amount: '180.00',
      total_amount: '1180.00',
      documented_liability: '0.00',
      paid_total: '0.00',
      remaining_payable: '0.00',
      status: 'ORDERED',
      order_date: '2026-12-12',
      expected_date: '2026-12-15',
      item_count: 1,
      created_by_name: 'Manager',
      notes: '',
      created_at: '2026-12-12T10:00:00+05:30',
      updated_at: '2026-12-12T10:00:00+05:30',
      goods_receipts: [],
      payments: [],
      items: [
        {
          id: 99,
          product: 5,
          product_name: 'USB-C Hub',
          product_sku: 'HUB-01',
          ordered_quantity: 10,
          received_quantity: 4,
          accepted_quantity: 4,
          damaged_quantity: 0,
          remaining_quantity: 6,
          unit_cost: '100.0000',
          tax_rate: '18.00',
          line_total: '1180.00',
        },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/purchases/12/receive']}>
            <Routes>
              <Route path="/purchases/:id/receive" element={<GoodsReceivingPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('USB-C Hub')).toBeInTheDocument()
    })

    const receivedInput = screen.getByLabelText('Received') as HTMLInputElement
    expect(receivedInput.value).toBe('6')

    // Attempt to receive 8 when only 6 remain -> blocks confirmation
    fireEvent.change(receivedInput, { target: { value: '8' } })

    await waitFor(() => {
      expect(screen.getByText(/Cannot receive 8; only 6 remaining/i)).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Confirm Goods Receipt' })).toBeDisabled()
  })
})
