import type { Subscribable } from '../core/subscription'

/**
 * Subscribe for change signals only. Bindings read the value themselves, so
 * this skips the `get()` that `subscribe` runs for every callback. Falls back
 * to `subscribe` for hand-written handles without `'~'.subscribe`.
 */
export function subscribeSignal(
  source: Subscribable<any>,
  callback: () => void
): () => void {
  const raw = source['~']?.subscribe
  return raw ? raw(callback) : source.subscribe(() => callback())
}
