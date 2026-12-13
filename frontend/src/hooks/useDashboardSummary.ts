import { useQuery } from '@tanstack/react-query'

import { fetchDashboardSummary } from '@/services/dashboardService'
import type { DashboardDateRange } from '@/types/dashboard'

export function useDashboardSummary(
  range: DashboardDateRange = '30d',
  enabled = true,
) {
  return useQuery({
    queryKey: ['dashboard', 'summary', range],
    queryFn: () => fetchDashboardSummary(range),
    enabled,
    staleTime: 30_000,
  })
}
