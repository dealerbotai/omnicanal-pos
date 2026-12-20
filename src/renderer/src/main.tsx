import React from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { router } from './app/router'
import { AuthProvider } from './app/AuthProvider'
import { ToastViewport } from './components/ui'
import { installPosApiBridge } from './platform/pos-api-bridge'
import '@fontsource-variable/inter'
import './styles/index.css'
import './styles/apple-workspace.css'
import './styles/login-macos.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 30000
    }
  }
})

installPosApiBridge()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <ToastViewport />
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>
)
