import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { useEnterDemo } from '@/hooks/useEnterDemo'
import { AuthLayout } from '@/layouts/AuthLayout'
import { ApiError } from '@/services/apiClient'
import { loginUser } from '@/services/authService'

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  remember_me: z.boolean(),
})

type LoginFormValues = z.infer<typeof loginSchema>

export function LoginPage() {
  const [showPassword, setShowPassword] = useState(false)
  const [demoError, setDemoError] = useState<string | null>(null)
  const { setAuthContext, sessionExpired, clearSessionExpired } = useAuth()
  const { enterDemo, isEnteringDemo } = useEnterDemo()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const isExpired = sessionExpired || searchParams.get('expired') === '1'
  const redirectTo =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/'

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      remember_me: false,
    },
  })

  const loginMutation = useMutation({
    mutationFn: loginUser,
    onSuccess: (data) => {
      clearSessionExpired()
      setAuthContext(data)
      navigate(data.user.is_platform_admin && !data.active_business ? '/platform' : redirectTo, {
        replace: true,
      })
    },
  })

  const onSubmit = (values: LoginFormValues) => {
    loginMutation.mutate(values)
  }

  const errorMessage =
    loginMutation.error instanceof ApiError
      ? loginMutation.error.message
      : loginMutation.error instanceof Error
        ? loginMutation.error.message
        : null

  return (
    <AuthLayout
      title="Sign in to StockFlow"
      subtitle="Access your business workspace, inventory ledger, and POS billing."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {isExpired && !loginMutation.isError && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-[8px] border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Your session expired. Please sign in again to continue.</span>
          </div>
        )}

        {(errorMessage || demoError) && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage ?? demoError}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="owner@company.com"
            aria-invalid={Boolean(errors.email)}
            {...register('email')}
          />
          {errors.email && (
            <p className="text-xs text-destructive">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-primary hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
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
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {errors.password && (
            <p className="text-xs text-destructive">{errors.password.message}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            id="remember_me"
            type="checkbox"
            className="h-4 w-4 rounded border-input accent-primary"
            {...register('remember_me')}
          />
          <Label htmlFor="remember_me" className="text-sm font-normal text-muted-foreground">
            Remember me on this device (14 days)
          </Label>
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={loginMutation.isPending}
        >
          {loginMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Signing in...
            </>
          ) : (
            'Sign in'
          )}
        </Button>

        <p className="pt-2 text-center text-sm text-muted-foreground">
          New business on StockFlow?{' '}
          <Link to="/register" className="font-medium text-primary hover:underline">
            Register your business
          </Link>
        </p>

        <div className="border-t border-border pt-3 text-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isEnteringDemo}
            onClick={async () => {
              setDemoError(null)
              try {
                await enterDemo()
                navigate('/', { replace: true })
              } catch (err) {
                setDemoError(
                  err instanceof Error
                    ? err.message
                    : 'Unable to launch the demo workspace.',
                )
              }
            }}
          >
            {isEnteringDemo ? 'Starting isolated demo...' : 'Explore Isolated Demo Workspace'}
          </Button>
        </div>
      </form>
    </AuthLayout>
  )
}
