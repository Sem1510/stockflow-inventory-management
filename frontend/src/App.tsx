import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NotificationToastProvider } from '@/components/shared/NotificationToast'
import { ThemeProvider } from '@/components/ThemeProvider'
import { AuthProvider } from '@/hooks/useAuth'
import { AppRouter } from '@/routes/AppRouter'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
})

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <NotificationToastProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <AppRouter />
            </AuthProvider>
          </QueryClientProvider>
        </NotificationToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}

export default App
