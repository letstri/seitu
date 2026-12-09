import { deepEqual } from 'fast-equals'
import * as React from 'react'

import type { Readable, Subscribable } from '../../core'
import { isSourceFactory } from '../../internal/resolve-source'
import { subscribeSignal } from '../../internal/subscribe-signal'

export interface UseSubscriptionOptions<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
> {
  /** Derive a slice; the component re-renders only when the slice changes. */
  selector?: (value: S['~']['output']) => R
  /**
   * Rebuild a factory source when these change. Keep the array length
   * constant across renders, like any React dependency list.
   */
  deps?: React.DependencyList
  /** Compares the previous and next selection. Defaults to `deepEqual`. */
  isEqual?: (prev: R, next: R) => boolean
}

/**
 * Subscribe to a reactive value. Pass a handle or a factory (run once; recreated
 * when `deps` change). Callable handles such as `createDebouncedFn` and
 * `createThrottledFn` are handles, not factories. Keep `deps` the same length
 * on every render.
 *
 * Sources with `getServer` (every `seitu/web` handle) use it for SSR and
 * hydration; others use `get()`. `get()` must return the same reference until
 * the value changes, and a new one when it does: a source that mutates its
 * value in place and calls `notify()` won't re-render. A stable `selector`
 * runs only when `get()` returns a new reference; an inline one also runs once
 * per render. `isEqual` (default `deepEqual`) keeps the previous selection when
 * the next one is equal.
 * Factories run during render (twice under StrictMode); keep them cheap and
 * create long-lived resources at module scope.
 *
 * @example Inline subscription
 * ```tsx twoslash title="/app/page.tsx"
 * 'use client'
 *
 * import { createWebStorageValue } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 * import * as z from 'zod'
 *
 * export default function Page() {
 *   const value = useSubscription(() => createWebStorageValue({
 *     type: 'sessionStorage',
 *     key: 'test',
 *     defaultValue: 0,
 *     schema: z.number(),
 *   }))
 *
 *   return <div>{value}</div>
 * }
 * ```
 *
 * @example Instance outside of component
 * ```tsx twoslash title="/app/page.tsx"
 * 'use client'
 *
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * export default function Page() {
 *   const value = useSubscription(sessionStorage)
 *   return <div>{value.count}</div>
 * }
 * ```
 *
 * @example Subscription with selector
 * ```tsx twoslash title="/app/page.tsx"
 * 'use client'
 *
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: {
 *     count: z.number(),
 *     name: z.string(),
 *   },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * export default function Page() {
 *   // Re-renders only when count changes
 *   const count = useSubscription(sessionStorage, { selector: value => value.count })
 *
 *   return <div>{count}</div>
 * }
 * ```
 *
 * @example Element from a callback ref
 * ```tsx twoslash title="/app/page.tsx"
 * 'use client'
 *
 * import * as React from 'react'
 * import { createScrollState } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 *
 * export default function Page() {
 *   // A callback ref plus `deps` rebuilds on remount; `() => ref.current` binds once.
 *   const [el, setEl] = React.useState<HTMLDivElement | null>(null)
 *   const state = useSubscription(
 *     () => createScrollState({ element: el, direction: 'vertical' }),
 *     { deps: [el] }
 *   )
 *
 *   return (
 *     <div ref={setEl}>
 *       {String(state.top.reached)}
 *     </div>
 *   )
 * }
 * ```
 */
export function useSubscription<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
>(source: S | (() => S), options?: UseSubscriptionOptions<S, R>): R {
  const { selector, deps = [], isEqual = deepEqual } = options ?? {}
  const isFactory = isSourceFactory(source)

  const subscription = React.useMemo(
    () => (isFactory ? source() : source),
    [isFactory ? undefined : source, ...deps]
  )

  // Last committed selection. Written only in an effect, so a render that never
  // commits (e.g. a suspended transition) can't leak into the live tree.
  const committed = React.useRef<{ value: R } | null>(null)

  // Bound to this render's source, selector and isEqual. React keeps calling the
  // committed closure until a new one commits, so an abandoned render never
  // changes what the mounted tree reads. Inline selectors only cost one
  // selector call per render; `subscribe` below doesn't depend on them.
  const [getSnapshot, getServerSnapshot] = React.useMemo(() => {
    // Per-closure caches: an abandoned render's closure is simply dropped.
    const cache: {
      client?: { raw: unknown; value: R }
      server?: { value: R }
    } = {}
    const select = (raw: S['~']['output']): R =>
      selector ? selector(raw) : (raw as R)

    const getSnapshot = (): R => {
      const raw = subscription.get()
      // Same source reference → same result (also covers React's dev
      // double-invoke of getSnapshot).
      if (cache.client && Object.is(cache.client.raw, raw)) {
        return cache.client.value
      }
      const next = select(raw)
      const prev = cache.client ?? committed.current
      const value = prev && isEqual(prev.value, next) ? prev.value : next
      cache.client = { raw, value }
      return value
    }

    // Cached so SSR and hydration share one reference.
    const getServerSnapshot = (): R => {
      const serverGet = subscription.getServer
      if (!serverGet) {
        return getSnapshot()
      }
      cache.server ??= { value: select(serverGet()) }
      return cache.server.value
    }

    return [getSnapshot, getServerSnapshot] as const
  }, [subscription, selector, isEqual])

  const subscribe = React.useCallback(
    (onStoreChange: () => void) => subscribeSignal(subscription, onStoreChange),
    [subscription]
  )

  const value = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  )

  React.useEffect(() => {
    committed.current = { value }
  }, [value])

  return value
}
