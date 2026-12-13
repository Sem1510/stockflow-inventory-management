import { CheckCircle2, Lock, Moon, ShieldCheck, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { StockFlowLogo } from '@/components/shared/StockFlowLogo'
import { Button } from '@/components/ui/button'

interface AuthLayoutProps {
  title: string
  subtitle: string
  children: ReactNode
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  const [darkMode, setDarkMode] = useState(() =>
    document.documentElement.classList.contains('dark'),
  )

  const toggleTheme = () => {
    const next = !darkMode
    setDarkMode(next)
    document.documentElement.classList.toggle('dark', next)
  }

  return (
    <div className="grid min-h-screen bg-background text-foreground lg:grid-cols-2">
      {/* Left dark enterprise branding panel (desktop) */}
      <aside className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <Link to="/" className="w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-[8px]">
          <StockFlowLogo
            variant="dark"
            size="lg"
            showSubtitle
            subtitle="Smart Inventory & Billing SaaS"
          />
        </Link>

        <div className="max-w-md space-y-6">
          <h1 className="text-3xl font-bold leading-tight tracking-tight text-white">
            Commercial inventory &amp; POS control built for growing businesses.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Manage real-time stock ledgers, supplier procurement, fast POS billing, and
            role-scoped staff permissions across isolated business workspaces.
          </p>

          <ul className="space-y-4 pt-2 text-sm text-slate-200">
            <li className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>Strict non-negative inventory with append-only stock movement ledger</span>
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <span>Multi-tenant business isolation with Owner, Manager &amp; Cashier RBAC</span>
            </li>
            <li className="flex items-start gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <span>HttpOnly session security, CSRF protection &amp; INR (Asia/Kolkata) precision</span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-slate-400">
          StockFlow Platform • Currency: INR (₹) • Timezone: Asia/Kolkata
        </p>
      </aside>

      {/* Right authentication workspace */}
      <div className="flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="lg:hidden">
            <StockFlowLogo size="sm" />
          </Link>
          <div className="ml-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleTheme}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <main className="mx-auto my-8 w-full max-w-md">
          <div className="mb-6 space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>

          <div className="rounded-[12px] border border-border bg-card p-6 shadow-xs">
            {children}
          </div>
        </main>

        <footer className="text-center text-xs text-muted-foreground">
          Protected by session cookies &amp; CSRF validation. Never share account credentials.
        </footer>
      </div>
    </div>
  )
}
