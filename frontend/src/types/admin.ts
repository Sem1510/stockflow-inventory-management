import type { BusinessRole } from '@/types/auth'

export type MembershipStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED'

export interface EmployeeMembership {
  id: number
  user_id: number
  name: string
  email: string
  phone: string
  role: BusinessRole
  role_label: string
  status: MembershipStatus
  status_label: string
  user_is_active: boolean
  last_login: string | null
  joined_at: string
  created_at: string
  updated_at: string
}

export interface EmployeeInvitePayload {
  name: string
  email: string
  phone?: string
  role: BusinessRole
}

export interface EmployeeActivityEntry {
  id: number
  action: string
  entity_type: string
  entity_id: string
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  created_at: string
}

export interface BusinessSettingsPreferences {
  invoice: {
    show_logo_on_invoice: boolean
    receipt_layout: 'a4' | 'thermal'
  }
  appearance: {
    theme_mode: 'light' | 'dark' | 'system'
    sidebar_collapsed: boolean
  }
  notifications: {
    low_stock_alerts: boolean
    purchase_alerts: boolean
    outstanding_payment_alerts: boolean
  }
}

export interface BusinessSettingsResponse {
  business: {
    id: number
    name: string
    slug: string
    email: string
    phone: string
    address: string
    gst_number: string
    currency: string
    logo: string | null
    is_active: boolean
  }
  settings: {
    invoice_prefix: string
    invoice_sequence: number
    invoice_footer: string
    tax_enabled: boolean
    prices_include_tax: boolean
    default_tax_rate: string
    tax_label: string
    timezone: string
    preferences: BusinessSettingsPreferences
    updated_at: string
  }
}

export interface AuditLogEntry {
  id: number
  user: number | null
  user_name: string
  user_email: string
  action: string
  entity_type: string
  entity_id: string
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  created_at: string
}

export interface AuditLogFiltersMeta {
  actions: string[]
  users: { id: number; name: string; email: string }[]
}

export interface NotificationEntry {
  id: number
  notification_type: string
  product: number | null
  product_name: string | null
  product_sku?: string | null
  reference_type?: string
  reference_id?: number | null
  action_url?: string
  message: string
  is_read: boolean
  is_resolved: boolean
  created_at: string
}

export interface ActiveSessionEntry {
  session_hint: string
  is_current: boolean
  active_business_id: number | null
  expire_date: string
}
