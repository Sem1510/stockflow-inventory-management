import { Badge } from '@/components/ui/badge'

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'neutral'

const STATUS_MAP: Record<string, { label: string; tone: StatusTone }> = {
  PAID: { label: 'Paid', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  ACTIVE: { label: 'Active', tone: 'success' },
  IN_STOCK: { label: 'In Stock', tone: 'success' },
  RECEIVED: { label: 'Received', tone: 'success' },
  PARTIALLY_PAID: { label: 'Partial', tone: 'warning' },
  PARTIALLY_RECEIVED: { label: 'Partial Receipt', tone: 'warning' },
  LOW_STOCK: { label: 'Low Stock', tone: 'warning' },
  PENDING: { label: 'Pending', tone: 'warning' },
  DRAFT: { label: 'Draft', tone: 'neutral' },
  ORDERED: { label: 'Ordered', tone: 'info' },
  UNPAID: { label: 'Unpaid', tone: 'error' },
  OUT_OF_STOCK: { label: 'Out of Stock', tone: 'error' },
  VOIDED: { label: 'Voided', tone: 'error' },
  SUSPENDED: { label: 'Suspended', tone: 'error' },
  CANCELLED: { label: 'Cancelled', tone: 'error' },
}

const TONE_TO_BADGE: Record<StatusTone, 'success' | 'warning' | 'destructive' | 'default' | 'outline'> = {
  success: 'success',
  warning: 'warning',
  error: 'destructive',
  info: 'default',
  neutral: 'outline',
}

interface StatusBadgeProps {
  status: string
  label?: string
  tone?: StatusTone
  className?: string
}

export function StatusBadge({ status, label, tone, className }: StatusBadgeProps) {
  const mapped = STATUS_MAP[status.toUpperCase()]
  const resolvedTone = tone ?? mapped?.tone ?? 'neutral'
  const resolvedLabel = label ?? mapped?.label ?? status

  return (
    <Badge variant={TONE_TO_BADGE[resolvedTone]} className={className}>
      {resolvedLabel}
    </Badge>
  )
}
