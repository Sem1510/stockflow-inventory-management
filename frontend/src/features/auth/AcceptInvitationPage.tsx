import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertCircle, Building2, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { AuthLayout } from '@/layouts/AuthLayout'
import { ApiError } from '@/services/apiClient'
import { acceptInvitation, inspectInvitation } from '@/services/authService'

const acceptSchema = z
  .object({
    name: z.string().trim().min(2, 'Full name is required'),
    phone: z.string().trim().optional(),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirm_password: z.string().min(8, 'Confirm your password'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  })

type AcceptFormValues = z.infer<typeof acceptSchema>

export function AcceptInvitationPage() {
  const [showPassword, setShowPassword] = useState(false)
  const params = useParams<{ token?: string }>()
  const [searchParams] = useSearchParams()
  const token = params.token || searchParams.get('token') || ''

  const { setAuthContext } = useAuth()
  const navigate = useNavigate()

  const inviteQuery = useQuery({
    queryKey: ['auth', 'invitation', token],
    queryFn: () => inspectInvitation(token),
    enabled: Boolean(token),
    retry: false,
  })

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<AcceptFormValues>({
    resolver: zodResolver(acceptSchema),
    defaultValues: {
      name: '',
      phone: '',
      password: '',
      confirm_password: '',
    },
  })

  useEffect(() => {
    if (inviteQuery.data?.name) {
      setValue('name', inviteQuery.data.name)
    }
  }, [inviteQuery.data, setValue])

  const acceptMutation = useMutation({
    mutationFn: (values: AcceptFormValues) =>
      acceptInvitation({
        token,
        name: values.name,
        phone: values.phone,
        password: values.password,
        confirm_password: values.confirm_password,
      }),
    onSuccess: (data) => {
      setAuthContext(data)
      navigate('/', { replace: true })
    },
  })

  const submitError =
    acceptMutation.error instanceof ApiError
      ? acceptMutation.error.message
      : acceptMutation.error instanceof Error
        ? acceptMutation.error.message
        : null

  return (
    <AuthLayout
      title="Accept employee invitation"
      subtitle="Activate your business membership and sign in to StockFlow."
    >
      {!token ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Invitation token is missing from the link.</span>
          </div>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </div>
      ) : inviteQuery.isLoading ? (
        <div className="space-y-3 py-4" aria-label="Loading invitation">
          <div className="h-5 w-48 animate-pulse rounded bg-muted" />
          <div className="h-10 w-full animate-pulse rounded bg-muted" />
          <div className="h-10 w-full animate-pulse rounded bg-muted" />
        </div>
      ) : inviteQuery.isError ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {inviteQuery.error instanceof Error
                ? inviteQuery.error.message
                : 'Invitation is invalid or expired.'}
            </span>
          </div>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">Back to sign in</Link>
          </Button>
        </div>
      ) : inviteQuery.data ? (
        <form
          onSubmit={handleSubmit((values) => acceptMutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          <div className="flex items-center justify-between rounded-[8px] border border-border bg-muted/50 p-3">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium">{inviteQuery.data.business_name}</p>
                <p className="text-xs text-muted-foreground">{inviteQuery.data.email}</p>
              </div>
            </div>
            <Badge>{inviteQuery.data.role}</Badge>
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              placeholder="Your full name"
              aria-invalid={Boolean(errors.name)}
              {...register('name')}
            />
            {errors.name && (
              <p className="text-xs text-destructive">{errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone (optional)</Label>
            <Input id="phone" type="tel" placeholder="+91 98200 00000" {...register('phone')} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">
              {inviteQuery.data.requires_password_setup
                ? 'Create password'
                : 'Verify existing account password'}
            </Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className="pr-10"
                aria-invalid={Boolean(errors.password)}
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirm_password">Confirm password</Label>
            <Input
              id="confirm_password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              aria-invalid={Boolean(errors.confirm_password)}
              {...register('confirm_password')}
            />
            {errors.confirm_password && (
              <p className="text-xs text-destructive">{errors.confirm_password.message}</p>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={acceptMutation.isPending}>
            {acceptMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Activating membership...
              </>
            ) : (
              'Accept invitation & join'
            )}
          </Button>
        </form>
      ) : null}
    </AuthLayout>
  )
}
