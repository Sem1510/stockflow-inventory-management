import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { ThemeProvider } from '@/components/ThemeProvider'
import { AuditLogsPage } from '@/features/audit/AuditLogsPage'
import { EmployeesPage } from '@/features/employees/EmployeesPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { AuthProvider } from '@/hooks/useAuth'
import * as adminService from '@/services/adminService'
import * as authService from '@/services/authService'
import type { AuthContextResponse } from '@/types/auth'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

function buildAuthContext(role: 'OWNER' | 'CASHIER'): AuthContextResponse {
  return {
    user: {
      id: 10,
      name: role === 'OWNER' ? 'Asha Owner' : 'Ravi Cashier',
      email: role === 'OWNER' ? 'asha@fresh.example' : 'ravi@fresh.example',
      phone: '+919800012345',
      is_active: true,
      is_platform_admin: false,
      last_login: null,
    },
    active_business: {
      id: 1,
      name: 'Fresh Mart Retail',
      slug: 'fresh-mart-retail',
      email: 'hello@fresh.example',
      phone: '+919800012345',
      address: 'MG Road, Bengaluru',
      gst_number: '29AABCU9603R1ZM',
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
    permissions:
      role === 'OWNER'
        ? {
            view_dashboard: true,
            manage_employees: true,
            manage_settings: true,
            view_audit_logs: true,
          }
        : {
            view_dashboard: true,
            use_pos: true,
          },
  }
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

describe('Employees, Settings, and Audit Logs pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('renders EmployeesPage list, invite dialog validation, and deactivation confirm', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(buildAuthContext('OWNER'))
    vi.spyOn(adminService, 'fetchEmployees').mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          user_id: 10,
          name: 'Asha Owner',
          email: 'asha@fresh.example',
          phone: '+919800012345',
          role: 'OWNER',
          role_label: 'Business Owner',
          status: 'ACTIVE',
          status_label: 'Active',
          user_is_active: true,
          last_login: null,
          joined_at: '2026-12-12T10:00:00+05:30',
          created_at: '2026-12-12T10:00:00+05:30',
          updated_at: '2026-12-12T10:00:00+05:30',
        },
        {
          id: 2,
          user_id: 11,
          name: 'Kiran Cashier',
          email: 'kiran@fresh.example',
          phone: '',
          role: 'CASHIER',
          role_label: 'Cashier',
          status: 'ACTIVE',
          status_label: 'Active',
          user_is_active: true,
          last_login: null,
          joined_at: '2026-12-12T11:00:00+05:30',
          created_at: '2026-12-12T11:00:00+05:30',
          updated_at: '2026-12-12T11:00:00+05:30',
        },
      ],
    })
    const inviteSpy = vi.spyOn(adminService, 'inviteEmployee').mockResolvedValue({
      id: 3,
      user_id: 12,
      name: 'Priya Nair',
      email: 'priya@fresh.example',
      phone: '',
      role: 'MANAGER',
      role_label: 'Manager',
      status: 'INVITED',
      status_label: 'Invited',
      user_is_active: true,
      last_login: null,
      joined_at: '2026-12-13T09:00:00+05:30',
      created_at: '2026-12-13T09:00:00+05:30',
      updated_at: '2026-12-13T09:00:00+05:30',
    })
    const updateSpy = vi.spyOn(adminService, 'updateEmployee').mockResolvedValue({
      id: 2,
      user_id: 11,
      name: 'Kiran Cashier',
      email: 'kiran@fresh.example',
      phone: '',
      role: 'CASHIER',
      role_label: 'Cashier',
      status: 'SUSPENDED',
      status_label: 'Suspended',
      user_is_active: true,
      last_login: null,
      joined_at: '2026-12-12T11:00:00+05:30',
      created_at: '2026-12-12T11:00:00+05:30',
      updated_at: '2026-12-13T09:05:00+05:30',
    })

    renderWithProviders(<EmployeesPage />, '/employees')

    await waitFor(() => {
      expect(screen.getByText('Kiran Cashier')).toBeInTheDocument()
    })

    // Open Invite dialog and submit
    fireEvent.click(screen.getByRole('button', { name: /invite employee/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Priya Nair' } })
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'priya@fresh.example' },
    })
    fireEvent.change(screen.getByLabelText(/assign role/i), { target: { value: 'MANAGER' } })
    fireEvent.click(screen.getByRole('button', { name: /send invitation/i }))

    await waitFor(() => {
      expect(inviteSpy).toHaveBeenCalledWith({
        name: 'Priya Nair',
        email: 'priya@fresh.example',
        phone: '',
        role: 'MANAGER',
      })
    })

    // Deactivate confirmation dialog for Kiran Cashier
    const deactivateButtons = screen.getAllByRole('button', { name: /^deactivate$/i })
    fireEvent.click(deactivateButtons[1])
    expect(screen.getByText(/revoke\/suspend business access for kiran cashier/i)).toBeInTheDocument()
    const allDeactivateAfterOpen = screen.getAllByRole('button', { name: /^deactivate$/i })
    fireEvent.click(allDeactivateAfterOpen[allDeactivateAfterOpen.length - 1])

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(2, { status: 'SUSPENDED' })
    })
  })

  it('renders all 5 tabs on SettingsPage for Business Owner and updates invoice/appearance preferences', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(buildAuthContext('OWNER'))
    vi.spyOn(adminService, 'fetchBusinessSettings').mockResolvedValue({
      business: {
        id: 1,
        name: 'Fresh Mart Retail',
        slug: 'fresh-mart-retail',
        email: 'hello@fresh.example',
        phone: '+919800012345',
        address: 'MG Road, Bengaluru',
        gst_number: '29AABCU9603R1ZM',
        currency: 'INR',
        logo: null,
        is_active: true,
      },
      settings: {
        invoice_prefix: 'FM',
        invoice_sequence: 14,
        invoice_footer: 'Thank you for shopping with us!',
        tax_enabled: true,
        prices_include_tax: false,
        default_tax_rate: '18.00',
        tax_label: 'GST',
        timezone: 'Asia/Kolkata',
        preferences: {
          invoice: {
            show_logo_on_invoice: true,
            receipt_layout: 'a4',
          },
          appearance: {
            theme_mode: 'light',
            sidebar_collapsed: false,
          },
          notifications: {
            low_stock_alerts: true,
            purchase_alerts: true,
            outstanding_payment_alerts: true,
          },
        },
        updated_at: '2026-12-13T08:00:00+05:30',
      },
    })
    vi.spyOn(adminService, 'fetchNotifications').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 9,
          notification_type: 'LOW_STOCK',
          product: 4,
          product_name: 'Basmati Rice 5kg',
          message: 'Basmati Rice 5kg is below minimum stock level.',
          is_read: false,
          is_resolved: false,
          created_at: '2026-12-13T08:30:00+05:30',
        },
      ],
    })
    vi.spyOn(adminService, 'fetchActiveSessions').mockResolvedValue({
      results: [
        {
          session_hint: 'abc1...ef89',
          is_current: true,
          active_business_id: 1,
          expire_date: '2026-12-27T08:00:00+05:30',
        },
      ],
    })
    const updateSettingsSpy = vi.spyOn(adminService, 'updateBusinessSettings').mockResolvedValue({
      business: {
        id: 1,
        name: 'Fresh Mart Retail',
        slug: 'fresh-mart-retail',
        email: 'hello@fresh.example',
        phone: '+919800012345',
        address: 'MG Road, Bengaluru',
        gst_number: '29AABCU9603R1ZM',
        currency: 'INR',
        logo: null,
        is_active: true,
      },
      settings: {
        invoice_prefix: 'FM26',
        invoice_sequence: 14,
        invoice_footer: 'Thank you for shopping with us!',
        tax_enabled: true,
        prices_include_tax: false,
        default_tax_rate: '18.00',
        tax_label: 'GST',
        timezone: 'Asia/Kolkata',
        preferences: {
          invoice: { show_logo_on_invoice: true, receipt_layout: 'a4' },
          appearance: { theme_mode: 'light', sidebar_collapsed: false },
          notifications: {
            low_stock_alerts: true,
            purchase_alerts: true,
            outstanding_payment_alerts: true,
          },
        },
        updated_at: '2026-12-13T09:00:00+05:30',
      },
    })

    renderWithProviders(<SettingsPage />, '/settings')

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /business profile/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('tab', { name: /invoice settings/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /appearance/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /notifications/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /account & security/i })).toBeInTheDocument()

    // Invoice Settings tab
    fireEvent.click(screen.getByRole('tab', { name: /invoice settings/i }))
    await waitFor(() => {
      expect(screen.getByLabelText(/invoice prefix/i)).toHaveValue('FM')
    })
    fireEvent.change(screen.getByLabelText(/invoice prefix/i), { target: { value: 'FM26' } })
    fireEvent.click(screen.getByRole('button', { name: /save invoice settings/i }))
    await waitFor(() => {
      expect(updateSettingsSpy).toHaveBeenCalled()
    })

    // Appearance tab toggles theme + collapsed sidebar
    fireEvent.click(screen.getByRole('tab', { name: /appearance/i }))
    fireEvent.click(screen.getByRole('button', { name: /dark mode/i }))
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    // Notifications tab shows alert feed
    fireEvent.click(screen.getByRole('tab', { name: /notifications/i }))
    await waitFor(() => {
      expect(screen.getByText(/basmati rice 5kg is below minimum stock level/i)).toBeInTheDocument()
    })

    // Account & Security tab shows active session
    fireEvent.click(screen.getByRole('tab', { name: /account & security/i }))
    await waitFor(() => {
      expect(screen.getByText('Current Session')).toBeInTheDocument()
    })
  })

  it('hides owner-only Settings tabs for Cashier and keeps Appearance + Account & Security', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(buildAuthContext('CASHIER'))
    vi.spyOn(adminService, 'fetchActiveSessions').mockResolvedValue({ results: [] })

    renderWithProviders(<SettingsPage />, '/settings')

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /account & security/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('tab', { name: /appearance/i })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /business profile/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /invoice settings/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /notifications/i })).not.toBeInTheDocument()
  })

  it('renders AuditLogsPage entries with action badges and old/new diffs', async () => {
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue(buildAuthContext('OWNER'))
    vi.spyOn(adminService, 'fetchAuditLogFilters').mockResolvedValue({
      actions: ['SETTINGS_UPDATED', 'EMPLOYEE_ROLE_CHANGED'],
      users: [{ id: 10, name: 'Asha Owner', email: 'asha@fresh.example' }],
    })
    vi.spyOn(adminService, 'fetchAuditLogs').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 50,
          user: 10,
          user_name: 'Asha Owner',
          user_email: 'asha@fresh.example',
          action: 'SETTINGS_UPDATED',
          entity_type: 'BusinessSettings',
          entity_id: '1',
          old_values: { invoice_prefix: 'FM' },
          new_values: { invoice_prefix: 'FM26' },
          created_at: '2026-12-13T09:15:00+05:30',
        },
      ],
    })

    renderWithProviders(<AuditLogsPage />, '/audit-logs')

    await waitFor(() => {
      expect(screen.getByText('BusinessSettings #1')).toBeInTheDocument()
    })
    expect(screen.getByText(/FM26/)).toBeInTheDocument()
    expect(screen.getByText('asha@fresh.example')).toBeInTheDocument()
  })
})
