# createSchemaStore

Store validated by a Standard Schema. Falls back to `defaultValue` when validation fails. `set()` stores the raw schema *input*; `get()` returns the validated *output* (they differ only for transforming schemas).

```ts
import { createSchemaStore } from 'seitu'
import * as z from 'zod'

const store = createSchemaStore({
  schema: z.object({ count: z.number(), name: z.string() }),
  defaultValue: { count: 0, name: '' },
})

store.get()
store.set({ count: 1, name: 'alice' })
store.subscribe(console.log)
```

## Options

| Option | Type | Description |
|--------|------|-------------|
| `schema` | `StandardSchemaV1` | Any Standard Schema validator |
| `defaultValue` | inferred from schema | Fallback value on validation failure |
| `onValidationError?` | `(props) => void \| value` | Handle invalid data; return corrected value or undefined for default |

## Interface

```ts
// O = schema output, I = schema input; set(value: I | (prev: O) => I)
interface SchemaStore<O, I = O> extends Subscribable<O>, Readable<O>, Writable<I, O> {}
```

## Common Mistakes

### [HIGH] Partial set without merge

Wrong:

```ts
store.set({ count: 1 })
```

Correct:

```ts
store.set(prev => ({ ...prev, count: 1 }))
```

set replaces the whole validated object; partial objects fail schema validation.

### [HIGH] Non-Standard Schema validator

Wrong:

```ts
schema: (v) => v.count > 0
```

Correct:

```ts
schema: z.object({ count: z.number() })
```

validateSchema expects Standard Schema V1; plain functions throw.

### [MEDIUM] Ignoring onValidationError for repair

Wrong:

```ts
createSchemaStore({ schema, defaultValue })
```

Correct:

```ts
createSchemaStore({ schema, defaultValue, onValidationError: repairFn })
```

Without a handler, invalid data silently falls back to defaultValue.

### [MEDIUM] Returning the previous output from an updater with a transforming schema

Wrong:

```ts
const store = createSchemaStore({ schema: z.string().transform(s => s.trim()), defaultValue: '' })
store.set(prev => prev + '!') // fine here, but with a non-idempotent transform the output is transformed again
```

Correct:

```ts
const store = createSchemaStore({ schema: z.string().transform(Number), defaultValue: 0 })
store.set(prev => String(prev + 1)) // updater gets the output (number), returns an input (string)
```

The updater's result is validated again, so return a schema input, not the previous output.

## Source

`src/core/schema-store/index.ts`
