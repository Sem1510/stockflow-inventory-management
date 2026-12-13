import { Building2, Check, ShieldCheck, UserCheck, X } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useAuth } from '@/hooks/useAuth'

export function WorkspaceHomePage() {
  const { auth } = useAuth()

  if (!auth) {
    return null
  }

  const permissionEntries = Object.entries(auth.permissions)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Welcome back, {auth.user.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {auth.active_business
              ? `Signed in to ${auth.active_business.name} (${auth.active_business.currency}).`
              : 'Authenticated session active.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {auth.user.is_platform_admin && (
            <Button asChild variant="outline">
              <Link to="/platform">Open Platform Admin</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/status">System Health</Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle>Account Session</CardTitle>
              <CardDescription>{auth.user.email}</CardDescription>
            </div>
            <UserCheck className="h-5 w-5 text-primary" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-2 pt-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Status</span>
              <Badge variant="success">Authenticated</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Platform Admin</span>
              <span className="font-medium">
                {auth.user.is_platform_admin ? 'Yes' : 'No'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle>Active Business</CardTitle>
              <CardDescription>
                {auth.active_business?.slug ?? 'No tenant selected'}
              </CardDescription>
            </div>
            <Building2 className="h-5 w-5 text-primary" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-2 pt-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Workspace</span>
              <span className="font-medium">
                {auth.active_business?.name ?? 'N/A'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Role</span>
              <Badge variant="default">
                {auth.active_membership?.role ?? 'Platform Only'}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle>Multi-Business Access</CardTitle>
              <CardDescription>Authorized workspaces</CardDescription>
            </div>
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-2 pt-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Active Memberships</span>
              <span className="font-semibold tabular-nums">
                {auth.businesses.length}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {auth.businesses.length > 1
                ? 'Use the top header switcher to change active business.'
                : 'Isolated strictly to your authorized business data.'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Role Permission Matrix (Current Session)</CardTitle>
          <CardDescription>
            Backend-enforced capabilities for your active role. Operational modules will be
            activated in upcoming phases.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {permissionEntries.map(([perm, allowed]) => (
              <div
                key={perm}
                className="flex items-center justify-between rounded-[8px] border border-border px-3 py-2 text-xs"
              >
                <span className="font-mono">{perm}</span>
                {allowed ? (
                  <Check className="h-4 w-4 text-success" aria-label="Allowed" />
                ) : (
                  <X className="h-4 w-4 text-muted-foreground" aria-label="Restricted" />
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
