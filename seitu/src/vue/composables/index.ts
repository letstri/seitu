import { deepEqual } from 'fast-equals'
import type { MaybeRef, MaybeRefOrGetter, ShallowRef } from 'vue'
import {
  computed,
  getCurrentInstance,
  getCurrentScope,
  hasInjectionContext,
  inject,
  isRef,
  onMounted,
  onWatcherCleanup,
  shallowReadonly,
  shallowRef,
  ssrContextKey,
  unref,
  watch,
} from 'vue'

import type { Readable, Subscribable } from '../../core'
import { isSubscribable } from '../../internal/resolve-source'
import { subscribeSignal } from '../../internal/subscribe-signal'

type Source = Subscribable<any> & Readable<any>

// Replaced by bundlers (same check Vue's esm-bundler build relies on); module-scoped so no @types/node needed.
declare const process: { env: { NODE_ENV?: string } }

// try/catch: unbundled ESM has no `process`; treat it as production (no warning).
const isDev = (() => {
  try {
    return process.env.NODE_ENV !== 'production'
  } catch {
    return false
  }
})()

export interface UseSubscriptionOptions<
  S extends Source,
  R = S['~']['output'],
> {
  /**
   * Derive a slice; the ref updates only when the slice changes (per `isEqual`).
   * Pass a `ref`/`computed` holding the selector to swap it reactively.
   */
  selector?: MaybeRef<(value: S['~']['output']) => R>
  /** Read once at setup. Default: `deepEqual`. */
  isEqual?: (prev: R, next: R) => boolean
}

/**
 * Handles from `createDebouncedFn` / `createThrottledFn` are callable, so
 * `toValue` would *invoke* them. Only unwrap refs and getters.
 */
function resolveSource<S extends Source>(source: MaybeRefOrGetter<S>): S {
  if (isSubscribable(source)) return source as S
  return typeof source === 'function' ? (source as () => S)() : unref(source)
}

function isServer(): boolean {
  return (
    typeof window === 'undefined' ||
    (hasInjectionContext() && inject(ssrContextKey, null) != null)
  )
}

/** During hydration Vue assigns the existing DOM node to the vnode before setup. */
function isHydrating(): boolean {
  const instance = getCurrentInstance()
  return instance != null && !instance.isMounted && instance.vnode.el != null
}

/**
 * Subscribe to a reactive value. Pass a handle or a ref/getter that returns one;
 * a new handle from the ref/getter re-subscribes. Callable handles
 * (`createDebouncedFn`, `createThrottledFn`) are used as-is, never invoked.
 *
 * Sources with `getServer` (every `seitu/web` handle) use it during SSR and the
 * hydrating render, then switch to `get()` after mount. Plain client mounts read
 * `get()` immediately. Call inside a component setup, `effectScope()`, or a
 * Pinia setup store so the subscription is released with the scope.
 *
 * @example Inline subscription
 * ```vue
 * <script setup lang="ts">
 * import { createWebStorageValue } from 'seitu/web'
 * import { useSubscription } from 'seitu/vue'
 * import * as z from 'zod'
 *
 * const value = useSubscription(
 *   createWebStorageValue({ type: 'sessionStorage', key: 'test', defaultValue: 0, schema: z.number() }),
 * )
 * </script>
 *
 * <template>
 *   <div>{{ value }}</div>
 * </template>
 * ```
 *
 * @example Instance outside of the subscription
 * ```vue
 * <script setup lang="ts">
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/vue'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * const value = useSubscription(sessionStorage)
 * </script>
 *
 * <template>
 *   <div>{{ value.count }}</div>
 * </template>
 * ```
 *
 * @example With selector
 * ```vue
 * <script setup lang="ts">
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/vue'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * const count = useSubscription(sessionStorage, { selector: v => v.count })
 * </script>
 *
 * <template>
 *   <div>{{ count }}</div>
 * </template>
 * ```
 *
 * @example Reactive selector
 * ```vue
 * <script setup lang="ts">
 * import { computed, ref } from 'vue'
 * import { createStore } from 'seitu'
 * import { useSubscription } from 'seitu/vue'
 *
 * const store = createStore({ a: 1, b: 2 })
 * const key = ref<'a' | 'b'>('a')
 *
 * // `selector` may be a ref/computed holding the function; `isEqual` is read once.
 * const selector = computed(() => (state: { a: number, b: number }) => state[key.value])
 * const value = useSubscription(store, { selector })
 * </script>
 *
 * <template>
 *   <button @click="key = key === 'a' ? 'b' : 'a'">{{ value }}</button>
 * </template>
 * ```
 */
export function useSubscription<S extends Source, R = S['~']['output']>(
  source: MaybeRefOrGetter<S>,
  options?: UseSubscriptionOptions<S, R>
): Readonly<ShallowRef<R>> {
  const { selector, isEqual = deepEqual } = options ?? {}

  function select(value: S['~']['output']): R {
    const fn = unref(selector)
    return fn ? fn(value) : value
  }

  function getServerSnapshot(sub: S): R {
    return select(sub.getServer ? sub.getServer() : sub.get())
  }

  // SSR renders once: read the server value, never subscribe.
  if (isServer()) {
    return shallowReadonly(
      shallowRef(getServerSnapshot(resolveSource(source)))
    ) as Readonly<ShallowRef<R>>
  }

  if (isDev && !getCurrentScope()) {
    console.warn(
      '[seitu] useSubscription() was called outside of an effect scope, so its subscription is never released. ' +
        'Call it in a component setup, inside effectScope(), or in a Pinia setup store.'
    )
  }

  // Hydrating: render the server value first so the DOM matches, then switch to `get()` after mount.
  let hydrating = isHydrating()
  const sub = computed(() => resolveSource(source))
  const state = shallowRef() as ShallowRef<R>

  function sync() {
    const next = select(sub.value.get())
    if (!isEqual(state.value, next)) {
      state.value = next
    }
  }

  watch(
    sub,
    (current) => {
      state.value = hydrating
        ? getServerSnapshot(current)
        : select(current.get())
      onWatcherCleanup(subscribeSignal(current, sync))
    },
    { immediate: true }
  )

  if (isRef(selector)) {
    watch(selector, sync)
  }

  if (hydrating) {
    onMounted(() => {
      hydrating = false
      sync()
    })
  }

  return shallowReadonly(state) as Readonly<ShallowRef<R>>
}
