import { apiRequest } from '@/services/apiClient'
import type {
  ActiveSessionEntry,
  AuditLogEntry,
  AuditLogFiltersMeta,
  BusinessSettingsResponse,
  EmployeeActivityEntry,
  EmployeeInvitePayload,
  EmployeeMembership,
  MembershipStatus,
  NotificationEntry,
} from '@/types/admin'
import type { AuthContextResponse, BusinessRole } from '@/types/auth'
import type { PaginatedResponse } from '@/types/catalog'

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, String(value))
    }
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

// Employees
export async function fetchEmployees(params?: {
  page?: number
  search?: string
  role?: string
  status?: string
}): Promise<PaginatedResponse<EmployeeMembership>> {
  return apiRequest<PaginatedResponse<EmployeeMembership>>(
    `/api/v1/employees/${buildQuery(params ?? {})}`,
  )
}

export async function inviteEmployee(payload: EmployeeInvitePayload): Promise<EmployeeMembership> {
  return apiRequest<EmployeeMembership>('/api/v1/employees/', {
    method: 'POST',
    body: payload,
  })
}

export async function updateEmployee(
  id: number,
  payload: { role?: BusinessRole; status?: MembershipStatus },
): Promise<EmployeeMembership> {
  return apiRequest<EmployeeMembership>(`/api/v1/employees/${id}/`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function resendEmployeeInvite(id: number): Promise<EmployeeMembership> {
  return apiRequest<EmployeeMembership>(`/api/v1/employees/${id}/resend-invite/`, {
    method: 'POST',
    body: {},
  })
}

export async function fetchEmployeeActivity(id: number): Promise<{
  employee: EmployeeMembership
  results: EmployeeActivityEntry[]
}> {
  return apiRequest(`/api/v1/employees/${id}/activity/`)
}

// Business Settings
export async function fetchBusinessSettings(): Promise<BusinessSettingsResponse> {
  return apiRequest<BusinessSettingsResponse>('/api/v1/settings/')
}

export async function updateBusinessSettings(
  payload: FormData | Record<string, unknown>,
): Promise<BusinessSettingsResponse> {
  return apiRequest<BusinessSettingsResponse>('/api/v1/settings/', {
    method: 'PATCH',
    body: payload,
  })
}

// Account & Security
export async function updatePersonalProfile(payload: {
  name: string
  phone: string
}): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/auth/profile/', {
    method: 'PATCH',
    body: payload,
  })
}

export async function changeOwnPassword(payload: {
  current_password: string
  new_password: string
  confirm_password: string
}): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>('/api/v1/auth/change-password/', {
    method: 'POST',
    body: payload,
  })
}

export async function fetchActiveSessions(): Promise<{ results: ActiveSessionEntry[] }> {
  return apiRequest<{ results: ActiveSessionEntry[] }>('/api/v1/auth/sessions/')
}

export async function revokeOtherSessions(): Promise<{
  revoked_count: number
  results: ActiveSessionEntry[]
}> {
  return apiRequest('/api/v1/auth/sessions/', { method: 'POST', body: {} })
}

// Audit Logs
export async function fetchAuditLogs(params?: {
  page?: number
  search?: string
  action?: string
  user?: string
  date_from?: string
  date_to?: string
}): Promise<PaginatedResponse<AuditLogEntry>> {
  return apiRequest<PaginatedResponse<AuditLogEntry>>(
    `/api/v1/audit-logs/${buildQuery(params ?? {})}`,
  )
}

export async function fetchAuditLogFilters(): Promise<AuditLogFiltersMeta> {
  return apiRequest<AuditLogFiltersMeta>('/api/v1/audit-logs/filters/')
}

// Notifications
export async function fetchNotifications(page = 1): Promise<PaginatedResponse<NotificationEntry>> {
  return apiRequest<PaginatedResponse<NotificationEntry>>(`/api/v1/notifications/?page=${page}`)
}

export async function markNotificationRead(id: number): Promise<NotificationEntry> {
  return apiRequest<NotificationEntry>(`/api/v1/notifications/${id}/read/`, {
    method: 'POST',
    body: {},
  })
}

export async function markAllNotificationsRead(): Promise<{ marked_read: number }> {
  return apiRequest<{ marked_read: number }>('/api/v1/notifications/read-all/', {
    method: 'POST',
    body: {},
  })
}

export async function syncBusinessNotifications(
  overduePaymentDays = 7,
): Promise<{ created: number; resolved: number; open_notifications: number }> {
  return apiRequest('/api/v1/notifications/sync/', {
    method: 'POST',
    body: { overdue_payment_days: overduePaymentDays },
  })
}
