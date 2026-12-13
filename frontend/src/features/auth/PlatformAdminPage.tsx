import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Building2, RefreshCw } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  fetchPlatformBusinesses,
  togglePlatformBusinessStatus,
} from '@/services/authService'
import { formatDateTimeIST } from '@/utils/formatters'

export function PlatformAdminPage() {
  const queryClient = useQueryClient()

  const listQuery = useQuery({
    queryKey: ['platform', 'businesses'],
    queryFn: fetchPlatformBusinesses,
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) =>
      togglePlatformBusinessStatus(id, isActive),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['platform', 'businesses'] })
    },
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Platform Administration
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage tenant workspace activation across StockFlow.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void listQuery.refetch()}
          disabled={listQuery.isFetching}
        >
          <RefreshCw
            className={listQuery.isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      {listQuery.isLoading ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <div className="h-5 w-48 animate-pulse rounded bg-muted" />
            <div className="h-12 w-full animate-pulse rounded bg-muted" />
            <div className="h-12 w-full animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      ) : listQuery.isError ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
              <CardTitle>Unable to load platform businesses</CardTitle>
            </div>
            <CardDescription>
              {listQuery.error instanceof Error
                ? listQuery.error.message
                : 'Request failed'}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : listQuery.data?.results.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center p-10 text-center">
            <Building2 className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <p className="font-medium">No registered businesses yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Registered tenant workspaces will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Registered Tenant Workspaces</CardTitle>
            <CardDescription>
              Suspending a business immediately blocks all tenant sessions on protected
              endpoints.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                  <th scope="col" className="pb-3 pr-4 font-medium">Business</th>
                  <th scope="col" className="pb-3 pr-4 font-medium">Contact</th>
                  <th scope="col" className="pb-3 pr-4 font-medium">Active Staff</th>
                  <th scope="col" className="pb-3 pr-4 font-medium">Status</th>
                  <th scope="col" className="pb-3 pr-4 font-medium">Created</th>
                  <th scope="col" className="pb-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {listQuery.data?.results.map((biz) => (
                  <tr key={biz.id} className="hover:bg-muted/40">
                    <td className="py-3 pr-4">
                      <p className="font-medium">{biz.name}</p>
                      <p className="text-xs text-muted-foreground">{biz.slug}</p>
                    </td>
                    <td className="py-3 pr-4 text-xs text-muted-foreground">
                      <p>{biz.email || '—'}</p>
                      <p>{biz.phone || '—'}</p>
                    </td>
                    <td className="py-3 pr-4 tabular-nums">{biz.member_count}</td>
                    <td className="py-3 pr-4">
                      <Badge variant={biz.is_active ? 'success' : 'destructive'}>
                        {biz.is_active ? 'Active' : 'Suspended'}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4 text-xs tabular-nums text-muted-foreground">
                      {formatDateTimeIST(biz.created_at)}
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant={biz.is_active ? 'outline' : 'default'}
                        disabled={toggleMutation.isPending}
                        onClick={() =>
                          toggleMutation.mutate({ id: biz.id, isActive: !biz.is_active })
                        }
                      >
                        {biz.is_active ? 'Suspend' : 'Activate'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
