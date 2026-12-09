export interface SubscribeOptions {
  /** Call the callback immediately with the current value. */
  immediate?: boolean
}

export interface Subscribable<V> {
  subscribe: (
    callback: (value: V) => any,
    options?: SubscribeOptions
  ) => () => void
  '~': {
    output: V
    notify: () => void
    /**
     * Same as `subscribe`, but the callback gets no value, so no `get()` runs
     * per subscriber. Bindings use it and read the value themselves.
     */
    subscribe?: (callback: () => any) => () => void
  }
}
export interface Readable<T> {
  get: () => T
  /**
   * SSR/hydration value. Bindings use this instead of `get()` so the first
   * client render matches server HTML. Omitted: `get()` is used on both sides.
   */
  getServer?: () => T
}
/** A `Readable` that always has `getServer()`. Every `seitu/web` handle implements it. */
export interface ServerReadable<T> extends Readable<T> {
  getServer: () => T
}
export interface Writable<T, P = T> {
  set: (value: T | ((prev: P) => T)) => any
}
export interface Clearable {
  clear: () => void
}

export function createReadableSubscription<T>(
  get: () => T,
  subscribe: (callback: () => any, options?: SubscribeOptions) => () => void,
  notify: () => void,
  getServer: () => T
): ServerReadable<T> & Subscribable<T>
export function createReadableSubscription<T>(
  get: () => T,
  subscribe: (callback: () => any, options?: SubscribeOptions) => () => void,
  notify: () => void,
  getServer?: (() => T) | undefined
): Readable<T> & Subscribable<T>
export function createReadableSubscription<T>(
  get: () => T,
  subscribe: (callback: () => any, options?: SubscribeOptions) => () => void,
  notify: () => void,
  getServer?: () => T
): Readable<T> & Subscribable<T> {
  return {
    get,
    ...(getServer ? { getServer } : {}),
    subscribe(callback, options) {
      return subscribe(() => callback(get()), options)
    },
    '~': {
      output: null as unknown as T,
      notify,
      subscribe,
    },
  }
}

export interface Subscription {
  subscribe: (callback: () => any, options?: SubscribeOptions) => () => void
  notify: () => void
  readonly size: number
}

/**
 * Subscribe/notify primitive used by every reactive handle.
 *
 * - `onFirstSubscribe` attaches on first subscriber and cleans up on last.
 * - `notify` calls every subscriber; the first throw is rethrown after the loop.
 * - With `{ immediate: true }`, a throwing callback is unsubscribed before the
 *   error is rethrown.
 * - `size` is the subscriber count.
 *
 * @example
 * ```ts twoslash
 * import { createSubscription } from 'seitu'
 *
 * const { subscribe, notify, size } = createSubscription({
 *   onFirstSubscribe: () => {
 *     const id = setInterval(notify, 1000)
 *     return () => clearInterval(id)
 *   },
 * })
 * ```
 */
export function createSubscription(options?: {
  onFirstSubscribe?: () => void | (() => void)
}): Subscription {
  const subscribers = new Set<() => void>()
  // Snapshot reused across notifies; rebuilt only after (un)subscribe.
  let snapshot: (() => void)[] | undefined
  let onEmpty: (() => void) | undefined
  // Bumped on unsubscribe, so `notify` checks membership only after one.
  let removals = 0

  const notify = () => {
    let error: { caught: unknown } | undefined
    // Iterate a snapshot so subscribers added during notify are skipped this round.
    const callbacks = (snapshot ??= [...subscribers])
    const removalsAtStart = removals

    for (let i = 0; i < callbacks.length; i++) {
      const cb = callbacks[i]!

      // Skip subscribers removed earlier in this round.
      if (removals !== removalsAtStart && !subscribers.has(cb)) {
        continue
      }

      try {
        cb()
      } catch (caught) {
        error ??= { caught }
      }
    }

    if (error) {
      throw error.caught
    }
  }

  return {
    subscribe(callback, opts) {
      if (subscribers.size === 0 && options?.onFirstSubscribe) {
        onEmpty = options.onFirstSubscribe() ?? undefined
      }

      subscribers.add(callback)
      snapshot = undefined

      const unsubscribe = () => {
        if (!subscribers.delete(callback)) {
          return
        }
        snapshot = undefined
        removals++

        if (subscribers.size === 0) {
          onEmpty?.()
          onEmpty = undefined
        }
      }

      if (opts?.immediate) {
        try {
          callback()
        } catch (error) {
          // The caller never receives `unsubscribe`, so undo the subscription.
          unsubscribe()
          throw error
        }
      }

      return unsubscribe
    },
    notify,
    get size() {
      return subscribers.size
    },
  }
}
