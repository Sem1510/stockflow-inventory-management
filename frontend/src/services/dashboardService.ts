import { apiRequest } from '@/services/apiClient'
import type { DashboardDateRange, DashboardSummaryResponse } from '@/types/dashboard'

export async function fetchDashboardSummary(
  range: DashboardDateRange = '30d',
): Promise<DashboardSummaryResponse> {
  const params = new URLSearchParams({ range })
  return apiRequest<DashboardSummaryResponse>(`/api/v1/dashboard/?${params.toString()}`)
}
