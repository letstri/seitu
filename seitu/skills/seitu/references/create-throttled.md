# createThrottled

Wraps a source subscribable with throttle. Emits at most once every `wait` ms. First update fires immediately; changes inside the window collapse into one trailing emit, which opens the next window. Emits are skipped when the value is unchanged (`Object.is`).

```ts
import { createStore, createThrottled } from 'seitu'

const input = createStore('')
const throttled = createThrottled(input, 300)
throttled.subscribe(value => console.log('throttled:', value))
throttled.get()
```

## Signature

```ts
function createThrottled<T>(source: Readable<T> & Subscribable<T>, wait: number): Throttled<T>
```

## Interface

```ts
interface Throttled<T> extends Readable<T>, Subscribable<T> {
  cancel: () => void // drop the pending trailing emit and reset the window
  flush: () => void  // emit the pending trailing value now; no-op if nothing is pending
}
```

Read-only. Lazy subscription.

## Common Mistakes

### [MEDIUM] Using debounce for scroll-like high-frequency events

Wrong:

```ts
createDebounced(scrollSource, 16)
```

Correct:

```ts
createThrottled(scrollSource, 16)
```

Throttle emits at most once per interval; debounce waits for quiet period.

### [HIGH] Wrapping non-subscribable values

Wrong:

```ts
createThrottled(42, 100)
```

Correct:

```ts
createThrottled(store, 100)
```

Source must implement get and subscribe.

### [HIGH] Creating new throttled wrapper each render

Wrong:

```ts
function App() { const t = createThrottled(source, 100) }
```

Correct:

```ts
const t = createThrottled(source, 100)
```

Resets internal timer state.

## Source

`src/core/throttled/index.ts`
