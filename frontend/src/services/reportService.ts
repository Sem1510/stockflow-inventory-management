import { ApiError, apiRequest } from '@/services/apiClient'
import type { ReportKey, ReportResponse } from '@/types/reports'

function buildQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, value)
    }
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export async function fetchReport(params: {
  report_key: ReportKey
  date_from?: string
  date_to?: string
  preset?: string
}): Promise<ReportResponse> {
  return apiRequest<ReportResponse>(`/api/v1/reports/${buildQuery(params)}`)
}

export async function downloadReportExport(
  format: 'csv' | 'pdf',
  params: {
    report_key: ReportKey
    date_from?: string
    date_to?: string
    preset?: string
  },
): Promise<void> {
  const endpoint = format === 'csv' ? '/api/v1/reports/export-csv/' : '/api/v1/reports/export-pdf/'
  const res = await fetch(`${endpoint}${buildQuery(params)}`, {
    method: 'GET',
    credentials: 'include',
  })
  if (!res.ok) {
    throw new ApiError(`Failed to export report ${format.toUpperCase()}`, res.status, 'EXPORT_FAILED')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${params.report_key}.${format}`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
