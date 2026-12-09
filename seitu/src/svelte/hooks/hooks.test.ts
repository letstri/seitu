import { get } from 'svelte/store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod'

import { createDebouncedFn } from '../../core/debounced-fn'
import { createStore } from '../../core/store'
import {
  createReadableSubscription,
  createSubscription,
} from '../../core/subscription'
import { createThrottledFn } from '../../core/throttled-fn'
import { createWebStorage } from '../../web/web-storage'
import { createWebStorageValue } from '../../web/web-storage-value'
import { useSubscription } from './index'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.sessionStorage.clear()
})

const TEST_KEY = 'seitu-svelte-hooks-test-key'

describe('useSubscription no selector', () => {
  it('should return the initial value', () => {
    const store = createStore(1)
    const value = useSubscription(store)
    expect(get(value)).toBe(1)
  })

  it('should accept a factory function', () => {
    const value = useSubscription(() => createStore(5))
    expect(get(value)).toBe(5)
  })

  it('should emit updates to subscribers when the source changes', () => {
    const store = createStore(0)
    const value = useSubscription(store)

    const seen: number[] = []
    const unsubscribe = value.subscribe((v) => seen.push(v))
    expect(seen).toEqual([0])

    store.set(42)
    expect(get(value)).toBe(42)
    expect(seen).toEqual([0, 42])

    unsubscribe()
  })

  it('should reflect createWebStorageValue updates', () => {
    const storage = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: TEST_KEY,
      defaultValue: 0,
    })
    const value = useSubscription(storage)

    const seen: number[] = []
    const unsubscribe = value.subscribe((v) => seen.push(v))
    expect(seen).toEqual([0])

    storage.set(7)
    expect(get(value)).toBe(7)
    expect(seen).toEqual([0, 7])

    unsubscribe()
  })
})

describe('useSubscription with selector', () => {
  it('should derive a subset of the value and skip unrelated changes', () => {
    const storage = createWebStorage({
      type: 'sessionStorage',
      schemas: { count: z.number(), name: z.string() },
      defaultValues: { count: 0, name: '' },
    })
    const count = useSubscription(storage, { selector: (v) => v.count })

    const seen: number[] = []
    const unsubscribe = count.subscribe((v) => seen.push(v))
    expect(seen).toEqual([0])

    storage.set({ count: 5, name: 'a' })
    expect(get(count)).toBe(5)
    expect(seen).toEqual([0, 5])

    storage.set({ count: 5, name: 'b' })
    expect(seen).toEqual([0, 5])

    unsubscribe()
  })
})

describe('useSubscription with custom isEqual', () => {
  it('should use the custom comparator instead of deepEqual', () => {
    const storage = createWebStorage({
      type: 'sessionStorage',
      schemas: { count: z.number(), name: z.string() },
      defaultValues: { count: 0, name: '' },
    })
    const value = useSubscription(storage, {
      isEqual: (a, b) => a.count === b.count,
    })

    const seen: { count: number; name: string }[] = []
    const unsubscribe = value.subscribe((v) => seen.push(v))
    expect(seen).toHaveLength(1)

    storage.set({ count: 0, name: 'changed' })
    expect(seen).toHaveLength(1)

    storage.set({ count: 1, name: 'changed' })
    expect(seen).toHaveLength(2)

    unsubscribe()
  })
})

