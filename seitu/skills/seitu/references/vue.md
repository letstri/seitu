# Vue (seitu/vue)

## useSubscription

Vue 3 composable from `seitu/vue`. Returns a readonly `ShallowRef<T>` that stays in sync with the source. Accepts a raw instance, a `ref`/`computed`, or a getter; a getter and a `computed` behave the same (both re-run when their reactive deps change, and a new handle re-subscribes).

Callable handles (`createDebouncedFn`, `createThrottledFn`) are used as-is — never invoked — whether passed directly, in a ref, or returned from a getter.

### Basic usage

```vue
<script setup lang="ts">
import { createWebStorageValue } from 'seitu/web'
import { useSubscription } from 'seitu/vue'
import * as z from 'zod'

const count = createWebStorageValue({
  type: 'localStorage',
  key: 'count',
  schema: z.number(),
  defaultValue: 0,
})

const value = useSubscription(count)
</script>

<template>
  <span>{{ value }}</span>
</template>
```

### With reactive source (auto re-subscribes)

```vue
<script setup lang="ts">
import { ref, computed } from 'vue'
import { createWebStorageValue } from 'seitu/web'
import { useSubscription } from 'seitu/vue'
import * as z from 'zod'

const userId = ref('user-1')
const storage = computed(() =>
  createWebStorageValue({
    type: 'localStorage',
    key: `user:${userId.value}`,
    schema: z.object({ name: z.string() }),
    defaultValue: { name: '' },
  })
)

const data = useSubscription(storage)
</script>
```

### With selector

```vue
<script setup lang="ts">
const count = useSubscription(storage, { selector: v => v.count })
</script>
```

### Reactive selector

`selector` may be a `ref`/`computed` holding the function (unwrapped with `unref`, so a plain function is never called as a getter). Changing it re-selects without re-subscribing. `isEqual` is read once.

```ts
const key = ref<'a' | 'b'>('a')
const selector = computed(() => (s: { a: number, b: number }) => s[key.value])
const value = useSubscription(store, { selector })
```

Alternatively keep the selector static and derive with `computed(() => value.value[key.value])`.

### Options

| Option | Type | Description |
|--------|------|-------------|
| `selector?` | `((value) => R) \| Ref<(value) => R>` | Derive subset; update ref only when it changes. Reactive when a ref |
| `isEqual?` | `(prev, next) => boolean` | Custom equality (default: `deepEqual`); read once |

### SSR and hydration (Nuxt, `createSSRApp`)

- On the server (no `window`, or inside `renderToString`) it reads `getServer?.() ?? get()` once (selector applied) and never subscribes.
- During the hydrating client render it also uses `getServer()`, so the DOM matches the server HTML; after mount it re-reads `get()` and updates (e.g. the real `localStorage` value).
- Plain client mounts (`createApp`, components mounted after hydration) start from `get()` — no default-value flash.
- Hydration is detected per component; calls outside a component (e.g. a Pinia setup store) on the client always start from `get()`.

### Scope / cleanup

The subscription is released when the surrounding effect scope stops (component unmount, `effectScope().stop()`, Pinia store disposal). Calling it with no active scope leaks the subscriber; dev builds log a `console.warn`.

## Common Mistakes

### [HIGH] Destructuring the returned ref

Wrong:

```ts
const { value } = useSubscription(store)
```

Correct:

```ts
const count = useSubscription(store)
// count.value in script, count in template
```

Return value is a ShallowRef; destructuring loses reactivity.

### [HIGH] Calling outside an effect scope

Wrong:

```ts
// module scope / plain function: nothing ever unsubscribes
export const theme = useSubscription(themeStore)
```

Correct:

```ts
// inside <script setup>, effectScope().run(...), or a Pinia setup store
const theme = useSubscription(themeStore)
```

Without a scope the internal watcher is never stopped (dev warns). For module-level reads use the handle directly (`themeStore.get()` / `subscribe`).

### [MEDIUM] Expecting a plain selector function to pick up reactive state

Wrong:

```ts
const value = useSubscription(store, { selector: s => s[key.value] })
// changing key.value does not re-select until the store changes
```

Correct:

```ts
const value = useSubscription(store, {
  selector: computed(() => (s: State) => s[key.value]),
})
```

A plain selector is captured once; wrap it in a ref/computed to make it reactive.

### [CRITICAL] Importing from seitu/react in Vue

Wrong:

```ts
import { useSubscription } from 'seitu/react'
```

Correct:

```ts
import { useSubscription } from 'seitu/vue'
```

Vue apps must use seitu/vue composable.

## Source

`src/vue/composables/index.ts`
