import { Boxes, Moon, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'

interface AppShellLayoutProps {
  children: ReactNode
}

export function AppShellLayout({ children }: AppShellLayoutProps) {
  const [darkMode, setDarkMode] = useState(false)

  const toggleTheme = () => {
    const next = !darkMode
    setDarkMode(next)
    document.documentElement.classList.toggle('dark', next)
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-card px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-sidebar text-sidebar-foreground">
            <Boxes className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div>
            <span className="text-base font-semibold tracking-tight">StockFlow</span>
            <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">
              Smart Inventory &amp; Billing
            </span>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={toggleTheme}
          aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {darkMode ? (
            <>
              <Sun className="h-4 w-4" aria-hidden="true" />
              Light
            </>
          ) : (
            <>
              <Moon className="h-4 w-4" aria-hidden="true" />
              Dark
            </>
          )}
        </Button>
      </header>

      <main className="mx-auto max-w-6xl p-6">{children}</main>
    </div>
  )
}
