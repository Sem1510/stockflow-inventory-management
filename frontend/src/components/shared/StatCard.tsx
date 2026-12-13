import type { LucideIcon } from 'lucide-react'
import { type ReactNode } from 'react'

import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/utils/cn'

interface StatCardProps {
  label: string
  value: string | number
  hint?: string
  icon?: LucideIcon
  badge?: ReactNode
  loading?: boolean
  tone?: 'default' | 'success' | 'warning' | 'error'
  className?: string
}

const ICON_TONE: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  error: 'bg-destructive/10 text-destructive',
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  badge,
  loading = false,
  tone = 'default',
  className,
}: StatCardProps) {
  if (loading) {
    return (
      <Card className={className}>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
              <div className="h-7 w-32 animate-pulse rounded bg-muted" />
              <div className="h-3 w-28 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-10 w-10 animate-pulse rounded-[8px] bg-muted" />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className={className}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {label}
            </p>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {value}
              </p>
              {badge}
            </div>
            {hint && (
              <p className="truncate text-xs text-muted-foreground">{hint}</p>
            )}
          </div>

          {Icon && (
            <div
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px]',
                ICON_TONE[tone],
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
