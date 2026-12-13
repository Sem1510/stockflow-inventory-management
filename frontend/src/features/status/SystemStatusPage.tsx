import { useMutation } from '@tanstack/react-query'
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useHealthStatus } from '@/hooks/useHealthStatus'
import { ApiError } from '@/services/apiClient'
import { bootstrapCsrf } from '@/services/healthService'
import { formatDateTimeIST } from '@/utils/formatters'

export function SystemStatusPage() {
  const { data, isLoading, isFetching, isError, error, refetch } = useHealthStatus()

  const csrfMutation = useMutation({
    mutationFn: bootstrapCsrf,
  })

  const apiError = error instanceof ApiError ? error : null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Environment &amp; API Status
            </h1>
            <Badge variant="outline">Temporary Bootstrap Screen</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Verifies React SPA communication with Django REST Framework via{' '}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
              GET /api/v1/health/
            </code>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => csrfMutation.mutate()}
            disabled={csrfMutation.isPending}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            {csrfMutation.isPending ? 'Checking CSRF...' : 'Verify CSRF Cookie'}
          </Button>
          <Button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              className={isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
              aria-hidden="true"
            />
            {isFetching ? 'Checking...' : 'Re-check Health'}
          </Button>
        </div>
      </div>

      {csrfMutation.isSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[12px] border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            CSRF cookie synchronized via{' '}
            <code className="font-mono text-xs">/api/v1/auth/csrf/</code>.
          </span>
        </div>
      )}

      {csrfMutation.isError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Unable to obtain CSRF cookie:{' '}
            {csrfMutation.error instanceof Error
              ? csrfMutation.error.message
              : 'Request failed'}
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-6 md:grid-cols-3" aria-label="Loading health status">
          {[1, 2, 3].map((item) => (
            <Card key={item}>
              <CardHeader>
                <div className="h-4 w-32 animate-pulse rounded bg-muted" />
                <div className="h-3 w-48 animate-pulse rounded bg-muted" />
              </CardHeader>
              <CardContent>
                <div className="h-8 w-24 animate-pulse rounded bg-muted" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : isError ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-destructive">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
                <CardTitle>Backend Unreachable or Degraded</CardTitle>
              </div>
              <Badge variant="destructive">
                {apiError ? `HTTP ${apiError.status}` : 'Network Error'}
              </Badge>
            </div>
            <CardDescription>
              Ensure the Django backend server is running and the Vite proxy target is
              configured properly.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-foreground">
              {error instanceof Error ? error.message : 'Unknown connection error'}
            </p>
            {apiError?.details !== undefined && (
              <pre className="overflow-auto rounded-[8px] border border-border bg-muted p-3 text-xs text-muted-foreground">
                {JSON.stringify(apiError.details, null, 2)}
              </pre>
            )}
          </CardContent>
        </Card>
      ) : data ? (
        <div className="grid gap-6 md:grid-cols-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <div>
                <CardTitle>Django API Service</CardTitle>
                <CardDescription>{data.service}</CardDescription>
              </div>
              <Server className="h-5 w-5 text-primary" aria-hidden="true" />
            </CardHeader>
            <CardContent className="space-y-3 pt-2">
              <div className="flex items-center gap-2">
                <Badge variant={data.status === 'ok' ? 'success' : 'warning'}>
                  {data.status === 'ok' ? 'Connected & Healthy' : 'Degraded'}
                </Badge>
                <span className="tabular-nums text-xs text-muted-foreground">
                  v{data.version}
                </span>
              </div>
              <p className="tabular-nums text-xs text-muted-foreground">
                Checked: {formatDateTimeIST(data.timestamp)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <div>
                <CardTitle>MySQL InnoDB</CardTitle>
                <CardDescription>Database: {data.database.name}</CardDescription>
              </div>
              <Database className="h-5 w-5 text-primary" aria-hidden="true" />
            </CardHeader>
            <CardContent className="space-y-3 pt-2">
              <Badge
                variant={
                  data.database.status === 'connected' ? 'success' : 'destructive'
                }
              >
                {data.database.status === 'connected'
                  ? 'Connected'
                  : 'Unavailable'}
              </Badge>
              {data.database.detail && (
                <p className="text-xs text-destructive">{data.database.detail}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <div>
                <CardTitle>Locale &amp; Runtime</CardTitle>
                <CardDescription>Business defaults</CardDescription>
              </div>
              <Activity className="h-5 w-5 text-primary" aria-hidden="true" />
            </CardHeader>
            <CardContent className="space-y-2 pt-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Currency</span>
                <span className="font-medium tabular-nums">{data.currency} (₹)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Timezone</span>
                <span className="font-medium tabular-nums">{data.timezone}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  )
}
