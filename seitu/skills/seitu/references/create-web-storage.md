# createWebStorage

Multi-key reactive handle for `localStorage` or `sessionStorage`. Each key is validated by a Standard Schema.

```ts
import { createWebStorage } from 'seitu/web'
import * as z from 'zod'

const storage = createWebStorage({
  type: 'localStorage',
  schemas: {
    token: z.string().nullable(),
    preferences: z.object({ theme: z.enum(['light', 'dark']) }),
  },
  defaultValues: { token: null, preferences: { theme: 'light' } },
})

storage.get()
storage.set({ token: 'abc' })
storage.clear()
storage.subscribe(console.log)
```

While subscribed, writes from other tabs (`storage` events) and from other
seitu handles in this tab notify; events from the other storage type are
ignored.

- Each key is stored as JSON and re-validated by its schema on every read. A
  stored string that is not JSON is validated as is; one that parses as other
  JSON (e.g. a legacy `12345` read by `z.string()`) falls back to the default.
- An invalid object value is repaired from its default (valid fields kept)
  unless `onValidationError` returns a value.
- `set` writes only the given keys; an `undefined` entry removes its key (the
  default comes back). A `set` that changes nothing does not notify and keeps
  the same `get()` object.
- Blocked storage (sandboxed iframes, disabled site data): reads return
  `defaultValues`, writes are skipped, one warning. `setItem` errors such as
  `QuotaExceededError` are thrown after subscribers hear about keys already
  written.

## Options

| Option | Type | Description |
|--------|------|-------------|
| `type` | `'localStorage' \| 'sessionStorage'` | Storage backend |
| `schemas` | `Record<string, StandardSchema>` | Validators per key |
| `defaultValues` | matching record | Default values per key |
| `keyTransform?` | `(key) => string` | Remap logical key to storage key |
| `onValidationError?` | `(props) => void \| value` | Handle invalid stored data |

## Interface

```ts
interface WebStorage<O> extends Subscribable<O>, ServerReadable<O>, Writable<Partial<O>, O>, Clearable {}
```

## Patterns

### Prefixed keys

```ts
const storage = createWebStorage({
  type: 'localStorage',
  schemas: { theme: z.string() },
  defaultValues: { theme: 'light' },
  keyTransform: key => `myapp:${String(key)}`,
})
```

## Common Mistakes

### [MEDIUM] Mixing storage types on one instance

Wrong:

```ts
storage.set({ key: 'a', type: 'sessionStorage' })
```

Correct:

```ts
createWebStorage({ type: 'localStorage', schemas, defaultValues })
```

type is fixed at creation for the whole WebStorage instance.

### [HIGH] Key not in schemas map

Wrong:

```ts
storage.set({ unknown: 1 })
```

Correct:

```ts
createWebStorage({ schemas: { count: z.number() }, defaultValues: { count: 0 } })
```

Only declared keys are typed and validated.

### [MEDIUM] Expecting updates without a subscriber, or for direct writes

Wrong:

```ts
localStorage.setItem('theme', '"dark"') // same tab: no `storage` event
const theme = storage.get().theme // reading is fine, but nothing re-renders
```

Correct:

```ts
storage.subscribe(v => syncUI(v)) // or useSubscription(storage)
storage.set({ theme: 'dark' })
```

The `storage` listener is attached only while there is a subscriber. Browsers
fire `storage` events only in *other* tabs, so a raw `localStorage.setItem` in
this tab notifies nobody; writes through any seitu handle dispatch a
synthetic event that same-tab handles on that key (and that storage type)
receive. `sessionStorage` is per tab, so it never syncs across tabs.

### [MEDIUM] Transforming schema

Wrong:

```ts
schemas: { count: z.string().transform(Number) } // stored output 5 fails on read
```

Correct:

```ts
schemas: { count: z.number() }
```

Stored values are re-validated on every read, so a schema must accept its own
output.

## See also

- [`create-web-storage-value`](create-web-storage-value.md) — Single-key handle for one storage key.

## Source

`src/web/web-storage/index.ts`
