import { apiRequest, ensureCsrfToken } from '@/services/apiClient'
import type { HealthResponse } from '@/types/health'

export async function fetchHealthStatus(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/v1/health/')
}

export async function bootstrapCsrf(): Promise<string> {
  return ensureCsrfToken()
}
