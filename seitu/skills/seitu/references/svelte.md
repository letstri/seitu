# Svelte (seitu/svelte)

## useSubscription

Binding from `seitu/svelte`. Returns a Svelte [`Readable`](https://svelte.dev/docs/svelte-store#readable)
store that stays in sync with any `Subscribable<T> & Readable<T>`. Read it with the `$`
auto-subscription (`$value`) in markup. The source subscription is created lazily on the
first subscriber and torn down when the last one leaves (auto-cleanup). Callable handles
(`createDebouncedFn`, `createThrottledFn`) are passed as handles, not called as factories.

### SSR and hydration

- **Server** (`typeof window === 'undefined'`): renders `getServer()` (every `seitu/web`
  handle has it; falls back to `get()`) and never subscribes, so browser APIs are not touched.
- **Client**: always starts from `get()`. Svelte 5 exposes no public "is hydrating" flag, so
  the binding cannot render `getServer()` for the first hydrating pass. Plain client mounts
  therefore have no flash.
- **What Svelte 5 hydration repairs** (verified on 5.57): text (`{$value}`), `class`, `href`,
  `title`, `data-*`, input `value`, and `{#if}` branches are patched to the client value.
- **What it does not repair**: `<img src>` / `srcset` and `{@html}` keep the server HTML until the
  value changes again (dev mode warns `hydration_attribute_changed` for `src`). Render the
  server value until mount:

```svelte
<script lang="ts">
  import { onMount } from 'svelte'

  const value = useSubscription(avatar) // avatar: createWebStorageValue(...)
  let mounted = $state(false)
  onMount(() => {
    mounted = true
  })
</script>

<img alt="" src={mounted ? $value : avatar.getServer()} />
```

### In rune modules (`.svelte.ts`)

The return value is a `svelte/store` `Readable`, not a rune. `$value` only works in components;
in `.svelte.ts` / `.svelte.js` modules (or to feed `$derived`), wrap it with `fromStore()`:

```ts
import { fromStore } from 'svelte/store'
import { useSubscription } from 'seitu/svelte'

const value = fromStore(useSubscription(count))
// value.current
```

### Basic usage (module-level instance)

```svelte
<script lang="ts">
  import { useSubscription } from 'seitu/svelte'
  import { createStore } from 'seitu'

  const count = createStore(0)
  const value = useSubscription(count)
</script>

<button onclick={() => count.set(v => v + 1)}>{$value}</button>
```

### Inline subscription (factory form)

```svelte
<script lang="ts">
  import { useSubscription } from 'seitu/svelte'
  import { createWebStorageValue } from 'seitu/web'
  import * as z from 'zod'

  const value = useSubscription(() => createWebStorageValue({
    type: 'sessionStorage',
    key: 'test',
    defaultValue: 0,
    schema: z.number(),
  }))
</script>

<div>{$value}</div>
```

### With selector (granular updates)

```svelte
<script lang="ts">
  const count = useSubscription(storage, { selector: v => v.count })
</script>

<div>{$count}</div>
```

### Options

| Option | Type | Description |
|--------|------|-------------|
| `selector?` | `(value) => R` | Derive a subset; the store updates only when it changes |
| `isEqual?` | `(prev, next) => boolean` | Custom equality (default: `deepEqual`) |

### Returns

`Readable<R>` (from `svelte/store`) — read it as `$value` in markup, or with `get(value)` in scripts.

## Common Mistakes

### [CRITICAL] Reading the store without the `$` prefix

Wrong:

```svelte
<div>{value}</div>
```

Correct:

```svelte
<div>{$value}</div>
```

`useSubscription` returns a Svelte store; the `$` prefix auto-subscribes and reads the current value.

### [MEDIUM] Passing a factory expecting reactivity to a changing source

Wrong:

```svelte
<script lang="ts">
  let { id } = $props()
  // Runs once; does not re-run when `id` changes. Passing the handle directly
  // (`useSubscription(createWebStorageValue(...))`) has the same problem.
  const value = useSubscription(() => createWebStorageValue({ key: `user:${id}`, ... }))
</script>
```

Correct:

```svelte
<!-- Parent.svelte: recreate the child (and its binding) when `id` changes -->
{#key id}
  <UserValue {id} />
{/key}
```

```svelte
<!-- UserValue.svelte -->
<script lang="ts">
  let { id } = $props()
  const value = useSubscription(() => createWebStorageValue({ key: `user:${id}`, ... }))
</script>

<div>{$value}</div>
```

`useSubscription` binds to one source for the lifetime of the component. For a source that
depends on changing input, put the binding in a child component and remount it with `{#key}`.

### [CRITICAL] Importing from seitu/react in Svelte

Wrong:

```ts
import { useSubscription } from 'seitu/react'
```

Correct:

```ts
import { useSubscription } from 'seitu/svelte'
```

The React hook relies on `useSyncExternalStore`; Svelte apps must use the `seitu/svelte` binding.

## Source

`src/svelte/hooks/index.ts`
