import { ShieldAlert } from 'lucide-react'
import { type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/hooks/useAuth'

interface ProtectedRouteProps {
  children: ReactNode
  requiredPermission?: string
  requirePlatformAdmin?: boolean
}

export function ProtectedRoute({
  children,
  requiredPermission,
  requirePlatformAdmin = false,
}: ProtectedRouteProps) {
  const { auth, isLoading, isAuthenticated, hasPermission } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-background p-6"
        aria-label="Verifying session"
      >
        <div className="w-full max-w-md space-y-4 rounded-[12px] border border-border bg-card p-6">
          <div className="h-5 w-40 animate-pulse rounded bg-muted" />
          <div className="h-4 w-64 animate-pulse rounded bg-muted" />
          <div className="h-24 w-full animate-pulse rounded bg-muted" />
        </div>
      </div>
    )
  }

  if (!isAuthenticated || !auth) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  if (requirePlatformAdmin && !auth.user.is_platform_admin) {
    return (
      <div className="p-6">
        <Card className="mx-auto max-w-lg border-destructive/30">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <CardTitle>Platform Access Required</CardTitle>
            </div>
            <CardDescription>
              This section is restricted to StockFlow platform administrators.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Your active session belongs to a business workspace without platform-admin rights.
          </CardContent>
        </Card>
      </div>
    )
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <div className="p-6">
        <Card className="mx-auto max-w-lg border-warning/40">
          <CardHeader>
            <div className="flex items-center gap-2 text-warning">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <CardTitle>Access Restricted</CardTitle>
            </div>
            <CardDescription>
              Your current role ({auth.active_membership?.role ?? 'None'}) does not permit this
              module.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Switch to an authorized business or ask your business owner to update your role.
          </CardContent>
        </Card>
      </div>
    )
  }

  return <>{children}</>
}
