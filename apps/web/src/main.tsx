import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/space-grotesk/700.css'
import './shared/styles/tokens.css'
import './shared/styles/reset.css'
import './shared/i18n'
import { initTheme } from './shared/theme/theme'
import App from './app/App'

async function startMockApi() {
  // FAUSSE API DE DÉVELOPPEMENT - À SUPPRIMER quand le back implémente les routes.
  // Retirée du build de production : la condition vaut `false` hors de `npm run dev`.
  if (import.meta.env.DEV && import.meta.env.VITE_MOCK_API === 'true') {
    const { worker } = await import('./mocks/browser')
    await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
  }
}

initTheme()
await startMockApi()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
