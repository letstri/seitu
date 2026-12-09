import type { Readable, Subscribable } from '../core/subscription'

type Source = Subscribable<any> & Readable<any>

/**
 * `createDebouncedFn` / `createThrottledFn` handles are callable *and*
 * subscribable, so `typeof source === 'function'` alone can't tell a handle
 * from a factory. A handle always has `subscribe`.
 */
export function isSubscribable(value: unknown): value is Source {
  return (
    value != null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { subscribe?: unknown }).subscribe === 'function'
  )
}

/** True when `source` is a factory/getter that must be called to get the handle. */
export function isSourceFactory<S extends Source>(
  source: S | (() => S)
): source is () => S {
  return typeof source === 'function' && !isSubscribable(source)
}
