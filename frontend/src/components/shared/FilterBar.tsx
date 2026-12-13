import { RotateCcw } from 'lucide-react'
import { type ReactNode } from 'react'

import { SearchInput } from '@/components/shared/SearchInput'
import { Button } from '@/components/ui/button'
import { cn } from '@/utils/cn'

interface FilterBarProps {
  searchValue?: string
  onSearchChange?: (value: string) => void
  searchPlaceholder?: string
  children?: ReactNode
  hasActiveFilters?: boolean
  onResetFilters?: () => void
  className?: string
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  children,
  hasActiveFilters = false,
  onResetFilters,
  className,
}: FilterBarProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-[12px] border border-border bg-card p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-1 flex-wrap items-center gap-3">
        {onSearchChange !== undefined && (
          <SearchInput
            value={searchValue ?? ''}
            onChange={onSearchChange}
            placeholder={searchPlaceholder}
          />
        )}
        {children}
      </div>

      {hasActiveFilters && onResetFilters && (
        <Button type="button" variant="ghost" size="sm" onClick={onResetFilters}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset filters
        </Button>
      )}
    </div>
  )
}
