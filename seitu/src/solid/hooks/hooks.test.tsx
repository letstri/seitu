/** @jsxImportSource solid-js */
import { cleanup, render, renderHook, waitFor } from '@solidjs/testing-library'
import { createEffect, createMemo, createSignal } from 'solid-js'
import { getNextElement, hydrate, insert, template } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod'

import { createDebouncedFn } from '../../core/debounced-fn'
import { createStore } from '../../core/store'
import {
  createReadableSubscription,
  createSubscription,
} from '../../core/subscription'
import { createThrottledFn } from '../../core/throttled-fn'
import { createMediaQuery } from '../../web/media-query'
/** @jsxImportSource solid-js */
import type { WebStorage } from '../../web/web-storage'
import { createWebStorage } from '../../web/web-storage'
import type { WebStorageValue } from '../../web/web-storage-value'
import { createWebStorageValue } from '../../web/web-storage-value'
import { useSubscription } from './index'
import '@testing-library/jest-dom/vitest'

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
})

const TEST_KEY = 'seitu-solid-hooks-test-key'

function TestComponent(props: { storage: WebStorageValue<number> }) {
  const value = useSubscription(() => props.storage)
  return <span data-testid="subscription-value">{value()}</span>
}

function TestComponentWithSelector(props: {
  storage: WebStorage<{ count: number }>
}) {
  const value = useSubscription(() => props.storage, {
    selector: (value) => value.count,
  })
  return <span data-testid="subscription-value">{value()}</span>
}

describe('useSubscription no selector', () => {
  it('should return the value', () => {
    const subscription = {
      get: () => 1,
      subscribe: () => () => {},
      '~': {
        notify: () => {},
        output: null as unknown as number,
      },
    }
    const { result } = renderHook(() => useSubscription(() => subscription))
    expect(result()).toBe(1)
  })

  it('should update when session storage value changes', async () => {
    const storage = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: TEST_KEY,
      defaultValue: 0,
    })

    const { getByTestId } = render(() => <TestComponent storage={storage} />)
    expect(getByTestId('subscription-value')).toHaveTextContent('0')

    storage.set(42)
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('42')
    )
  })
})

describe('useSubscription with selector', () => {
  it('should update when selector value changes', async () => {
    const storage = createWebStorage({
      type: 'sessionStorage',
      schemas: { count: z.number() },
      defaultValues: { count: 0 },
    })

    const { getByTestId } = render(() => (
      <TestComponentWithSelector storage={storage} />
    ))
    expect(getByTestId('subscription-value')).toHaveTextContent('0')

    storage.set({ count: 42 })
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('42')
    )
  })

  it('should not update when value is the same', async () => {
    const storage = createWebStorage({
      type: 'sessionStorage',
      schemas: { count: z.number(), name: z.string() },
      defaultValues: { count: 0, name: '' },
    })
    let runs = 0

    function TestWithRunCount() {
      const value = useSubscription(storage, {
        selector: (value) => value.count,
      })
      createEffect(() => {
        value()
        runs++
      })
      return <span data-testid="subscription-value">{value()}</span>
    }

    const { getByTestId } = render(() => <TestWithRunCount />)
    expect(getByTestId('subscription-value')).toHaveTextContent('0')
    expect(runs).toBe(1)

    storage.set({ count: 1, name: 'test' })
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('1')
    )
    expect(runs).toBe(2)

    storage.set({ count: 1, name: 'new test' })
    await Promise.resolve()
    expect(getByTestId('subscription-value')).toHaveTextContent('1')
    expect(runs).toBe(2)
  })
})

describe('useSubscription with direct object', () => {
  it('should accept a stable subscription object', () => {
    const storage = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: TEST_KEY,
      defaultValue: 0,
    })

    const { result } = renderHook(() => useSubscription(storage))
    expect(result()).toBe(0)
  })
})

describe('useSubscription with custom isEqual', () => {
  it('should use custom comparator instead of deepEqual', async () => {
    const storage = createWebStorage({
      type: 'sessionStorage',
      schemas: { count: z.number(), name: z.string() },
      defaultValues: { count: 0, name: '' },
    })
    let runs = 0

    function TestCustomIsEqual() {
      const value = useSubscription(storage, {
        isEqual: (a, b) => a.count === b.count,
      })
      createEffect(() => {
        value()
        runs++
      })
      return <span data-testid="subscription-value">{value().name}</span>
    }

    const { getByTestId } = render(() => <TestCustomIsEqual />)
    expect(runs).toBe(1)
    expect(getByTestId('subscription-value')).toHaveTextContent('')

    storage.set({ count: 0, name: 'changed' })
    await Promise.resolve()
    expect(runs).toBe(1)
    expect(getByTestId('subscription-value')).toHaveTextContent('')

    storage.set({ count: 1, name: 'changed' })
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('changed')
    )
    expect(runs).toBe(2)
  })

  it('should use Object.is when passed as comparator', async () => {
    const storage = createWebStorage({
      type: 'sessionStorage',
      schemas: { count: z.number() },
      defaultValues: { count: 0 },
    })
    let runs = 0

    function TestObjectIs() {
      const value = useSubscription(storage, {
        selector: (v) => v.count,
        isEqual: Object.is,
      })
      createEffect(() => {
        value()
        runs++
      })
      return <span data-testid="subscription-value">{value()}</span>
    }

    render(() => <TestObjectIs />)
    expect(runs).toBe(1)

    storage.set({ count: 1 })
    await waitFor(() => expect(runs).toBe(2))

    storage.set({ count: 1 })
    await Promise.resolve()
    expect(runs).toBe(2)
  })
})

