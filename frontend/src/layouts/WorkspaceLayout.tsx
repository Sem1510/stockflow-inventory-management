import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  CheckCheck,
  ChevronRight,
  Info,
  Laptop,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  User as UserIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'

import {
  ResponsiveSidebar,
  SIDEBAR_NAV_GROUPS,
} from '@/components/shared/ResponsiveSidebar'
import { useTheme, type ThemeMode } from '@/components/ThemeProvider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { useDashboardSummary } from '@/hooks/useDashboardSummary'
import {
  markAllNotificationsRead,
  markNotificationRead,
  syncBusinessNotifications,
} from '@/services/adminService'
import { fetchGlobalSearch } from '@/services/searchService'
import type { DashboardNotificationItem } from '@/types/dashboard'
import { formatDateTimeIST } from '@/utils/formatters'

const ROUTE_LABELS: Record<string, string> = {
  '/': 'Dashboard',
  '/products': 'Products',
  '/categories': 'Categories',
  '/inventory': 'Stock Management',
  '/restocking': 'Smart Restocking',
  '/pos': 'POS Billing',
  '/sales': 'Sales & Invoices',
  '/purchases': 'Purchases',
  '/payments': 'Payments',
  '/returns': 'Returns',
  '/customers': 'Customers',
  '/suppliers': 'Suppliers',
  '/expenses': 'Expenses',
  '/reports': 'Reports',
  '/employees': 'Employees',
  '/settings': 'Settings',
  '/audit-logs': 'Audit Logs',
  '/platform': 'Platform Admin',
  '/status': 'System Status',
}

