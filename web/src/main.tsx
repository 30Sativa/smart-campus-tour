// CI timing probe for feature/claude/ci-faster; do not merge.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { QueryProvider } from './app/providers/query-provider'
import { router } from './app/router'
import './index.css'

import { ThemeProvider } from './app/providers/theme-provider'
import { AuthBootstrap } from './auth/AuthBootstrap'
import { installChunkReloadHandler } from './app/chunk-reload'
import { RouteAnnouncer } from './components/ui/RouteAnnouncer'

installChunkReloadHandler()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryProvider>
      <ThemeProvider>
        <AuthBootstrap>
          <RouterProvider router={router} />
          <RouteAnnouncer />
        </AuthBootstrap>
      </ThemeProvider>
    </QueryProvider>
  </StrictMode>,
)
