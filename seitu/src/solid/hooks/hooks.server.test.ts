import { createRoot } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'

import { useSubscription } from './index'

// The test build always resolves Solid's client bundle, so flip `isServer` to
// exercise the server branch of `useSubscription`.
vi.mock('solid-js/web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('solid-js/web')>()),
  isServer: true,
}))

function createSource(value: number, server?: number) {
  return {
    get: () => value,
    ...(server === undefined ? {} : { getServer: () => server }),
    subscribe: () => () => {},
    '~': { notify: () => {}, output: null as unknown as number },
  }
}

describe('useSubscription on the server', () => {
  it('should read getServer() with the selector applied', () => {
    createRoot((dispose) => {
      const value = useSubscription(createSource(5, 2), {
        selector: (v) => v * 10,
      })
      expect(value()).toBe(20)
      dispose()
    })
  })

  it('should fall back to get() when getServer() is missing', () => {
    createRoot((dispose) => {
      const value = useSubscription(createSource(5))
      expect(value()).toBe(5)
      dispose()
    })
  })
})
