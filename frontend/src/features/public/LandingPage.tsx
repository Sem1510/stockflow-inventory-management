import {
  ArrowRight,
  BarChart3,
  Barcode,
  Boxes,
  Check,
  ChevronDown,
  Menu,
  Moon,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { StockFlowLogo } from '@/components/shared/StockFlowLogo'
import { useTheme } from '@/components/ThemeProvider'
import { Button } from '@/components/ui/button'
import { useEnterDemo } from '@/hooks/useEnterDemo'

const CORE_CAPABILITIES = [
  {
    id: 'inventory',
    icon: Boxes,
    title: 'Inventory Management',
    description:
      'Maintain accurate whole-number stock quantities with weighted average unit cost valuation, atomic row-level deductions, and a complete stock movement ledger.',
    points: [
      'Strict non-negative stock enforcement across checkouts & edits',
      'Full movement audit trail (opening stock, GRNs, sales, returns, adjustments)',
      'Low-stock & out-of-stock alerts with automatic replenishment resolution',
    ],
  },
  {
    id: 'pos',
    icon: ShoppingCart,
    title: 'POS Billing',
    description:
      'Ring up counter sales rapidly using USB barcode scanners, camera scan, SKU lookup, persistent Hold & Resume carts, and printable A4 or 80mm thermal receipts.',
    points: [
      'Server-authoritative totals, tax slabs, and invoice-level discounts',
      'Cash, UPI, Card, Split, Credit & Partial payments manually tracked',
      'Historical price & business snapshots so edited items never alter old bills',
    ],
  },
  {
    id: 'analytics',
    icon: BarChart3,
    title: 'Business Analytics',
    description:
      'Monitor ex-tax net revenue, historical COGS gross profit, operating expenses, inventory valuation, and 18 exportable financial & operational reports in INR.',
    points: [
      'Real-time Dashboard KPIs scoped strictly by user role permissions',
      'Daily, weekly, monthly & custom date-range sales in Asia/Kolkata',
      'Customer & supplier outstanding payment tracking with CSV and PDF exports',
    ],
  },
  {
    id: 'restocking',
    icon: TrendingUp,
    title: 'Smart Restocking',
    description:
      'Turn daily sales velocity, supplier delivery lead times, and open purchase orders into transparent reorder points, stockout day estimates, and confirmed POs.',
    points: [
      'Formula transparency: Reorder point = Avg daily demand x Lead time + Safety stock',
      'Accounts for incoming confirmed purchase orders before recommending reorders',
      'Honest Pandas backtested demand forecasting with chronological MAE evaluation',
    ],
  },
]

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Set up your isolated business workspace',
    description:
      'Create your organization in seconds with INR currency, Asia/Kolkata timezone, tax labels, invoice prefixes, and role-scoped Owner, Manager, and Cashier accounts.',
  },
  {
    step: '02',
    title: 'Catalog products, suppliers & purchase orders',
    description:
      'Add SKUs, barcodes, and opening stock atomically, print Code128 labels, place supplier purchase orders, and verify deliveries with partial Goods Receiving.',
  },
  {
    step: '03',
    title: 'Bill customers & track profitability cleanly',
    description:
      'Complete rapid POS checkouts, record Cash/UPI/Card collections, handle sellable or damaged returns, and review gross profit and restocking intelligence.',
  },
]

const SMALL_BUSINESS_BENEFITS = [
  {
    icon: ShieldCheck,
    title: 'Role-Based Access Control',
    text: 'Keep purchase costs, supplier ledgers, profit figures, and audit logs restricted to Owners and Managers while giving Cashiers a fast billing workspace.',
  },
  {
    icon: Receipt,
    title: 'Audit-Ready Financial Precision',
    text: 'All money calculations use exact Decimal arithmetic on the server with idempotent checkout and payment keys to prevent duplicate transactions.',
  },
  {
    icon: Barcode,
    title: 'Counter-Ready Barcode & Label Tools',
    text: 'Works out of the box with USB keyboard-wedge scanners, mobile cameras, and ReportLab A4 internal SKU Code128 label sheets.',
  },
  {
    icon: Users,
    title: 'Multi-Business Isolation',
    text: 'Run multiple independent stores or warehouses under one login while maintaining strict database-level tenant separation and immutable audit trails.',
  },
]

