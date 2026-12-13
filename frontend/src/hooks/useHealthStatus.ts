import { useQuery } from '@tanstack/react-query'

import { fetchHealthStatus } from '@/services/healthService'

export const HEALTH_QUERY_KEY = ['system', 'health'] as const

export function useHealthStatus() {
  return useQuery({
    queryKey: HEALTH_QUERY_KEY,
    queryFn: fetchHealthStatus,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
