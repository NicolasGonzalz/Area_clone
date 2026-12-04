import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n from '../shared/i18n'
import { server } from './server'
import { clearSession } from '../shared/auth/session'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))

beforeEach(async () => {
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  cleanup()
  clearSession()
  server.resetHandlers()
})

afterAll(() => server.close())
