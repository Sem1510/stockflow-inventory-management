import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { LandingPage } from '@/features/public/LandingPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { useAuth } from '@/hooks/useAuth'
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout'
import { ProtectedRoute } from '@/routes/ProtectedRoute'

const AcceptInvitationPage = lazy(() =>
  import('@/features/auth/AcceptInvitationPage').then((m) => ({ default: m.AcceptInvitationPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('@/features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
)
const PlatformAdminPage = lazy(() =>
  import('@/features/auth/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage })),
)
const RegisterBusinessPage = lazy(() =>
  import('@/features/auth/RegisterBusinessPage').then((m) => ({ default: m.RegisterBusinessPage })),
)
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
)
const ReportsPage = lazy(() =>
  import('@/features/analytics/ReportsPage').then((m) => ({ default: m.ReportsPage })),
)
const CategoriesPage = lazy(() =>
  import('@/features/catalog/CategoriesPage').then((m) => ({ default: m.CategoriesPage })),
)
const ProductsPage = lazy(() =>
  import('@/features/catalog/ProductsPage').then((m) => ({ default: m.ProductsPage })),
)
const CustomerDetailPage = lazy(() =>
  import('@/features/customers/CustomerDetailPage').then((m) => ({ default: m.CustomerDetailPage })),
)
const CustomersPage = lazy(() =>
  import('@/features/customers/CustomersPage').then((m) => ({ default: m.CustomersPage })),
)
const AuditLogsPage = lazy(() =>
  import('@/features/audit/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })),
)
const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const EmployeesPage = lazy(() =>
  import('@/features/employees/EmployeesPage').then((m) => ({ default: m.EmployeesPage })),
)
const ExpensesPage = lazy(() =>
  import('@/features/finance/ExpensesPage').then((m) => ({ default: m.ExpensesPage })),
)
const PaymentsPage = lazy(() =>
  import('@/features/finance/PaymentsPage').then((m) => ({ default: m.PaymentsPage })),
)
const InventoryPage = lazy(() =>
  import('@/features/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })),
)
const SmartRestockingPage = lazy(() =>
  import('@/features/inventory/SmartRestockingPage').then((m) => ({
    default: m.SmartRestockingPage,
  })),
)
const GoodsReceivingPage = lazy(() =>
  import('@/features/procurement/GoodsReceivingPage').then((m) => ({ default: m.GoodsReceivingPage })),
)
const PurchaseCreatePage = lazy(() =>
  import('@/features/procurement/PurchaseCreatePage').then((m) => ({ default: m.PurchaseCreatePage })),
)
const PurchaseDetailPage = lazy(() =>
  import('@/features/procurement/PurchaseDetailPage').then((m) => ({ default: m.PurchaseDetailPage })),
)
const PurchasesPage = lazy(() =>
  import('@/features/procurement/PurchasesPage').then((m) => ({ default: m.PurchasesPage })),
)
const SupplierDetailPage = lazy(() =>
  import('@/features/procurement/SupplierDetailPage').then((m) => ({ default: m.SupplierDetailPage })),
)
const SuppliersPage = lazy(() =>
  import('@/features/procurement/SuppliersPage').then((m) => ({ default: m.SuppliersPage })),
)
const ReturnsPage = lazy(() =>
  import('@/features/returns/ReturnsPage').then((m) => ({ default: m.ReturnsPage })),
)
const PosBillingPage = lazy(() =>
  import('@/features/sales/PosBillingPage').then((m) => ({ default: m.PosBillingPage })),
)
const SaleDetailPage = lazy(() =>
  import('@/features/sales/SaleDetailPage').then((m) => ({ default: m.SaleDetailPage })),
)
const SalesListPage = lazy(() =>
  import('@/features/sales/SalesListPage').then((m) => ({ default: m.SalesListPage })),
)
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const SystemStatusPage = lazy(() =>
  import('@/features/status/SystemStatusPage').then((m) => ({ default: m.SystemStatusPage })),
)

function RootEntry() {
  const { isAuthenticated, isLoading } = useAuth()

  if (isLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-background p-6"
        aria-label="Loading StockFlow"
      >
        <div className="w-full max-w-md space-y-4 rounded-[12px] border border-border bg-card p-6">
          <div className="h-5 w-40 animate-pulse rounded bg-muted" />
          <div className="h-24 w-full animate-pulse rounded bg-muted" />
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <LandingPage />
  }

  return (
    <ProtectedRoute>
      <WorkspaceLayout>
        <DashboardPage />
      </WorkspaceLayout>
    </ProtectedRoute>
  )
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <div className="p-6">
            <DashboardSkeleton />
          </div>
        }
      >
        <Routes>
        {/* Public Marketing & Authentication Routes */}
        <Route path="/" element={<RootEntry />} />
        <Route path="/home" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterBusinessPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/reset-password/:uid/:token" element={<ResetPasswordPage />} />
        <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
        <Route path="/accept-invitation/:token" element={<AcceptInvitationPage />} />

        {/* Protected Authenticated Workspace */}
        <Route
          element={
            <ProtectedRoute>
              <WorkspaceLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/status" element={<SystemStatusPage />} />
          <Route
            path="/platform"
            element={
              <ProtectedRoute requirePlatformAdmin>
                <PlatformAdminPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/products"
            element={
              <ProtectedRoute requiredPermission="view_products">
                <ProductsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/categories"
            element={
              <ProtectedRoute requiredPermission="view_products">
                <CategoriesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/inventory"
            element={
              <ProtectedRoute requiredPermission="manage_inventory">
                <InventoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/restocking"
            element={
              <ProtectedRoute requiredPermission="manage_restocking">
                <SmartRestockingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/pos"
            element={
              <ProtectedRoute requiredPermission="use_pos">
                <PosBillingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/sales"
            element={
              <ProtectedRoute requiredPermission="use_pos">
                <SalesListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/sales/:id"
            element={
              <ProtectedRoute requiredPermission="use_pos">
                <SaleDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/purchases"
            element={
              <ProtectedRoute requiredPermission="manage_purchases">
                <PurchasesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/purchases/new"
            element={
              <ProtectedRoute requiredPermission="manage_purchases">
                <PurchaseCreatePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/purchases/:id"
            element={
              <ProtectedRoute requiredPermission="manage_purchases">
                <PurchaseDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/purchases/:id/receive"
            element={
              <ProtectedRoute requiredPermission="manage_purchases">
                <GoodsReceivingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/returns"
            element={
              <ProtectedRoute requiredPermission="manage_returns">
                <ReturnsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/payments"
            element={
              <ProtectedRoute requiredPermission="manage_payments">
                <PaymentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/customers"
            element={
              <ProtectedRoute requiredPermission="manage_customers">
                <CustomersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/customers/:id"
            element={
              <ProtectedRoute requiredPermission="manage_customers">
                <CustomerDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/suppliers"
            element={
              <ProtectedRoute requiredPermission="manage_suppliers">
                <SuppliersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/suppliers/:id"
            element={
              <ProtectedRoute requiredPermission="manage_suppliers">
                <SupplierDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/expenses"
            element={
              <ProtectedRoute requiredPermission="manage_expenses">
                <ExpensesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute requiredPermission="view_reports">
                <ReportsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/employees"
            element={
              <ProtectedRoute requiredPermission="manage_employees">
                <EmployeesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <SettingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/audit-logs"
            element={
              <ProtectedRoute requiredPermission="view_audit_logs">
                <AuditLogsPage />
              </ProtectedRoute>
            }
          />
        </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
