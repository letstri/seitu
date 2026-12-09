import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createMediaQuery } from './index'

interface MQL {
  matches: boolean
  media: string
  addEventListener: (event: string, cb: (event: Event) => void) => void
  removeEventListener: (event: string, cb: (event: Event) => void) => void
  dispatchEvent: (event: Event) => boolean
}

describe('createMediaQuery', () => {
  let mql: MQL
  let changeListener: ((event: Event) => void) | null

  beforeEach(() => {
    changeListener = null
    mql = {
      matches: true,
      media: '(min-width: 768px)',
      addEventListener: vi.fn((_event: string, cb: (event: Event) => void) => {
        changeListener = cb
      }),
      removeEventListener: vi.fn(
        (_event: string, _cb: (event: Event) => void) => {
          changeListener = null
        }
      ),
      dispatchEvent: vi.fn((event: Event) => {
        changeListener?.(event)
        return true
      }),
    }
    window.matchMedia = vi.fn().mockReturnValue(mql)
  })

  describe('get', () => {
    it('returns matchMedia().matches when window is defined', () => {
      const query = createMediaQuery({ query: '(min-width: 768px)' })
      expect(query.get()).toBe(true)

      mql.matches = false
      expect(query.get()).toBe(false)
    })

    it('returns defaultMatches when window is undefined (SSR)', () => {
      const originalWindow = globalThis.window
      vi.stubGlobal('window', undefined)

      try {
        const query = createMediaQuery({
          query: '(min-width: 768px)',
          defaultMatches: true,
        })
        expect(query.get()).toBe(true)
      } finally {
        vi.stubGlobal('window', originalWindow)
      }
    })

    it('returns false when window is undefined and defaultMatches is not set', () => {
      const originalWindow = globalThis.window
      vi.stubGlobal('window', undefined)

      try {
        const query = createMediaQuery({ query: '(min-width: 768px)' })
        expect(query.get()).toBe(false)
      } finally {
        vi.stubGlobal('window', originalWindow)
      }
    })
  })

  describe('subscribe', () => {
    it('calls callback when media query change fires and returns unsubscribe', () => {
      const query = createMediaQuery({ query: '(min-width: 768px)' })
      const callback = vi.fn()
      query.subscribe(callback)

      mql.dispatchEvent(new Event('change'))
      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenLastCalledWith(true)

      mql.matches = false
      mql.dispatchEvent(new Event('change'))

      expect(callback).toHaveBeenCalledTimes(2)
      expect(callback).toHaveBeenLastCalledWith(false)
    })

    it('stops calling callback after unsubscribe', () => {
      const query = createMediaQuery({ query: '(min-width: 768px)' })
      const callback = vi.fn()
      const unsubscribe = query.subscribe(callback)

      mql.dispatchEvent(new Event('change'))
      expect(callback).toHaveBeenCalledOnce()

      unsubscribe()
      mql.matches = false
      mql.dispatchEvent(new Event('change'))

      expect(callback).toHaveBeenCalledOnce()
    })

    it('passes the given query string to matchMedia', () => {
      const queryString = '(prefers-color-scheme: dark)'
      createMediaQuery({ query: queryString }).get()

      expect(window.matchMedia).toHaveBeenCalledWith(queryString)
    })
  })
})

describe('createMediaQuery typing and server snapshot', () => {
  it('accepts level 4 range syntax and spaced ratios at the type level', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })

    createMediaQuery({ query: '(width >= 768px)' })
    createMediaQuery({ query: '(768px <= width <= 1024px)' })
    createMediaQuery({ query: '(aspect-ratio: 16 / 9)' })
    createMediaQuery({ query: 'screen and (min-width: 768px), print' })
    // @ts-expect-error incomplete query is rejected
    createMediaQuery({ query: '(min-width: ' })
    const dynamic: string = '(min-width: 1px)'
    createMediaQuery({ query: dynamic })

    window.matchMedia = originalMatchMedia
  })

  it('uses defaultMatches as the server snapshot', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })

    const mq = createMediaQuery({
      query: '(min-width: 768px)',
      defaultMatches: true,
    })
    expect(mq.get()).toBe(true)
    expect(mq.getServer()).toBe(true)

    const mqDefault = createMediaQuery({ query: '(min-width: 768px)' })
    expect(mqDefault.getServer()).toBe(false)

    window.matchMedia = originalMatchMedia
  })
})

describe('createMediaQuery environments and lifecycle', () => {
  it('does not throw at creation when matchMedia is missing', () => {
    const originalMatchMedia = window.matchMedia
    // @ts-expect-error simulate jsdom, which has no matchMedia
    delete window.matchMedia

    try {
      const mq = createMediaQuery({
        query: '(min-width: 768px)',
        defaultMatches: true,
      })
      expect(mq.get()).toBe(true)
      const unsubscribe = mq.subscribe(() => {})
      expect(unsubscribe).not.toThrow()

      // Created lazily: once matchMedia exists, reads use it.
      window.matchMedia = vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })
      expect(mq.get()).toBe(false)
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('does not call matchMedia until the handle is read', () => {
    const matchMedia = vi.fn().mockReturnValue({ matches: true })
    const originalMatchMedia = window.matchMedia
    window.matchMedia = matchMedia

    try {
      const mq = createMediaQuery({ query: '(min-width: 768px)' })
      expect(matchMedia).not.toHaveBeenCalled()
      mq.get()
      mq.get()
      expect(matchMedia).toHaveBeenCalledOnce()
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('falls back to addListener/removeListener (Safari < 14)', () => {
    let listener: (() => void) | undefined
    const mql = {
      matches: false,
      addListener: vi.fn((cb: () => void) => {
        listener = cb
      }),
      removeListener: vi.fn(),
    }
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue(mql)

    try {
      const mq = createMediaQuery({ query: '(min-width: 768px)' })
      const callback = vi.fn()
      const unsubscribe = mq.subscribe(callback)
      expect(mql.addListener).toHaveBeenCalledOnce()

      mql.matches = true
      listener?.()
      expect(callback).toHaveBeenCalledWith(true)

      unsubscribe()
      expect(mql.removeListener).toHaveBeenCalledWith(listener)
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('removes the same listener it added and re-subscribes', () => {
    const mql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue(mql)

    try {
      const mq = createMediaQuery({ query: '(min-width: 768px)' })
      mq.subscribe(() => {})()
      expect(mql.removeEventListener).toHaveBeenCalledWith(
        'change',
        mql.addEventListener.mock.calls[0][1]
      )

      const callback = vi.fn()
      const unsubscribe = mq.subscribe(callback)
      expect(mql.addEventListener).toHaveBeenCalledTimes(2)
      mql.matches = true
      mql.addEventListener.mock.calls[1][1]()
      expect(callback).toHaveBeenCalledWith(true)

      unsubscribe()
      expect(mql.removeEventListener).toHaveBeenLastCalledWith(
        'change',
        mql.addEventListener.mock.calls[1][1]
      )
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
