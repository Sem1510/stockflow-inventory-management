import { type ReactNode } from 'react'

import { PageHeader } from '@/components/shared/PageHeader'

interface ManagementPageLayoutProps {
  title: string
  subtitle?: string
  badge?: ReactNode
  actions?: ReactNode
  summaryStrip?: ReactNode
  filters?: ReactNode
  children: ReactNode
}

/**
 * Consistent enterprise management page template shared across
 * Products, Categories, Customers, Suppliers, and Transactions.
 */
export function ManagementPageLayout({
  title,
  subtitle,
  badge,
  actions,
  summaryStrip,
  filters,
  children,
}: ManagementPageLayoutProps) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} subtitle={subtitle} badge={badge} actions={actions} />
      {summaryStrip}
      {filters}
      <div className="min-w-0">{children}</div>
    </div>
  )
}
