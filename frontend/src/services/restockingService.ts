import { apiRequest } from '@/services/apiClient'
import type { DemandForecastResponse, SmartRestockingResponse } from '@/types/restocking'

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, String(value))
    }
  }
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export async function fetchSmartRestocking(params?: {
  lookback_days?: number
  coverage_days?: number
  safety_stock_days?: number
  search?: string
  risk?: string
  category?: string | number
}): Promise<SmartRestockingResponse> {
  return apiRequest<SmartRestockingResponse>(`/api/v1/restocking/${buildQuery(params ?? {})}`)
}

export async function fetchDemandForecast(params?: {
  product?: number | string
  lookback_days?: number
  horizon_days?: number
  window?: number
  alpha?: number
}): Promise<DemandForecastResponse> {
  return apiRequest<DemandForecastResponse>(
    `/api/v1/restocking/forecast/${buildQuery(params ?? {})}`,
  )
}