export function WorkspaceLayout({ children }: { children?: ReactNode }) {
  const { theme, setTheme, sidebarCollapsed: collapsed, setSidebarCollapsed } = useTheme()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [globalQuery, setGlobalQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)

  const headerRef = useRef<HTMLDivElement>(null)
  const globalSearchRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const {
    auth,
    hasPermission,
    logout,
    isLoggingOut,
    switchBusiness,
    isSwitchingBusiness,
  } = useAuth()

  const canViewDashboard = Boolean(auth?.active_business && hasPermission('view_dashboard'))
  const dashboardQuery = useDashboardSummary('30d', canViewDashboard)
  const queryClient = useQueryClient()

  useEffect(() => {
    const trimmed = globalQuery.trim()
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 200)
    return () => window.clearTimeout(timer)
  }, [globalQuery])

  const globalSearchQuery = useQuery({
    queryKey: ['global-search', debouncedQuery, auth?.active_business?.id],
    queryFn: () => fetchGlobalSearch(debouncedQuery),
    enabled: Boolean(searchFocused && auth?.active_business && debouncedQuery.length >= 2),
  })

  const markReadMutation = useMutation({
    mutationFn: (id: number) => markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const markAllReadMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const syncAlertsMutation = useMutation({
    mutationFn: () => syncBusinessNotifications(7),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const resolveNotificationTarget = (n: DashboardNotificationItem): string | null => {
    if (n.reference_type === 'Purchase' || n.type === 'PO_OVERDUE' || n.type === 'PO_RECEIVED') {
      if (!hasPermission('manage_purchases')) return null
      return n.action_url || (n.reference_id ? `/purchases/${n.reference_id}` : '/purchases')
    }
    if (n.reference_type === 'Sale' && n.reference_id) {
      return hasPermission('use_pos') ? (n.action_url || `/sales/${n.reference_id}`) : null
    }
    if (n.type === 'LOW_STOCK' || n.type === 'OUT_OF_STOCK') {
      if (hasPermission('manage_restocking')) return n.action_url || '/restocking'
      return hasPermission('view_products') ? '/products' : null
    }
    if (n.action_url) return n.action_url
    return null
  }

  const handleNotificationClick = (n: DashboardNotificationItem) => {
    if (!n.is_read) {
      markReadMutation.mutate(n.id)
    }
    const target = resolveNotificationTarget(n)
    if (target) {
      setNotifOpen(false)
      navigate(target)
    }
  }

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setSearchFocused(false)
        setNotifOpen(false)
        setProfileOpen(false)
      }
    }
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchFocused(false)
        setNotifOpen(false)
        setProfileOpen(false)
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        globalSearchRef.current?.focus()
        setSearchFocused(true)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [])

  const isPlatformAdmin = Boolean(auth?.user.is_platform_admin)

  const quickNavMatches = useMemo(() => {
    const q = globalQuery.trim().toLowerCase()
    const allItems = SIDEBAR_NAV_GROUPS.flatMap((g) => g.items).filter((item) => {
      if (item.platformAdminOnly) return isPlatformAdmin
      if (item.permission) return hasPermission(item.permission)
      return true
    })
    if (!q) {
      return allItems.slice(0, 6)
    }
    return allItems.filter((item) => item.label.toLowerCase().includes(q))
  }, [globalQuery, isPlatformAdmin, hasPermission])

  const currentPageLabel = ROUTE_LABELS[location.pathname] ?? 'Workspace'
  const unreadNotifications = dashboardQuery.data?.notifications.unread_count ?? 0
  const notificationsList = dashboardQuery.data?.notifications.items ?? []

  const handleLogout = async () => {
    setProfileOpen(false)
    await logout()
    navigate('/login', { replace: true })
  }

  const handleSwitchBusiness = async (businessId: number) => {
    if (!Number.isNaN(businessId) && businessId !== auth?.active_business?.id) {
      await switchBusiness(businessId)
    }
  }

  const cycleTheme = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system']
    const next = order[(order.indexOf(theme) + 1) % order.length]
    setTheme(next)
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <ResponsiveSidebar
        auth={auth}
        hasPermission={hasPermission}
        collapsed={collapsed}
        onToggleCollapse={() => setSidebarCollapsed(!collapsed)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onSwitchBusiness={(id) => void handleSwitchBusiness(id)}
        isSwitchingBusiness={isSwitchingBusiness}
        onLogout={() => void handleLogout()}
        isLoggingOut={isLoggingOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header (64px) */}
        <header
          ref={headerRef}
          className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-card px-4 sm:px-6"
        >
          {/* Left: Mobile Trigger + Breadcrumbs */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-[8px] border border-border p-2 text-foreground hover:bg-muted lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
              <Link
                to="/"
                className="max-w-[140px] truncate whitespace-nowrap font-medium text-muted-foreground hover:text-foreground xl:max-w-[220px]"
              >
                {auth?.active_business?.name ?? 'StockFlow'}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate whitespace-nowrap font-semibold text-foreground">
                {currentPageLabel}
              </span>
            </nav>
          </div>

          {/* Center: Global Search */}
          <div className="relative hidden max-w-md flex-1 md:block">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={globalSearchRef}
              type="search"
              value={globalQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setGlobalQuery(e.target.value)
                setSearchFocused(true)
              }}
              placeholder="Search products, customers, invoices, or pages (Ctrl+K)..."
              aria-label="Global module search"
              className="h-9 w-full rounded-[8px] border border-border bg-background pr-3 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />

            {searchFocused && (
              <div className="absolute top-11 right-0 left-0 z-40 max-h-96 overflow-y-auto rounded-[12px] border border-border bg-card p-2 shadow-md">
                {quickNavMatches.length > 0 && (
                  <div className="mb-1">
                    <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Accessible Pages
                    </p>
                    <ul className="space-y-0.5">
                      {quickNavMatches.map((item) => {
                        const Icon = item.icon
                        return (
                          <li key={item.to}>
                            <button
                              type="button"
                              onClick={() => {
                                setSearchFocused(false)
                                setGlobalQuery('')
                                navigate(item.to)
                              }}
                              className="flex w-full items-center justify-between rounded-[8px] px-3 py-1.5 text-left text-sm hover:bg-muted"
                            >
                              <span className="flex items-center gap-2.5">
                                <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                <span>{item.label}</span>
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}

                {debouncedQuery.length >= 2 && (
                  <div className="border-t border-border pt-1.5">
                    <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Workspace Records
                    </p>
                    {globalSearchQuery.isLoading ? (
                      <p className="px-3 py-2 text-xs text-muted-foreground">Searching workspace...</p>
                    ) : (globalSearchQuery.data?.results.length ?? 0) === 0 ? (
                      <p className="px-3 py-2 text-xs text-muted-foreground">
                        No matching records for &ldquo;{debouncedQuery}&rdquo;.
                      </p>
                    ) : (
                      <ul className="space-y-0.5">
                        {globalSearchQuery.data?.results.map((rec) => (
                          <li key={`${rec.type}-${rec.id}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setSearchFocused(false)
                                setGlobalQuery('')
                                navigate(rec.url)
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-[8px] px-3 py-1.5 text-left hover:bg-muted"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">
                                  {rec.title}
                                </p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {rec.subtitle}
                                </p>
                              </div>
                              <Badge variant="outline" className="shrink-0 capitalize">
                                {rec.type}
                              </Badge>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {quickNavMatches.length === 0 && debouncedQuery.length < 2 && (
                  <p className="px-3 py-2 text-xs text-muted-foreground">
                    Type 2+ characters to search products, customers, suppliers, or invoices.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right: New Sale, Notifications, Theme Switcher, User Profile Dropdown */}
          <div className="flex items-center gap-2">
            {hasPermission('use_pos') && (
              <Button
                type="button"
                size="sm"
                onClick={() => navigate('/pos')}
                title="Open POS Billing"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">New Sale</span>
              </Button>
            )}

            {/* Notifications Popover */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                onClick={() => {
                  setNotifOpen((prev) => !prev)
                  setProfileOpen(false)
                }}
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">
                    {unreadNotifications}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-96 max-w-[92vw] rounded-[12px] border border-border bg-card p-3 shadow-lg">
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">Notifications</span>
                      <Badge variant={unreadNotifications > 0 ? 'warning' : 'outline'}>
                        {unreadNotifications} unread
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label="Refresh business alerts"
                        title="Sync stock, overdue PO, and payment alerts"
                        disabled={syncAlertsMutation.isPending}
                        onClick={() => syncAlertsMutation.mutate()}
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            syncAlertsMutation.isPending ? 'animate-spin' : ''
                          }`}
                        />
                      </Button>
                      {unreadNotifications > 0 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={markAllReadMutation.isPending}
                          onClick={() => markAllReadMutation.mutate()}
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          <span className="text-xs">Mark all read</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {notificationsList.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No notifications yet for this workspace.
                    </p>
                  ) : (
                    <ul className="max-h-72 space-y-2 overflow-y-auto">
                      {notificationsList.map((n) => {
                        const target = resolveNotificationTarget(n)
                        return (
                          <li
                            key={n.id}
                            className={`rounded-[8px] border p-2.5 text-xs transition-colors ${
                              n.is_read
                                ? 'border-border bg-background/40 opacity-80'
                                : 'border-primary/30 bg-primary/5'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleNotificationClick(n)}
                                className="flex-1 text-left"
                              >
                                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                                  <Badge
                                    variant={
                                      n.type === 'OUT_OF_STOCK' || n.type === 'PO_OVERDUE'
                                        ? 'destructive'
                                        : n.type === 'LOW_STOCK' || n.type === 'PAYMENT_OVERDUE'
                                          ? 'warning'
                                          : 'outline'
                                    }
                                  >
                                    {n.type.replace(/_/g, ' ')}
                                  </Badge>
                                  {n.is_resolved ? <Badge variant="success">Resolved</Badge> : null}
                                </div>
                                <p className="font-medium text-foreground">{n.message}</p>
                                <p className="mt-1 tabular-nums text-[11px] text-muted-foreground">
                                  {formatDateTimeIST(n.created_at)}
                                  {target ? ' · Click to view record' : ''}
                                </p>
                              </button>
                              {!n.is_read ? (
                                <button
                                  type="button"
                                  aria-label={`Mark notification ${n.id} as read`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    markReadMutation.mutate(n.id)
                                  }}
                                  className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                                >
                                  Read
                                </button>
                              ) : null}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Light / Dark / System Theme Switcher */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={cycleTheme}
              aria-label={`Theme: ${theme}. Click to switch`}
              title={`Theme: ${theme} (Light / Dark / System)`}
            >
              {theme === 'light' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : theme === 'dark' ? (
                <Moon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Laptop className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="hidden capitalize xl:inline">{theme}</span>
            </Button>

            {/* User Profile Dropdown */}
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="User profile menu"
                aria-expanded={profileOpen}
                onClick={() => {
                  setProfileOpen((prev) => !prev)
                  setNotifOpen(false)
                }}
              >
                <UserIcon className="h-4 w-4" aria-hidden="true" />
                <span className="hidden max-w-28 truncate sm:inline">
                  {auth?.user.name ?? 'Account'}
                </span>
              </Button>

              {profileOpen && auth && (
                <div className="absolute right-0 mt-2 w-64 rounded-[12px] border border-border bg-card p-3 shadow-lg">
                  <div className="border-b border-border pb-2.5">
                    <p className="truncate text-sm font-semibold">{auth.user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{auth.user.email}</p>
                    {auth.active_business && (
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium">
                          {auth.active_business.name}
                        </span>
                        <Badge variant="default">
                          {auth.active_membership?.role ?? 'Admin'}
                        </Badge>
                      </div>
                    )}
                  </div>

                  <div className="mt-2 space-y-1">
                    {!auth.user.is_platform_admin && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false)
                          navigate('/settings')
                        }}
                        className="flex w-full items-center rounded-[8px] px-2.5 py-1.5 text-left text-sm hover:bg-muted"
                      >
                        Settings &amp; Security
                      </button>
                    )}
                    {auth.user.is_platform_admin && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false)
                          navigate('/platform')
                        }}
                        className="flex w-full items-center rounded-[8px] px-2.5 py-1.5 text-left text-sm hover:bg-muted"
                      >
                        Platform Admin
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false)
                        navigate('/status')
                      }}
                      className="flex w-full items-center rounded-[8px] px-2.5 py-1.5 text-left text-sm hover:bg-muted"
                    >
                      System Health Status
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      disabled={isLoggingOut}
                      className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-sm text-destructive hover:bg-destructive/10"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      {isLoggingOut ? 'Signing out...' : 'Sign out'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {auth?.active_business?.is_demo ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/20 bg-primary/5 px-4 py-2 text-xs sm:px-6">
            <span className="flex items-center gap-2 font-medium text-foreground">
              <Info className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Isolated Demo Workspace ({auth.active_business.name}) — Fictional sample data only; isolated from real business accounts.
            </span>
            <Link
              to="/register"
              className="font-semibold text-primary hover:underline"
            >
              Create Real Business Account →
            </Link>
          </div>
        ) : null}

        {/* Page Content (24px padding) */}
        <main className="flex-1 p-6">{children ?? <Outlet />}</main>
      </div>
    </div>
  )
}
