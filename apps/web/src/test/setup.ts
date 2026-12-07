import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n from '../shared/i18n'
import { server } from './server'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))

beforeEach(async () => {
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  cleanup()
  server.resetHandlers()
})

afterAll(() => server.close())

class ResizeObserverStub {
  private callback: ResizeObserverCallback

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
  }

  observe(target: Element) {
    queueMicrotask(() => {
      if (target.isConnected) this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver)
    })
  }

  unobserve() {}
  disconnect() {}
}

class DOMMatrixStub {
  m22 = 1
  constructor() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
globalThis.DOMMatrixReadOnly ??= DOMMatrixStub as unknown as typeof DOMMatrixReadOnly

Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get: () => 240 },
  offsetHeight: { configurable: true, get: () => 80 },
})

Object.defineProperty(SVGElement.prototype, 'getBBox', {
  configurable: true,
  value: () => ({ x: 0, y: 0, width: 40, height: 16 }),
})