const FAQS = [
  {
    q: 'How does the interactive Explore Demo workspace work?',
    a: 'Clicking Explore Demo opens a dedicated, isolated demonstration business populated with fictional INR products, suppliers, sales history, and held carts. Demo accounts never have access to any real registered business records.',
  },
  {
    q: 'Does StockFlow support barcode scanners without external EAN/UPC registration?',
    a: 'Yes. Products can store existing barcodes, or print StockFlow Code128 internal SKU labels directly to A4 PDF sheets without inventing registered retail barcode numbers. Both USB scanners and supported camera browsers work at POS.',
  },
  {
    q: 'Can cashiers view purchase prices, gross profit, or business audit logs?',
    a: 'No. Permissions are enforced on both the backend API and the UI. Cashiers access POS billing, customer lookup/quick-create, and their daily sales without seeing cost prices, margins, supplier POs, employee settings, or audit trails.',
  },
  {
    q: 'How are taxes and currencies configured?',
    a: 'StockFlow operates in INR (Asia/Kolkata) and lets business owners configure tax labels, default rates, and invoice prefixes per workspace. Optional GST numbers are displayed on PDFs for invoicing reference without claiming external government portal filing.',
  },
]

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0)
  const [demoError, setDemoError] = useState<string | null>(null)

  const { theme, setTheme } = useTheme()
  const { enterDemo, isEnteringDemo } = useEnterDemo()

  const handleExploreDemo = async () => {
    setDemoError(null)
    try {
      await enterDemo()
    } catch (err) {
      setDemoError(
        err instanceof Error
          ? err.message
          : 'Unable to start the isolated demo workspace right now.',
      )
    }
  }

  return (
    <div id="home" className="min-h-screen bg-background text-foreground">
      {/* Top Sticky Marketing Header */}
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <StockFlowLogo
              variant={theme === 'dark' ? 'dark' : 'light'}
              size="md"
              showSubtitle={false}
            />
          </Link>

          <nav aria-label="Primary landing navigation" className="hidden items-center gap-7 text-sm font-medium text-muted-foreground md:flex">
            <a href="#home" className="transition-colors hover:text-foreground">
              Home
            </a>
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-foreground">
              How It Works
            </a>
            <a href="#faq" className="transition-colors hover:text-foreground">
              FAQ
            </a>
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link to="/login">Sign In</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/register">Get Started</Link>
            </Button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            className="rounded-[8px] border border-border p-2 text-foreground hover:bg-muted md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen ? (
          <div className="border-t border-border bg-card px-4 py-4 md:hidden">
            <nav className="flex flex-col space-y-3 text-sm font-medium">
              <a
                href="#home"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-[8px] px-2 py-1.5 hover:bg-muted"
              >
                Home
              </a>
              <a
                href="#features"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-[8px] px-2 py-1.5 hover:bg-muted"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-[8px] px-2 py-1.5 hover:bg-muted"
              >
                How It Works
              </a>
              <a
                href="#faq"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-[8px] px-2 py-1.5 hover:bg-muted"
              >
                FAQ
              </a>
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <Button asChild variant="outline">
                  <Link to="/login">Sign In</Link>
                </Button>
                <Button asChild>
                  <Link to="/register">Get Started</Link>
                </Button>
              </div>
            </nav>
          </div>
        ) : null}
      </header>

      <main>
        {/* Hero Section */}
        <section className="border-b border-border bg-card/40 py-14 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
                  <span>Multi-Tenant Inventory, Procurement &amp; POS SaaS</span>
                </div>

                <h1 className="text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl lg:text-[42px]">
                  Manage your inventory. Simplify your billing.
                </h1>

                <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                  A smarter way to manage stock, sales, purchases and profits — all in one place.
                </p>

                {demoError ? (
                  <div
                    role="alert"
                    className="rounded-[8px] border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
                  >
                    {demoError}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button asChild size="lg">
                    <Link to="/register">
                      Get Started
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={isEnteringDemo}
                    onClick={() => void handleExploreDemo()}
                  >
                    {isEnteringDemo ? 'Preparing Demo Workspace...' : 'Explore Demo'}
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-muted-foreground sm:flex sm:flex-wrap sm:gap-x-6">
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-success" />
                    INR &amp; Asia/Kolkata ready
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-success" />
                    Non-negative stock lock
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-success" />
                    Isolated fictional demo
                  </span>
                </div>
              </div>

              {/* Architectural Product Workspace Preview */}
              <div className="lg:col-span-6">
                <div className="overflow-hidden rounded-[12px] border border-border bg-card shadow-sm">
                  <div className="flex items-center justify-between border-b border-border bg-muted/50 px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                    </div>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      StockFlow Workspace Preview
                    </span>
                  </div>

                  <div className="grid min-h-[320px] grid-cols-12">
                    {/* Sidebar Mock */}
                    <div className="col-span-4 hidden flex-col justify-between bg-[#111827] p-3.5 text-slate-300 sm:flex">
                      <div className="space-y-3">
                        <StockFlowLogo variant="dark" size="sm" />
                        <div className="space-y-1 pt-2 text-[11px]">
                          <div className="rounded-[6px] bg-primary px-2.5 py-1.5 font-medium text-white">
                            Dashboard
                          </div>
                          <div className="px-2.5 py-1">Products &amp; SKUs</div>
                          <div className="px-2.5 py-1">Smart Restocking</div>
                          <div className="px-2.5 py-1">POS Billing</div>
                          <div className="px-2.5 py-1">Purchases &amp; GRN</div>
                          <div className="px-2.5 py-1">Reports (18)</div>
                        </div>
                      </div>
                      <div className="rounded-[6px] border border-slate-800 px-2.5 py-1.5 text-[10px] text-slate-400">
                        Role: Business Owner
                      </div>
                    </div>

                    {/* Dashboard Canvas Mock */}
                    <div className="col-span-12 space-y-3.5 bg-background p-4 sm:col-span-8">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold text-foreground">Store Overview</p>
                          <p className="text-[11px] text-muted-foreground">
                            Illustrative layout — explore live demo for sample figures
                          </p>
                        </div>
                        <span className="rounded-[6px] bg-primary px-2.5 py-1 text-[11px] font-medium text-white">
                          + New Sale
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-[8px] border border-border bg-card p-2.5">
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            Inventory Lock
                          </p>
                          <p className="mt-1 text-xs font-semibold text-foreground">
                            Atomic Stock Ledger
                          </p>
                        </div>
                        <div className="rounded-[8px] border border-border bg-card p-2.5">
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            POS Billing
                          </p>
                          <p className="mt-1 text-xs font-semibold text-foreground">
                            A4 &amp; 80mm Invoices
                          </p>
                        </div>
                      </div>

                      {/* Clean SVG Chart Silhouette */}
                      <div className="rounded-[8px] border border-border bg-card p-3">
                        <div className="mb-2 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-foreground">
                            Sales Velocity &amp; Reorder Point Monitoring
                          </span>
                          <span className="text-primary">INR (₹)</span>
                        </div>
                        <svg viewBox="0 0 320 80" className="h-20 w-full" aria-hidden="true">
                          <line x1="0" y1="68" x2="320" y2="68" stroke="currentColor" strokeOpacity="0.1" />
                          <line x1="0" y1="38" x2="320" y2="38" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="4 4" />
                          <path
                            d="M6 60 L54 48 L102 52 L150 32 L198 38 L246 20 L314 14"
                            fill="none"
                            stroke="#2563EB"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M6 54 L54 50 L102 45 L150 40 L198 36 L246 30 L314 26"
                            fill="none"
                            stroke="#059669"
                            strokeWidth="1.75"
                            strokeDasharray="4 3"
                          />
                        </svg>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Features & 4 Dedicated Module Showcases */}
        <section id="features" className="py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Everything needed to run retail and wholesale operations
              </h2>
              <p className="mt-3 text-sm text-muted-foreground sm:text-base">
                Every workflow in StockFlow connects directly to a verified relational ledger — no
                disconnected spreadsheets or manual double-entry.
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-2">
              {CORE_CAPABILITIES.map((feature) => {
                const Icon = feature.icon
                return (
                  <div
                    key={feature.id}
                    id={feature.id}
                    className="rounded-[12px] border border-border bg-card p-6 shadow-xs transition-colors hover:border-primary/40"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-[8px] bg-primary/10 text-primary">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold text-foreground">{feature.title}</h3>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                      {feature.description}
                    </p>
                    <ul className="mt-4 space-y-2 border-t border-border pt-4 text-xs text-foreground">
                      {feature.points.map((pt) => (
                        <li key={pt} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* How StockFlow Works */}
        <section id="how-it-works" className="border-y border-border bg-card/50 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                How StockFlow works
              </h2>
              <p className="mt-2.5 text-sm text-muted-foreground sm:text-base">
                Go from onboarding your store to billing customers and tracking profit in three
                structured steps.
              </p>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-[12px] border border-border bg-card p-6 shadow-xs"
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#111827] text-xs font-bold tabular-nums text-white">
                    {item.step}
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Benefits for Small Businesses */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Built for small and growing businesses
              </h2>
              <p className="mt-2.5 text-sm text-muted-foreground sm:text-base">
                Enterprise accounting safeguards wrapped in a calm interface any counter cashier can
                operate in minutes.
              </p>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {SMALL_BUSINESS_BENEFITS.map((benefit) => {
                const Icon = benefit.icon
                return (
                  <div
                    key={benefit.title}
                    className="rounded-[12px] border border-border bg-card p-5"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-foreground">{benefit.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      {benefit.text}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="border-t border-border bg-card/40 py-16 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <h2 className="text-center text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Frequently Asked Questions
            </h2>
            <div className="mt-8 space-y-3">
              {FAQS.map((item, idx) => {
                const open = openFaqIdx === idx
                return (
                  <div
                    key={item.q}
                    className="rounded-[12px] border border-border bg-card"
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenFaqIdx(open ? null : idx)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-foreground"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                          open ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {open ? (
                      <div className="border-t border-border px-5 py-3.5 text-sm leading-relaxed text-muted-foreground">
                        {item.a}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="bg-[#111827] py-16 text-white">
          <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-6 px-4 text-center sm:px-6 md:flex-row md:text-left">
            <div className="max-w-xl space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Ready to bring clarity to your stock and billing?
              </h2>
              <p className="text-sm text-slate-300">
                Register your business workspace or explore our isolated fictional demo right away.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link to="/register">Get Started</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={isEnteringDemo}
                onClick={() => void handleExploreDemo()}
                className="border-slate-600 bg-transparent text-white hover:bg-white/10"
              >
                {isEnteringDemo ? 'Opening Demo...' : 'Explore Demo'}
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-card py-10 text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="space-y-2">
            <StockFlowLogo variant={theme === 'dark' ? 'dark' : 'light'} size="sm" />
            <p>Smart Inventory &amp; Billing Management System · Currency: INR (₹) · Asia/Kolkata</p>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium">
            <a href="#home" className="hover:text-foreground">
              Home
            </a>
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-foreground">
              How It Works
            </a>
            <Link to="/login" className="hover:text-foreground">
              Sign In
            </Link>
            <Link to="/register" className="hover:text-foreground">
              Get Started
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
