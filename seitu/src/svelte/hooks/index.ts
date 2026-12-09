import { deepEqual } from 'fast-equals'
import type { Readable as SvelteReadable } from 'svelte/store'
import { readable } from 'svelte/store'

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
 * Subscribe to a reactive value from a Svelte component. Pass a handle or a
 * factory (run once). Returns a `svelte/store` `Readable` (`$value`); it
 * attaches on first subscriber and detaches on last. Callable handles
 * (`createDebouncedFn`, `createThrottledFn`) are treated as handles, not
 * factories.
 *
 * On the server it renders `getServer()` (falling back to `get()`) and never
 * subscribes. On the client it always starts from `get()`: Svelte has no public
 * hydration flag. Svelte 5 hydration repairs text, most attributes (`class`,
 * `href`, `data-*`, ...) and `{#if}` branches that differ from the server HTML,
 * but keeps the server value for `<img src>`/`srcset` and `{@html}` until the
 * value next changes. For those, render the server value until `onMount` runs
 * (see the example below).
 *
 * The result is a store, not a rune. In `.svelte.ts`/`.svelte.js` modules or
 * `$derived`, wrap it with `fromStore()` from `svelte/store` and read
 * `.current`.
 *
 * @example Inline subscription
 * ```svelte
 * <script lang="ts">
 *   import { createWebStorageValue } from 'seitu/web'
 *   import { useSubscription } from 'seitu/svelte'
 *   import * as z from 'zod'
 *
 *   const value = useSubscription(() => createWebStorageValue({
 *     type: 'sessionStorage',
 *     key: 'test',
 *     defaultValue: 0,
 *     schema: z.number(),
 *   }))
 * </script>
 *
 * <div>{$value}</div>
 * ```
 *
 * @example Instance outside of component
 * ```svelte
 * <script lang="ts">
 *   import { createWebStorage } from 'seitu/web'
 *   import { useSubscription } from 'seitu/svelte'
 *   import * as z from 'zod'
 *
 *   const sessionStorage = createWebStorage({
 *     type: 'sessionStorage',
 *     schemas: { count: z.number(), name: z.string() },
 *     defaultValues: { count: 0, name: '' },
 *   })
 *
 *   const value = useSubscription(sessionStorage)
 * </script>
 *
 * <div>{$value.count}</div>
 * ```
 *
 * @example With selector
 * ```svelte
 * <script lang="ts">
 *   import { createWebStorage } from 'seitu/web'
 *   import { useSubscription } from 'seitu/svelte'
 *   import * as z from 'zod'
 *
 *   const sessionStorage = createWebStorage({
 *     type: 'sessionStorage',
 *     schemas: { count: z.number(), name: z.string() },
 *     defaultValues: { count: 0, name: '' },
 *   })
 *
 *   // Updates only when `count` changes
 *   const count = useSubscription(sessionStorage, { selector: v => v.count })
 * </script>
 *
 * <div>{$count}</div>
 * ```
 *
 * @example In a rune module (.svelte.ts)
 * ```ts
 * import { createStore } from 'seitu'
 * import { useSubscription } from 'seitu/svelte'
 * import { fromStore } from 'svelte/store'
 *
 * const count = createStore(0)
 * const value = fromStore(useSubscription(count))
 *
 * export const doubled = {
 *   get current() {
 *     return value.current * 2
 *   },
 * }
 * ```
 *
 * @example Hydration-safe image src
 * ```svelte
 * <script lang="ts">
 *   import { onMount } from 'svelte'
 *   import { createWebStorageValue } from 'seitu/web'
 *   import { useSubscription } from 'seitu/svelte'
 *   import * as z from 'zod'
 *
 *   const avatar = createWebStorageValue({
 *     type: 'localStorage',
 *     key: 'avatar',
 *     defaultValue: '/default.png',
 *     schema: z.string(),
 *   })
 *   const value = useSubscription(avatar)
 *
 *   // Svelte keeps the server `src` during hydration; switch after mount.
 *   let mounted = $state(false)
 *   onMount(() => {
 *     mounted = true
 *   })
 * </script>
 *
 * <img alt="" src={mounted ? $value : avatar.getServer()} />
 * ```
 */
export function useSubscription<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
>(
  source: S | (() => S),
  options?: UseSubscriptionOptions<S, R>
): SvelteReadable<R> {
  const { selector, isEqual = deepEqual } = options ?? {}
  const sub = isSourceFactory(source) ? source() : source

  function select(value: S['~']['output']): R {
    return selector ? selector(value) : value
  }

  // Server render: one static value from `getServer()`; never subscribe.
  if (typeof window === 'undefined') {
    return readable(select(sub.getServer ? sub.getServer() : sub.get()))
  }

  // Last value handed to Svelte. Svelte's `readable` keeps its value across
  // stop/start, so this must outlive a single start too.
  let current = select(sub.get())

  return readable(current, (set) => {
    function refresh(): void {
      const next = select(sub.get())
      if (!isEqual(current, next)) {
        current = next
        set(next)
      }
    }

    // Re-read: the source may have changed while nobody was subscribed.
    refresh()

    return subscribeSignal(sub, refresh)
  })
}
