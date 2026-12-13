import { cn } from '@/utils/cn'

interface StockFlowLogoProps {
  variant?: 'dark' | 'light'
  size?: 'sm' | 'md' | 'lg'
  collapsed?: boolean
  showSubtitle?: boolean
  subtitle?: string
  className?: string
}

/**
 * Recognizable StockFlow geometric brand mark combining an isometric inventory
 * container cube with a directional flow chevron.
 */
export function StockFlowLogo({
  variant = 'light',
  size = 'md',
  collapsed = false,
  showSubtitle = false,
  subtitle = 'Inventory & Billing',
  className,
}: StockFlowLogoProps) {
  const iconDims =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-10 w-10' : 'h-9 w-9'

  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <div
        className={cn(
          'flex shrink-0 items-center justify-center rounded-[8px] bg-primary shadow-xs',
          iconDims,
        )}
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className="h-5 w-5"
        >
          {/* Isometric Top Lid */}
          <path
            d="M16 4.5L26.5 10.25L16 16L5.5 10.25L16 4.5Z"
            fill="#FFFFFF"
            fillOpacity="0.96"
          />
          {/* Left Cube Wall */}
          <path
            d="M5.5 11.75L15 17V27.5L5.5 22.25V11.75Z"
            fill="#BFDBFE"
          />
          {/* Right Flow Accent Facet */}
          <path
            d="M26.5 11.75V22.25L17 27.5V17L26.5 11.75Z"
            fill="#FFFFFF"
            fillOpacity="0.82"
          />
          {/* Directional Flow Arrow Notch */}
          <path
            d="M19.5 19.25L23.5 17L23.5 20.5L19.5 22.75V19.25Z"
            fill="#1D4ED8"
          />
        </svg>
      </div>

      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <span
            className={cn(
              'block truncate font-semibold tracking-tight',
              size === 'lg' ? 'text-lg' : 'text-base',
              variant === 'dark' ? 'text-white' : 'text-foreground',
            )}
          >
            StockFlow
          </span>
          {showSubtitle && (
            <span
              className={cn(
                'block truncate text-[11px]',
                variant === 'dark' ? 'text-slate-400' : 'text-muted-foreground',
              )}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
