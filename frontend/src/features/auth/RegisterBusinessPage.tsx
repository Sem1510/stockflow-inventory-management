import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { AuthLayout } from '@/layouts/AuthLayout'
import { ApiError } from '@/services/apiClient'
import { registerBusiness } from '@/services/authService'

const registerSchema = z
  .object({
    owner_name: z.string().trim().min(2, 'Owner full name is required'),
    email: z.string().trim().email('Enter a valid email address'),
    phone: z.string().trim().min(7, 'Enter a valid phone number'),
    business_name: z.string().trim().min(2, 'Business name is required'),
    business_address: z.string().trim().min(5, 'Business address is required'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirm_password: z.string().min(8, 'Confirm your password'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  })

type RegisterFormValues = z.infer<typeof registerSchema>

export function RegisterBusinessPage() {
  const [showPassword, setShowPassword] = useState(false)
  const { setAuthContext } = useAuth()
  const navigate = useNavigate()

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      owner_name: '',
      email: '',
      phone: '',
      business_name: '',
      business_address: '',
      password: '',
      confirm_password: '',
    },
  })

  const registerMutation = useMutation({
    mutationFn: registerBusiness,
    onSuccess: (data) => {
      setAuthContext(data)
      navigate('/', { replace: true })
    },
  })

  const errorMessage =
    registerMutation.error instanceof ApiError
      ? registerMutation.error.message
      : registerMutation.error instanceof Error
        ? registerMutation.error.message
        : null

  return (
    <AuthLayout
      title="Register your business"
      subtitle="Create your isolated StockFlow workspace in under a minute."
    >
      <form
        onSubmit={handleSubmit((values) => registerMutation.mutate(values))}
        className="space-y-4"
        noValidate
      >
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="owner_name">Owner full name</Label>
          <Input
            id="owner_name"
            placeholder="Kiran Deshmukh"
            aria-invalid={Boolean(errors.owner_name)}
            {...register('owner_name')}
          />
          {errors.owner_name && (
            <p className="text-xs text-destructive">{errors.owner_name.message}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="owner@business.com"
              aria-invalid={Boolean(errors.email)}
              {...register('email')}
            />
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone</Label>
            <Input
              id="phone"
              type="tel"
              placeholder="+91 98200 11001"
              aria-invalid={Boolean(errors.phone)}
              {...register('phone')}
            />
            {errors.phone && (
              <p className="text-xs text-destructive">{errors.phone.message}</p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="business_name">Business name</Label>
          <Input
            id="business_name"
            placeholder="Kiran Retail Mart"
            aria-invalid={Boolean(errors.business_name)}
            {...register('business_name')}
          />
          {errors.business_name && (
            <p className="text-xs text-destructive">{errors.business_name.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="business_address">Business address</Label>
          <textarea
            id="business_address"
            rows={2}
            placeholder="42 MG Road, Pune, Maharashtra 411001"
            aria-invalid={Boolean(errors.business_address)}
            className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm text-foreground ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
            {...register('business_address')}
          />
          {errors.business_address && (
            <p className="text-xs text-destructive">{errors.business_address.message}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Min 8 characters"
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
              placeholder="Re-enter password"
              aria-invalid={Boolean(errors.confirm_password)}
              {...register('confirm_password')}
            />
            {errors.confirm_password && (
              <p className="text-xs text-destructive">{errors.confirm_password.message}</p>
            )}
          </div>
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={registerMutation.isPending}
        >
          {registerMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Creating workspace...
            </>
          ) : (
            'Create business account'
          )}
        </Button>

        <p className="pt-2 text-center text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
