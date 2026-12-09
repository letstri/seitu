import { deepEqual } from 'fast-equals'
import type { Accessor } from 'solid-js'
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  sharedConfig,
  untrack,
} from 'solid-js'
import { isServer } from 'solid-js/web'

import type { Readable, Subscribable } from '../../core'
import { isSourceFactory } from '../../internal/resolve-source'
import { subscribeSignal } from '../../internal/subscribe-signal'

export interface UseSubscriptionOptions<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
> {
  selector?: (value: S['~']['output']) => R
  isEqual?: (prev: R, next: R) => boolean
}

/**
 * Subscribe to a reactive value. Pass a handle or a getter (reactive:
 * re-subscribes when it returns a different handle). Returns an
 * `Accessor<R>` (`value()`). Signals read inside `selector` re-run the
 * selector without re-subscribing.
 *
 * On the server and during hydration the first value comes from
 * `getServer()` (when present), then switches to `get()` after hydration.
 * The default `isEqual` is `deepEqual`, so `get()` must return a new
 * reference when the value changes (immutable snapshots).
 *
 * @example Inline subscription
 * ```tsx
 * import { createWebStorageValue } from 'seitu/web'
 * import { useSubscription } from 'seitu/solid'
 * import * as z from 'zod'
 *
 * function Counter() {
 *   const value = useSubscription(() => createWebStorageValue({
 *     type: 'sessionStorage',
 *     key: 'test',
 *     defaultValue: 0,
 *     schema: z.number(),
 *   }))
 *
 *   return <div>{value()}</div>
 * }
 * ```
 *
 * @example Instance outside of component
 * ```tsx
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/solid'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * function Counter() {
 *   const value = useSubscription(sessionStorage)
 *   return <div>{value().count}</div>
 * }
 * ```
 *
 * @example Subscription with selector
 * ```tsx
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/solid'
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
 * function Counter() {
 *   // Accessor updates only when count changes
 *   const count = useSubscription(sessionStorage, { selector: value => value.count })
 *
 *   return <div>{count()}</div>
 * }
 * ```
 *
 * @example Reactive source (re-subscribes when a signal changes)
 * ```tsx
 * import { createSignal } from 'solid-js'
 * import { createWebStorageValue } from 'seitu/web'
 * import { useSubscription } from 'seitu/solid'
 * import * as z from 'zod'
 *
 * function User() {
 *   const [userId, setUserId] = createSignal('user-1')
 *   const data = useSubscription(() => createWebStorageValue({
 *     type: 'localStorage',
 *     key: `user:${userId()}`,
 *     schema: z.object({ name: z.string() }),
 *     defaultValue: { name: '' },
 *   }))
 *
 *   return <div>{data().name}</div>
 * }
 * ```
 *
 * @example Ref example
 * ```tsx
 * import { createScrollState } from 'seitu/web'
 * import { useSubscription } from 'seitu/solid'
 *
 * function Page() {
 *   let ref: HTMLDivElement | undefined
 *   const state = useSubscription(() => createScrollState({ element: () => ref, direction: 'vertical' }))
 *
 *   return (
 *     <div ref={ref}>
 *       {String(state().top.reached)}
 *     </div>
 *   )
 * }
 * ```
 */
export function useSubscription<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
>(
  source: S | Accessor<S>,
  options?: UseSubscriptionOptions<S, R>
): Accessor<R> {
  const { selector, isEqual = deepEqual } = options ?? {}
  // Callable handles (`createDebouncedFn` / `createThrottledFn`) are functions
  // too; only call `source` when it is a getter, never a handle.
  const sub: Accessor<S> = isSourceFactory(source)
    ? createMemo(source)
    : () => source

  // On the server and while hydrating, start from `getServer()` so the first
  // client render matches the server HTML; the effect below switches to
  // `get()` once hydration is done. Plain client renders use `get()` directly.
  const initial = untrack(() => {
    const current = sub()
    return isServer || sharedConfig.context
      ? current.getServer
        ? current.getServer()
        : current.get()
      : current.get()
  })
  const [raw, setRaw] = createSignal<S['~']['output']>(initial, {
    equals: false,
  })

  // Only `sub()` is tracked here: reading the source and subscribing happen
  // untracked, so signals read by `get()` never tear down the subscription.
  createEffect(() => {
    const current = sub()
    untrack(() => {
      const update = () => setRaw(() => current.get())
      update()
      onCleanup(subscribeSignal(current, update))
    })
  })

  // The selector runs in its own memo: signals it reads re-select without
  // resubscribing, and `isEqual` keeps downstream updates to real changes.
  return createMemo<R>(
    () => {
      const value = raw()
      return selector ? selector(value) : (value as R)
    },
    undefined as R,
    { equals: isEqual }
  )
}