describe('useSubscription cleanup', () => {
  it('should subscribe lazily and unsubscribe when the last subscriber leaves', () => {
    const unsubscribe = vi.fn()
    const subscribe = vi.fn(() => unsubscribe)
    const sub = {
      get: () => 1,
      subscribe,
      '~': { notify: () => {}, output: null as unknown as number },
    }

    const value = useSubscription(sub)
    expect(subscribe).not.toHaveBeenCalled()

    const dispose = value.subscribe(() => {})
    expect(subscribe).toHaveBeenCalledOnce()
    expect(unsubscribe).not.toHaveBeenCalled()

    dispose()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})

describe('useSubscription value retention across stop/start', () => {
  it('should not keep a stale value when the source reverts to its initial value', () => {
    const store = createStore(0)
    const value = useSubscription(store)

    store.set(5)
    expect(get(value)).toBe(5)

    store.set(0)
    expect(get(value)).toBe(0)
  })

  it('should resync after change, unsubscribe, revert, resubscribe', () => {
    const store = createStore(0)
    const value = useSubscription(store)

    const seen: number[] = []
    const unsubscribe = value.subscribe((v) => seen.push(v))
    store.set(5)
    unsubscribe()
    expect(seen).toEqual([0, 5])

    store.set(0)

    const seenAgain: number[] = []
    const unsubscribeAgain = value.subscribe((v) => seenAgain.push(v))
    expect(seenAgain).toEqual([0])

    store.set(3)
    expect(seenAgain).toEqual([0, 3])
    unsubscribeAgain()
  })

  it('should stay in sync across repeated get() calls', () => {
    const store = createStore(0)
    const value = useSubscription(store)

    for (const next of [1, 0, 1, 1, 0, 2, 0]) {
      store.set(next)
      expect(get(value)).toBe(next)
      expect(get(value)).toBe(next)
    }
  })

  it('should resync when a selector result returns to its initial value', () => {
    const store = createStore({ count: 0, name: '' })
    const count = useSubscription(store, { selector: (v) => v.count })

    store.set({ count: 5, name: 'a' })
    expect(get(count)).toBe(5)

    store.set({ count: 0, name: 'b' })
    expect(get(count)).toBe(0)
  })
})

describe('useSubscription callable handles', () => {
  it('should treat a createDebouncedFn handle as a handle, not a factory', () => {
    vi.useFakeTimers()
    const fn = vi.fn((n: number) => n * 2)
    const debounced = createDebouncedFn(fn, 100)
    const value = useSubscription(debounced)

    expect(fn).not.toHaveBeenCalled()
    expect(get(value)).toBeUndefined()

    const seen: (number | undefined)[] = []
    const unsubscribe = value.subscribe((v) => seen.push(v))
    debounced(4)
    vi.advanceTimersByTime(100)

    expect(fn).toHaveBeenCalledOnce()
    expect(seen).toEqual([undefined, 8])
    unsubscribe()
  })

  it('should treat a createThrottledFn handle as a handle, not a factory', () => {
    vi.useFakeTimers()
    const fn = vi.fn((n: number) => n + 1)
    const throttled = createThrottledFn(fn, 100)
    const value = useSubscription(throttled)

    expect(fn).not.toHaveBeenCalled()
    expect(get(value)).toBeUndefined()

    throttled(1)
    expect(get(value)).toBe(2)
    vi.advanceTimersByTime(100)
  })

  it('should still call a factory that returns a callable handle', () => {
    const fn = vi.fn((n: number) => n)
    const value = useSubscription(() => createDebouncedFn(fn, 100))
    expect(get(value)).toBeUndefined()
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('useSubscription on the server', () => {
  it('should render getServer() and never subscribe', () => {
    vi.stubGlobal('window', undefined)
    const subscribe = vi.fn(() => () => {})
    const sub = {
      get: () => 'client',
      getServer: () => 'server',
      subscribe,
      '~': { notify: () => {}, output: null as unknown as string },
    }

    const value = useSubscription(sub)
    expect(get(value)).toBe('server')
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('should apply the selector to getServer()', () => {
    vi.stubGlobal('window', undefined)
    const sub = {
      get: () => ({ n: 1 }),
      getServer: () => ({ n: 2 }),
      subscribe: () => () => {},
      '~': { notify: () => {}, output: null as unknown as { n: number } },
    }

    expect(get(useSubscription(sub, { selector: (v) => v.n }))).toBe(2)
  })

  it('should fall back to get() without getServer', () => {
    vi.stubGlobal('window', undefined)
    expect(get(useSubscription(createStore(7)))).toBe(7)
  })
})

describe('useSubscription on the client', () => {
  it('should start from get(), not getServer()', () => {
    const sub = {
      get: () => 'client',
      getServer: () => 'server',
      subscribe: () => () => {},
      '~': { notify: () => {}, output: null as unknown as string },
    }

    const seen: string[] = []
    const unsubscribe = useSubscription(sub).subscribe((v) => seen.push(v))
    expect(seen).toEqual(['client'])
    unsubscribe()
  })
})

describe('useSubscription reads', () => {
  it('reads get() once per change', () => {
    const { subscribe, notify } = createSubscription()
    let current = 0
    const get = vi.fn(() => current)
    const source = createReadableSubscription(get, subscribe, notify)
    const readable = useSubscription(source)
    const values: number[] = []
    const unsubscribe = readable.subscribe((v) => values.push(v))
    get.mockClear()

    current = 1
    notify()
    expect(values.at(-1)).toBe(1)
    expect(get).toHaveBeenCalledOnce()
    unsubscribe()
  })
})
