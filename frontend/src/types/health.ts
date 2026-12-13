export interface DatabaseHealth {
  engine: string
  status: 'connected' | 'unavailable'
  name: string
  detail?: string
}

export interface HealthResponse {
  status: 'ok' | 'degraded'
  service: string
  version: string
  timezone: string
  currency: string
  timestamp: string
  database: DatabaseHealth
}

export interface CsrfResponse {
  csrfToken: string
}