describe('useSubscription with reactive source', () => {
  it('should pick up a new subscription when the accessor returns a new source', async () => {
    const storageA = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: `${TEST_KEY}-a`,
      defaultValue: 1,
    })
    const storageB = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: `${TEST_KEY}-b`,
      defaultValue: 2,
    })

    const [current, setCurrent] =
      createSignal<WebStorageValue<number>>(storageA)

    function TestReactiveSource() {
      const value = useSubscription(() => current())
      return <span data-testid="subscription-value">{value()}</span>
    }

    const { getByTestId } = render(() => <TestReactiveSource />)
    expect(getByTestId('subscription-value')).toHaveTextContent('1')

    setCurrent(storageB)
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('2')
    )

    storageB.set(20)
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('20')
    )
  })

  it('should not react to the old source after switching', async () => {
    const storageA = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: `${TEST_KEY}-a`,
      defaultValue: 0,
    })
    const storageB = createWebStorageValue({
      type: 'sessionStorage',
      schema: z.number(),
      key: `${TEST_KEY}-b`,
      defaultValue: 10,
    })

    const [current, setCurrent] =
      createSignal<WebStorageValue<number>>(storageA)
    let runs = 0

    function TestReactiveSource() {
      const value = useSubscription(() => current())
      createEffect(() => {
        value()
        runs++
      })
      return <span data-testid="subscription-value">{value()}</span>
    }

    const { getByTestId } = render(() => <TestReactiveSource />)
    expect(getByTestId('subscription-value')).toHaveTextContent('0')

    setCurrent(storageB)
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('10')
    )
    const runsAfterSwitch = runs

    storageA.set(99)
    await Promise.resolve()
    expect(runs).toBe(runsAfterSwitch)
  })
})

describe('useSubscription with createStore', () => {
  it('should work with a basic store', async () => {
    const store = createStore(0)

    function TestStore() {
      const value = useSubscription(store)
      return <span data-testid="subscription-value">{value()}</span>
    }

    const { getByTestId } = render(() => <TestStore />)
    expect(getByTestId('subscription-value')).toHaveTextContent('0')

    store.set(10)
    await waitFor(() =>
      expect(getByTestId('subscription-value')).toHaveTextContent('10')
    )
  })
})

