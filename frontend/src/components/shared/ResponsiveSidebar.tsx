import {
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  CreditCard,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RotateCcw,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { NavLink } from 'react-router-dom'

import { StockFlowLogo } from '@/components/shared/StockFlowLogo'
import type { AuthContextResponse } from '@/types/auth'
import { cn } from '@/utils/cn'

export interface SidebarNavItem {
  label: string
  to: string
  icon: typeof LayoutDashboard
  permission?: string
  platformAdminOnly?: boolean
  status?: 'live' | 'planned'
}

export interface SidebarNavGroup {
  heading: string
  items: SidebarNavItem[]
}

// eslint-disable-next-line react-refresh/only-export-components
export const SIDEBAR_NAV_GROUPS: SidebarNavGroup[] = [
  {
    heading: 'Overview',
    items: [
      { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'view_dashboard', status: 'live' },
    ],
  },
  {
    heading: 'Inventory',
    items: [
      { label: 'Products', to: '/products', icon: Package, permission: 'view_products', status: 'live' },
      { label: 'Categories', to: '/categories', icon: FolderTree, permission: 'view_products', status: 'live' },
      { label: 'Stock Management', to: '/inventory', icon: Boxes, permission: 'manage_inventory', status: 'live' },
      { label: 'Smart Restocking', to: '/restocking', icon: TrendingUp, permission: 'manage_restocking', status: 'live' },
    ],
  },
  {
    heading: 'Transactions',
    items: [
      { label: 'POS Billing', to: '/pos', icon: ShoppingCart, permission: 'use_pos', status: 'live' },
      { label: 'Sales and Invoices', to: '/sales', icon: Receipt, permission: 'use_pos', status: 'live' },
      { label: 'Purchases', to: '/purchases', icon: ClipboardList, permission: 'manage_purchases', status: 'live' },
      { label: 'Payments', to: '/payments', icon: CreditCard, permission: 'manage_payments', status: 'live' },
      { label: 'Returns', to: '/returns', icon: RotateCcw, permission: 'manage_returns', status: 'live' },
    ],
  },
  {
    heading: 'Business',
    items: [
      { label: 'Customers', to: '/customers', icon: Users, permission: 'manage_customers', status: 'live' },
      { label: 'Suppliers', to: '/suppliers', icon: Truck, permission: 'manage_suppliers', status: 'live' },
      { label: 'Expenses', to: '/expenses', icon: Wallet, permission: 'manage_expenses', status: 'live' },
      { label: 'Reports', to: '/reports', icon: BarChart3, permission: 'view_reports', status: 'live' },
    ],
  },
  {
    heading: 'Administration',
    items: [
      { label: 'Employees', to: '/employees', icon: UserCog, permission: 'manage_employees', status: 'live' },
      { label: 'Settings', to: '/settings', icon: Settings, status: 'live' },
      { label: 'Audit Logs', to: '/audit-logs', icon: ScrollText, permission: 'view_audit_logs', status: 'live' },
      {
        label: 'Platform Admin',
        to: '/platform',
        icon: ShieldCheck,
        platformAdminOnly: true,
        status: 'live',
      },
    ],
  },
]

interface ResponsiveSidebarProps {
  auth: AuthContextResponse | null
  hasPermission: (permission: string) => boolean
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
  onSwitchBusiness: (businessId: number) => void
  isSwitchingBusiness: boolean
  onLogout: () => void
  isLoggingOut: boolean
}

export function ResponsiveSidebar({
  auth,
  hasPermission,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onSwitchBusiness,
  isSwitchingBusiness,
  onLogout,
  isLoggingOut,
}: ResponsiveSidebarProps) {
  const filterItems = (items: SidebarNavItem[]) =>
    items.filter((item) => {
      if (item.platformAdminOnly) {
        return Boolean(auth?.user.is_platform_admin)
      }
      if (item.permission) {
        return hasPermission(item.permission)
      }
      return true
    })

  const renderSidebarBody = (isCollapsed: boolean, isMobile = false) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand Header (64px matching top header height) */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800 px-4">
        <StockFlowLogo
          variant="dark"
          size="sm"
          collapsed={isCollapsed}
          showSubtitle
          subtitle="Inventory & Billing"
        />

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-[8px] p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-[8px] p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Business Selector */}
      {!isCollapsed && auth?.active_business && (
        <div className="border-b border-slate-800 px-3 py-3">
          <label
            htmlFor={isMobile ? 'mobile-business-select' : 'sidebar-business-select'}
            className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400"
          >
            <Building2 className="h-3 w-3" aria-hidden="true" />
            Workspace
          </label>
          {auth.businesses.length > 1 ? (
            <select
              id={isMobile ? 'mobile-business-select' : 'sidebar-business-select'}
              aria-label="Select business workspace"
              value={auth.active_business.id}
              disabled={isSwitchingBusiness}
              onChange={(e) => onSwitchBusiness(Number(e.target.value))}
              className="h-9 w-full rounded-[8px] border border-slate-700 bg-slate-800/80 px-2.5 text-xs font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {auth.businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name} ({biz.role})
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center justify-between rounded-[8px] border border-slate-800 bg-slate-800/40 px-2.5 py-2">
              <span className="truncate text-xs font-medium text-white">
                {auth.active_business.name}
              </span>
              {auth.active_membership && (
                <span className="ml-2 shrink-0 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
                  {auth.active_membership.role}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Grouped Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {SIDEBAR_NAV_GROUPS.map((group) => {
          const items = filterItems(group.items)
          if (items.length === 0) {
            return null
          }
          return (
            <div key={group.heading} className="space-y-1">
              {!isCollapsed && (
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.heading}
                </p>
              )}
              {items.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={isMobile ? onCloseMobile : undefined}
                    title={
                      isCollapsed
                        ? `${item.label}${item.status === 'planned' ? ' (Upcoming)' : ''}`
                        : undefined
                    }
                    className={({ isActive }) =>
                      cn(
                        'flex items-center justify-between gap-2 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                        isActive
                          ? 'bg-primary text-white'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white',
                        isCollapsed && 'justify-center px-2',
                      )
                    }
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isCollapsed && item.status === 'planned' && (
                      <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                        Soon
                      </span>
                    )}
                  </NavLink>
                )
              })}
            </div>
          )
        })}
      </nav>

      {/* Profile & Logout Footer */}
      {auth?.user && (
        <div className="shrink-0 border-t border-slate-800 p-3">
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-[8px] p-2',
              isCollapsed ? 'justify-center' : 'justify-between',
            )}
          >
            {!isCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white">{auth.user.name}</p>
                <p className="truncate text-[11px] text-slate-400">{auth.user.email}</p>
              </div>
            )}
            <button
              type="button"
              onClick={onLogout}
              disabled={isLoggingOut}
              aria-label="Sign out"
              title="Sign out"
              className="rounded-[8px] p-1.5 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <>
      {/* Desktop Sidebar: 248px expanded / 72px collapsed */}
      <aside
        className={cn(
          'hidden shrink-0 border-r border-slate-800 transition-[width] duration-200 lg:block',
          collapsed ? 'w-[72px]' : 'w-[248px]',
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebarBody(collapsed, false)}</div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[248px] shadow-xl">
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}
    </>
  )
}
