# createMediaQuery

Reactive boolean for CSS media queries. Provides type-safe query string with autocomplete for known media features.

```ts
import { createMediaQuery } from 'seitu/web'

const isDark = createMediaQuery({ query: '(prefers-color-scheme: dark)' })
const isDesktop = createMediaQuery({ query: '(min-width: 768px)' })

isDark.get()
isDark.subscribe(matches => console.log(matches))
```

## Options

| Option | Type | Description |
|--------|------|-------------|
| `query` | type-safe string | CSS media query |
| `defaultMatches?` | `boolean` | SSR fallback (default `false`) |

## Interface

```ts
interface MediaQuery extends Subscribable<boolean>, ServerReadable<boolean> {}
```

Read-only. Lazy — the `MediaQueryList` is created on first read and `change`
is listened to only while subscribed (falls back to `addListener` on Safari < 14).
Where `window.matchMedia` is missing (SSR, jsdom), `get()` returns
`defaultMatches` instead of throwing, so module-level handles are safe.

## Type-safe queries

The `query` option provides autocomplete for standard media features: `min-width`, `max-width`, `prefers-color-scheme`, `orientation`, `hover`, `pointer`, etc. Supports `and`/`,` combinators.

## Common Mistakes

### [MEDIUM] Not choosing `defaultMatches` for SSR

```ts
// Mobile-first: server HTML renders the narrow layout (default `false`)
createMediaQuery({ query: '(min-width: 768px)' })

// Desktop-first: server HTML renders the wide layout
createMediaQuery({ query: '(min-width: 768px)', defaultMatches: true })
```

The server cannot know the viewport, so `defaultMatches` (default `false`) is
what the server and the first client render use. Neither value is "correct":
pick the layout most visitors should see before hydration, and expect a switch
on clients where the real match differs.

### [MEDIUM] Invalid media query string

Wrong:

```ts
createMediaQuery({ query: '(min-width: 768' })
```

Correct:

```ts
createMediaQuery({ query: '(min-width: 768px)' })
```

Literal queries are type-checked. At runtime a malformed query does not throw:
`matchMedia` parses it as `not all`, so it never matches and never changes.

### [HIGH] Creating query inside component each render

Wrong:

```ts
function Layout() {
  const mq = createMediaQuery({ query: '...' })
}
```

Correct:

```ts
const isDesktop = createMediaQuery({ query: '(min-width: 768px)' })
```

New matchMedia listener per render; use module-level singleton.

## Source

`src/web/media-query/index.ts`
