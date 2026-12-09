# createReadableSubscription

Composes a `get` function with a `subscribe`/`notify` pair into a `Readable<T> & Subscribable<T>` object. Used internally by all Seitu primitives.

```ts
import { createReadableSubscription, createSubscription } from 'seitu'

const { subscribe, notify } = createSubscription()
let value = 0
const get = () => value

const readable = createReadableSubscription(get, subscribe, notify)
readable.get()
readable.subscribe(v => console.log(v))
```

## Signature

```ts
function createReadableSubscription<T>(
  get: () => T,
  subscribe: (callback: () => any, options?: SubscribeOptions) => () => void,
  notify: () => void,
): Readable<T> & Subscribable<T>
```

## Returns

An object with:
- `get()` — returns current value
- `subscribe(cb, opts?)` — subscribes; callback receives `get()` result
- `~.notify` — internal notify reference
- `~.subscribe(cb)` — subscribes without reading `get()`; bindings use it and read the value themselves (hand-written handles without it fall back to `subscribe`)
- `~.output` — type-level output marker

## Common Mistakes

### [HIGH] Mismatched get and notify timing

Wrong:

```ts
const get = () => stale; notify()
```

Correct:

```ts
let state = 0; const get = () => state; notify()
```

get must reflect value at notify time.

### [CRITICAL] Omitting notify on external changes

Wrong:

```ts
state = next // no notify()
```

Correct:

```ts
state = next; notify()
```

Subscribers only update when notify runs.

### [MEDIUM] Using for writable stores without set

Wrong:

```ts
readable.set(1)
```

Correct:

```ts
const store = createStore(0)
```

Readable subscription has no set — use createStore or compose Writable separately.

### [HIGH] Mutating the value in place

Wrong:

```ts
const state = { count: 0 }
const get = () => state
state.count++; notify()
```

Correct:

```ts
let state = { count: 0 }
const get = () => state
state = { ...state, count: state.count + 1 }; notify()
```

`get()` must return the same reference until the value changes and a new reference when it does. React's `useSubscription` compares references, so in-place mutation never re-renders. Returning a fresh object on every `get()` call (e.g. `() => ({ ...state })`) re-renders in a loop under a reference-only `isEqual` such as `Object.is`; cache the object instead.

## Source

`src/core/subscription/index.ts`
