import type { Readable, Subscribable } from '../subscription'
import { createReadableSubscription, createSubscription } from '../subscription'

export interface Computed<T> extends Readable<T>, Subscribable<T> {}

const UNSET = Symbol('seitu.unset')

type Source<T = unknown> = Readable<T> & Subscribable<T>
type SourceValues<S extends readonly Source[]> = {
  [K in keyof S]: S[K] extends Source<infer V> ? V : never
}

/**
 * Derives a subscription from one source or many. `transform` is memoized on
 * source references, so `get()` is stable until a source changes. Subscribers
 * are notified only when the derived value changes (`Object.is`).
 *
 * While subscribed, a throwing `transform` rethrows from the source's `set()`
 * (after the new value is stored) — keep `transform` total.
 *
 * `getServer` exists when any source has one; sources without it read `get()`.
 *
 * @example
 * ```ts twoslash
 * import { createComputed, createStore } from 'seitu'
 *
 * const count = createStore({ a: 1, b: 2 })
 * const sum = createComputed(count, s => s.a + s.b)
 * sum.get() // 3
 * ```
 *
 * @example
 * ```ts twoslash
 * import { createComputed, createStore } from 'seitu'
 *
 * const a = createStore(1)
 * const b = createStore(2)
 * const sum = createComputed([a, b], ([a, b]) => a + b)
 * sum.get()
 * ```
 */
export function createComputed<S extends readonly Source[], R>(
  sources: [...S],
  transform: (values: SourceValues<S>) => R
): Computed<R>
export function createComputed<T, R>(
  source: Source<T>,
  transform: (value: T) => R
): Computed<R>
export function createComputed(
  source: Source | Source[],
  transform: (value: any) => any
): Computed<any> {
  const sources = Array.isArray(source) ? source : [source]
  const isSingle = !Array.isArray(source)

  const evaluate = (values: unknown[]) =>
    transform(isSingle ? values[0] : values)

  // `transform` memoized on source values (`Object.is`, so `NaN` stays stable).
  const memoize = (read: (source: Source) => unknown) => {
    let lastInputs: unknown[] | undefined
    let lastOutput: unknown

    return () => {
      // Allocate a new inputs array only once a source has changed.
      let inputs: unknown[] | undefined

      for (let i = 0; i < sources.length; i++) {
        const value = read(sources[i]!)

        if (inputs) {
          inputs[i] = value
        } else if (!lastInputs || !Object.is(value, lastInputs[i])) {
          inputs = lastInputs ? lastInputs.slice(0, i) : []
          inputs[i] = value
        }
      }

      if (inputs) {
        lastOutput = evaluate(inputs)
        lastInputs = inputs
      }

      return lastOutput
    }
  }

  const get = memoize((s) => s.get())

  const { subscribe, notify } = createSubscription({
    onFirstSubscribe() {
      let current: unknown = UNSET
      try {
        current = get()
      } catch {
        // A throwing transform surfaces on the next read, not on subscribe.
      }
      // Skip the notify when a source change leaves the derived value as is.
      const onSourceChange = () => {
        const next = get()

        if (!Object.is(next, current)) {
          current = next
          notify()
        }
      }
      const unsubscribes = sources.map((s) => s.subscribe(onSourceChange))
      return () => unsubscribes.forEach((u) => u())
    },
  })

  // Sources without `getServer` read the same on both sides, so fall back to
  // `get()` per source. Memoized so SSR and hydration share one reference.
  const getServer = sources.some((s) => s.getServer)
    ? memoize((s) => (s.getServer ? s.getServer() : s.get()))
    : undefined

  return createReadableSubscription(get, subscribe, notify, getServer)
}
