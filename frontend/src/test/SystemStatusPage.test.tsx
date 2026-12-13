import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { SystemStatusPage } from '@/features/status/SystemStatusPage'
import * as healthService from '@/services/healthService'

describe('SystemStatusPage', () => {
  it('renders API and database health when backend responds', async () => {
    vi.spyOn(healthService, 'fetchHealthStatus').mockResolvedValue({
      status: 'ok',
      service: 'stockflow-api',
      version: '1.0.0',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      timestamp: '2026-12-12T17:00:00+05:30',
      database: {
        engine: 'mysql',
        status: 'connected',
        name: 'stockflow_db',
      },
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <SystemStatusPage />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Connected & Healthy')).toBeInTheDocument()
    })
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('Asia/Kolkata')).toBeInTheDocument()
    expect(screen.getByText('INR (₹)')).toBeInTheDocument()
  })
})