describe('useSubscription cleanup', () => {
  it('should unsubscribe on unmount', () => {
    const unsubscribe = vi.fn()
    const subscribe = vi.fn(() => unsubscribe)
    const sub = {
      get: () => 1,
      subscribe,
      '~': { notify: () => {}, output: null as unknown as number },
    }

    const { cleanup: dispose } = renderHook(() => useSubscription(() => sub))
    expect(subscribe).toHaveBeenCalledOnce()
    expect(unsubscribe).not.toHaveBeenCalled()

    dispose()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})

describe('createMediaQuery', () => {
  it('should return the matches value for light and dark', async () => {
    const originalMatchMedia = window.matchMedia
    let listener: ((event: Event) => void) | null = null as
      | ((event: Event) => void)
      | null

    const mql = {
      matches: true,
      media: '(prefers-color-scheme: dark)',
      addEventListener: vi.fn((_event: string, cb: (event: Event) => void) => {
        listener = cb
      }),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn((event: Event) => {
        listener?.(event)
        return true
      }),
    }

    window.matchMedia = vi.fn().mockReturnValue(mql)

    const { result } = renderHook(() =>
      useSubscription(() =>
        createMediaQuery({ query: '(prefers-color-scheme: dark)' })
      )
    )
    expect(result()).toBe(true)

    mql.matches = false
    listener?.(new Event('change'))
    await waitFor(() => expect(result()).toBe(false))

    window.matchMedia = originalMatchMedia
  })
})

function createTestSource<T>(initial: T, server?: T) {
  let value = initial
  const listeners = new Set<(value: T) => any>()
  const notify = () => {
    for (const cb of listeners) cb(value)
  }
  const subscribe = vi.fn((cb: (value: T) => any) => {
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
    }
  })
  return {
    get: () => value,
    ...(server === undefined ? {} : { getServer: () => server }),
    subscribe,
    set(next: T) {
      value = next
      notify()
    },
    '~': { notify, output: null as unknown as T },
  }
}

describe('useSubscription with callable handles', () => {
  it('should treat a debounced fn handle as a source, not a getter', async () => {
    vi.useFakeTimers()
    try {
      const inner = vi.fn((x: number) => x * 2)
      const debounced = createDebouncedFn(inner, 50)

      const { result } = renderHook(() => useSubscription(debounced))
      expect(inner).not.toHaveBeenCalled()
      expect(result()).toBeUndefined()

      debounced(21)
      vi.advanceTimersByTime(50)
      expect(inner).toHaveBeenCalledOnce()
      expect(result()).toBe(42)
    } finally {
      vi.useRealTimers()
    }
  })

  it('should treat a throttled fn handle as a source, not a getter', () => {
    const inner = vi.fn((x: number) => x + 1)
    const throttled = createThrottledFn(inner, 50)

    const { result } = renderHook(() =>
      useSubscription(throttled, { selector: (v) => v ?? -1 })
    )
    expect(inner).not.toHaveBeenCalled()
    expect(result()).toBe(-1)

    throttled(1)
    expect(result()).toBe(2)
  })

  it('should accept a getter returning a callable handle', () => {
    const inner = vi.fn((x: number) => x)
    const debounced = createDebouncedFn(inner, 0)

    const { result } = renderHook(() => useSubscription(() => debounced))
    expect(inner).not.toHaveBeenCalled()
    expect(result()).toBeUndefined()

    debounced.flush()
    expect(inner).not.toHaveBeenCalled()
  })
})

describe('useSubscription subscription stability', () => {
  it('should re-select without re-subscribing when a selector signal changes', () => {
    const source = createTestSource(2)
    const [factor, setFactor] = createSignal(10)

    const { result } = renderHook(() =>
      useSubscription(source, { selector: (v) => v * factor() })
    )
    expect(result()).toBe(20)
    expect(source.subscribe).toHaveBeenCalledOnce()

    setFactor(100)
    expect(result()).toBe(200)
    setFactor(1000)
    expect(result()).toBe(2000)
    expect(source.subscribe).toHaveBeenCalledOnce()

    source.set(3)
    expect(result()).toBe(3000)
    expect(source.subscribe).toHaveBeenCalledOnce()
  })

  it('should not re-subscribe when a getter memo returns the same handle', () => {
    const source = createTestSource(1)
    const [tick, setTick] = createSignal(0)

    const { result } = renderHook(() => {
      const handle = createMemo(() => {
        tick()
        return source
      })
      return useSubscription(() => handle())
    })
    expect(result()).toBe(1)

    setTick(1)
    setTick(2)
    expect(source.subscribe).toHaveBeenCalledOnce()

    source.set(5)
    expect(result()).toBe(5)
  })

  it('should not re-subscribe when a getter reads a signal but returns the same handle', () => {
    const source = createTestSource(1)
    const [tick, setTick] = createSignal(0)

    renderHook(() =>
      useSubscription(() => {
        tick()
        return source
      })
    )
    setTick(1)
    setTick(2)
    expect(source.subscribe).toHaveBeenCalledOnce()
  })
})

describe('useSubscription SSR / hydration', () => {
  it('should start from get(), not getServer(), on a plain client render', () => {
    const source = createTestSource(5, 0)
    const seen: number[] = []

    renderHook(() => {
      const value = useSubscription(source)
      createEffect(() => seen.push(value()))
      return value
    })
    expect(seen).toEqual([5])
  })

  it('should hydrate from getServer() and then switch to get()', async () => {
    const source = createTestSource(5, 0)
    const renderedWith: number[] = []
    const tmpl = template('<span id=v>')

    // Hand-written equivalent of `<span id="v">{v()}</span>` compiled with
    // `hydratable: true` (the test build compiles JSX without hydration).
    function App() {
      const v = useSubscription(source)
      renderedWith.push(v())
      const el = getNextElement(tmpl)
      insert(el, v)
      return el
    }

    const container = document.createElement('div')
    // What `renderToString` emits for <App /> when getServer() returns 0.
    container.innerHTML = '<span data-hk="0" id="v">0</span>'
    document.body.append(container)
    const g = globalThis as { _$HY?: unknown }
    g._$HY = { events: [], completed: new WeakSet(), r: {}, fe() {} }

    const dispose = hydrate(() => App(), container)
    try {
      // Hydration render matched the server HTML...
      expect(renderedWith).toEqual([0])
      // ...then the client value replaces it (previously stuck at '0').
      await waitFor(() =>
        expect(container.querySelector('#v')).toHaveTextContent('5')
      )

      source.set(7)
      expect(container.querySelector('#v')).toHaveTextContent('7')
    } finally {
      dispose()
      container.remove()
      delete g._$HY
    }
  })
})

describe('useSubscription reads', () => {
  it('reads get() once per change', () => {
    const { subscribe, notify } = createSubscription()
    let current = 0
    const get = vi.fn(() => current)
    const source = createReadableSubscription(get, subscribe, notify)
    const { result, cleanup: dispose } = renderHook(() =>
      useSubscription(source)
    )
    get.mockClear()

    current = 1
    notify()
    expect(result()).toBe(1)
    expect(get).toHaveBeenCalledOnce()
    dispose()
  })
})
