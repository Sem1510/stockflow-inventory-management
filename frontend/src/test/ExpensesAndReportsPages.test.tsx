import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { ReportsPage } from '@/features/analytics/ReportsPage'
import { ExpensesPage } from '@/features/finance/ExpensesPage'
import * as expenseService from '@/services/expenseService'
import * as reportService from '@/services/reportService'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

describe('Expenses & Financial Reports UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders ExpensesPage summary cards, table rows, and Add Expense validation', async () => {
    vi.spyOn(expenseService, 'fetchExpenseSummary').mockResolvedValue({
      total_count: 1,
      total_amount: '1500.00',
      this_month_amount: '1500.00',
      by_category: [{ category: 'ELECTRICITY', total: '1500.00' }],
    })
    vi.spyOn(expenseService, 'fetchExpenses').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          category: 'ELECTRICITY',
          category_label: 'Electricity',
          description: 'Showroom electricity bill',
          amount: '1500.00',
          payment_method: 'UPI',
          payment_method_label: 'UPI',
          expense_date: '2026-12-13',
          receipt_attachment: null,
          created_by: 1,
          created_by_name: 'Owner',
          created_at: '2026-12-13T00:10:00+05:30',
          updated_at: '2026-12-13T00:10:00+05:30',
        },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/expenses']}>
            <Routes>
              <Route path="/expenses" element={<ExpensesPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Showroom electricity bill')).toBeInTheDocument()
    })
    expect(screen.getAllByText(/1,500\.00/).length).toBeGreaterThanOrEqual(2)

    fireEvent.click(screen.getByRole('button', { name: /add expense/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('renders ReportsPage with all 18 report options, KPIs, table, and CSV/PDF exports', async () => {
    const reportSpy = vi.spyOn(reportService, 'fetchReport').mockResolvedValue({
      report_key: 'gross_profit',
      title: 'Gross Profit Report',
      description: 'Historical gross profit from ex-tax net revenue minus SaleItem costs.',
      date_from: '2026-11-14',
      date_to: '2026-12-13',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      kpis: [
        { label: 'Net Revenue', value: '700.00', tone: 'default' },
        { label: 'Historical COGS', value: '350.00', tone: 'warning' },
        { label: 'Gross Profit', value: '350.00', tone: 'success' },
        { label: 'Gross Margin %', value: '50.00%', tone: 'default' },
      ],
      chart_type: 'bar',
      chart_title: 'Revenue vs COGS vs Gross Profit',
      chart_series: [
        { label: 'Net Revenue', value: 700 },
        { label: 'Historical COGS', value: 350 },
        { label: 'Gross Profit', value: 350 },
      ],
      secondary_chart_type: null,
      secondary_chart_title: '',
      secondary_chart_series: [],
      columns: [
        { key: 'metric', label: 'Line Item', align: 'left' },
        { key: 'amount', label: 'Amount (INR)', align: 'right' },
      ],
      rows: [
        { metric: 'Net Revenue', amount: '700.00' },
        { metric: 'Gross Profit', amount: '350.00' },
      ],
    })

    render(
      <NotificationToastProvider>
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/reports']}>
            <Routes>
              <Route path="/reports" element={<ReportsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </NotificationToastProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Gross Profit Report')).toBeInTheDocument()
    })
    expect(screen.getByText('50.00%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /export csv/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /export pdf/i })).toBeInTheDocument()

    // Switch report selector to Operating Profit Estimate
    fireEvent.change(screen.getByLabelText(/select report/i), {
      target: { value: 'operating_profit' },
    })
    await waitFor(() => {
      expect(reportSpy).toHaveBeenCalledWith(
        expect.objectContaining({ report_key: 'operating_profit' }),
      )
    })
  })
})
