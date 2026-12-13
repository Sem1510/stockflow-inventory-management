import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { ApiError, setUnauthorizedHandler } from '@/services/apiClient'
import {
  fetchCurrentUser,
  logoutUser,
  switchBusiness as switchBusinessApi,
} from '@/services/authService'
import type { AuthContextResponse } from '@/types/auth'

const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const

interface AuthContextValue {
  auth: AuthContextResponse | null
  isLoading: boolean
  isAuthenticated: boolean
  sessionExpired: boolean
  clearSessionExpired: () => void
  setAuthContext: (data: AuthContextResponse) => void
  logout: () => Promise<void>
  isLoggingOut: boolean
  switchBusiness: (businessId: number) => Promise<void>
  isSwitchingBusiness: boolean
  hasPermission: (permission: string) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [sessionExpired, setSessionExpired] = useState(false)

  const meQuery = useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: async () => {
      try {
        return await fetchCurrentUser()
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          return null
        }
        throw err
      }
    },
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })

  useEffect(() => {
    setUnauthorizedHandler(() => {
      const current = queryClient.getQueryData<AuthContextResponse | null>(AUTH_ME_QUERY_KEY)
      if (current) {
        setSessionExpired(true)
      }
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, null)
    })
    return () => setUnauthorizedHandler(null)
  }, [queryClient])

  const setAuthContext = useCallback(
    (data: AuthContextResponse) => {
      setSessionExpired(false)
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, data)
    },
    [queryClient],
  )

  const logoutMutation = useMutation({
    mutationFn: logoutUser,
    onSettled: () => {
      setSessionExpired(false)
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, null)
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })
    },
  })

  const switchMutation = useMutation({
    mutationFn: switchBusinessApi,
    onSuccess: (data) => {
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, data)
      queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })
    },
  })

  const logout = useCallback(async () => {
    await logoutMutation.mutateAsync()
  }, [logoutMutation])

  const switchBusiness = useCallback(
    async (businessId: number) => {
      await switchMutation.mutateAsync(businessId)
    },
    [switchMutation],
  )

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false)
  }, [])

  const auth = meQuery.data ?? null

  const hasPermission = useCallback(
    (permission: string) => {
      if (!auth) {
        return false
      }
      return Boolean(auth.permissions?.[permission])
    },
    [auth],
  )

  const value = useMemo<AuthContextValue>(
    () => ({
      auth,
      isLoading: meQuery.isLoading,
      isAuthenticated: Boolean(auth),
      sessionExpired,
      clearSessionExpired,
      setAuthContext,
      logout,
      isLoggingOut: logoutMutation.isPending,
      switchBusiness,
      isSwitchingBusiness: switchMutation.isPending,
      hasPermission,
    }),
    [
      auth,
      meQuery.isLoading,
      sessionExpired,
      clearSessionExpired,
      setAuthContext,
      logout,
      logoutMutation.isPending,
      switchBusiness,
      switchMutation.isPending,
      hasPermission,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return ctx
}
