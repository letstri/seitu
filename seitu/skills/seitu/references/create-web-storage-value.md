# createWebStorageValue

Single-key reactive handle for web storage.

## Usage

```ts
import { createWebStorageValue } from 'seitu/web'
import * as z from 'zod'

const count = createWebStorageValue({
  type: 'localStorage',
  key: 'count',
  schema: z.number(),
  defaultValue: 0,
})

count.get()
count.set(1)
count.set(v => v + 1)
count.clear()
```

## Options

| Option | Type | Description |
|--------|------|-------------|
| `type` | `'localStorage' \| 'sessionStorage'` | Storage backend |
| `key` | `string` | Storage key |
| `schema` | `StandardSchemaV1` | Validator |
| `defaultValue` | inferred | Fallback value |
| `onValidationError?` | `(props) => void \| value` | Handle invalid data |

## Interface

```ts
interface WebStorageValue<V> extends Subscribable<V>, ServerReadable<V>, Writable<V>, Clearable {}
```

`getServer()` (SSR/hydration snapshot) is always `defaultValue`.

- While subscribed, writes from other tabs (`storage` events) and from other
  seitu handles in this tab notify; events from the other storage type are
  ignored.
- The value is stored as JSON and re-validated by `schema` on every read. A
  stored string that is not JSON is validated as is; one that parses as other
  JSON (e.g. a legacy `12345` read by `z.string()`) falls back to
  `defaultValue`.
- `set(undefined)` removes the key, so `get()` returns `defaultValue`.
- Blocked storage (sandboxed iframes, disabled site data): `get()` returns
  `defaultValue`, writes are skipped, one warning. `setItem` errors such as
  `QuotaExceededError` are thrown.

## Common Mistakes

### [HIGH] Accessing storage during SSR without defaults

Wrong:

```ts
if (typeof window !== 'undefined') {
  const v = createWebStorageValue({ ... })
}
```

Correct:

```ts
const v = createWebStorageValue({ type: 'localStorage', key: 'x', schema, defaultValue })
```

Primitives return defaultValue when window is undefined — safe at module level.

### [CRITICAL] Missing schema on standalone overload

Wrong:

```ts
createWebStorageValue({ type: 'localStorage', key: 'count' })
```

Correct:

```ts
createWebStorageValue({ type: 'localStorage', key: 'count', schema: z.number(), defaultValue: 0 })
```

Standalone overload requires schema and defaultValue.

### [CRITICAL] Creating new instance per render in React

Wrong:

```ts
useSubscription(createWebStorageValue({ key: 'x', ... }))
```

Correct:

```ts
useSubscription(() => createWebStorageValue({ key: 'x', ... }), { deps: [userId] })
```

Each instance uses a different storage subscription; use module singleton or useSubscription factory with deps.

### [MEDIUM] Transforming schema

Wrong:

```ts
schema: z.string().transform(Number) // set(5) stores 5, which fails on read
```

Correct:

```ts
schema: z.number()
```

Stored values are re-validated on every read, so the schema must accept its
own output.

## Source

`src/web/web-storage-value/index.ts`
