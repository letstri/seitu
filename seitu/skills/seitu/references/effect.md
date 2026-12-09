# Effect

Seitu has no Effect entrypoint and needs none. Use Effect Schema through
Standard Schema, and bridge primitives to Effect `Stream` with a small helper.
Examples target Effect 4.

## Effect Schema as `schema`

Every `schema` option (`createSchemaStore`, `createWebStorage(Value)`,
`createCookieValue`, IndexedDB) takes a Standard Schema. Wrap Effect schemas in
`Schema.toStandardSchemaV1`.

```ts
import { Schema } from 'effect'
import { createSchemaStore } from 'seitu'

const settings = createSchemaStore({
  schema: Schema.toStandardSchemaV1(
    Schema.Struct({ theme: Schema.Literals(['light', 'dark']), fontSize: Schema.Finite })
  ),
  defaultValue: { theme: 'light', fontSize: 14 },
})
```

## Seitu → Effect `Stream`

```ts
import { Effect, Queue, Stream } from 'effect'
import type { Subscribable } from 'seitu'

export function toStream<T>(source: Subscribable<T>): Stream.Stream<T> {
  return Stream.callback<T>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        source.subscribe((value) => Queue.offerUnsafe(queue, value), { immediate: true })
      ),
      (unsubscribe) => Effect.sync(unsubscribe)
    )
  )
}
```

The subscription is released when the stream's scope closes.

## Effect `Stream` → Seitu store

```ts
import { Effect, Stream } from 'effect'
import { createStore } from 'seitu'

const seconds = createStore(0)

const fiber = Effect.runFork(
  Stream.tick('1 second').pipe(
    Stream.runForEach(() => Effect.sync(() => seconds.set((n) => n + 1)))
  )
)
```

Read the store in UI with the framework's `useSubscription`. Interrupt the fiber to stop.

## Common Mistakes

### [HIGH] Passing a raw Effect schema

Wrong:

```ts
createSchemaStore({ schema: Settings, defaultValue })
```

Correct:

```ts
createSchemaStore({ schema: Schema.toStandardSchemaV1(Settings), defaultValue })
```

Effect schemas are not Standard Schemas until converted.

### [HIGH] Async schema transformations

Seitu validates synchronously and throws if `validate` returns a `Promise`.
Keep schemas passed to Seitu free of async transformations.

### [MEDIUM] Using Effect 3 names

Effect 3 used `Schema.standardSchemaV1` and `Stream.async`. In Effect 4 they are
`Schema.toStandardSchemaV1` and `Stream.callback`.
