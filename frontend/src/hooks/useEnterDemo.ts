import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'

import { useAuth } from '@/hooks/useAuth'
import { enterDemoWorkspace } from '@/services/authService'

export function useEnterDemo() {
  const { setAuthContext } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const mutation = useMutation({
    mutationFn: enterDemoWorkspace,
    onSuccess: (data) => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })
      setAuthContext(data)
      navigate('/', { replace: true })
    },
  })

  return {
    enterDemo: () => mutation.mutateAsync(),
    isEnteringDemo: mutation.isPending,
    demoError: mutation.error,
  }
}
