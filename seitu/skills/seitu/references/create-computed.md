# createComputed

Derived read-only subscription from one or many sources. Lazy — only subscribes to sources when it has its own subscribers. Subscribers are notified only when the derived value changes (`Object.is`), so selecting a field from a large store does not wake them on unrelated changes.

`transform` is memoized on source values (`Object.is`). `getServer` exists when any source has one (e.g. a `seitu/web` handle); sources without it read `get()`, and the result is memoized so SSR and hydration share one reference. While subscribed, a throwing `transform` rethrows from the source's `set()` after the value is stored — keep `transform` total.

## Single source

```ts
import { createComputed, createStore } from 'seitu'

const store = createStore({ a: 1, b: 2 })
const sum = createComputed(store, s => s.a + s.b)
sum.get()
```

## Multiple sources

```ts
import { createComputed, createStore } from 'seitu'

const a = createStore(1)
const b = createStore(2)
const total = createComputed([a, b], ([a, b]) => a + b)
total.get()
```

## Overloads

```ts
function createComputed<T, R>(source: Source<T>, transform: (value: T) => R): Computed<R>
function createComputed<S extends Source[], R>(sources: [...S], transform: (values: SourceValues<S>) => R): Computed<R>
```

## Interface

```ts
interface Computed<T> extends Readable<T>, Subscribable<T> {}
```

Read-only. No `set()`.

## Common Mistakes

### [HIGH] Recomputing manually in components

Wrong:

```ts
const sum = a.get() + b.get()
```

Correct:

```ts
const sum = createComputed([a, b], ([x, y]) => x + y)
```

createComputed subscribes to sources and caches until they notify.

### [HIGH] Creating computed inside render

Wrong:

```ts
function App() {
  const total = createComputed(store, s => s.a + s.b)
}
```

Correct:

```ts
const total = createComputed(store, s => s.a + s.b)
```

New computed each render re-subscribes and loses memoization benefits.

### [MEDIUM] Writing to computed

Wrong:

```ts
sum.set(10)
```

Correct:

```ts
store.set({ a: 5, b: 5 })
```

Computed is read-only; use the source store's set().

## Source

`src/core/computed/index.ts`
