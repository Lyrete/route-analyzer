import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { Route, Switch } from 'wouter'
import { TooltipProvider } from '@/components/ui/tooltip'
import './index.css'

// Each part loads only its own code.
const AnalyzerApp = lazy(() => import('./App.tsx'))
const GameApp = lazy(() => import('./game/GameApp.tsx'))
// Dev only (left out of builds): draw the game's route choices.
const GameAdmin = import.meta.env.DEV ? lazy(() => import('./game/admin/AdminApp.tsx')) : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <Suspense>
        <Switch>
          {GameAdmin && <Route path="/game/admin" component={GameAdmin} />}
          <Route path="/game" component={GameApp} />
          <Route component={AnalyzerApp} />
        </Switch>
      </Suspense>
    </TooltipProvider>
  </StrictMode>,
)
