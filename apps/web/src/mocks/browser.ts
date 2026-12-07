// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'

export const worker = setupWorker(...handlers)
