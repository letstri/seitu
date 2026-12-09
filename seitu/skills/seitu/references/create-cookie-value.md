# createCookieValue

Single-key reactive handle for one cookie. The cookie is the storage, so the
server and the browser read the same value: SSR renders the visitor's choice
and hydration matches it.

## Usage

```ts
import { createCookieValue } from 'seitu/web'
import * as z from 'zod'

const theme = createCookieValue({
  key: 'theme',
  schema: z.enum(['light', 'dark']),
  defaultValue: 'light',
})

theme.get()
theme.set('dark')
theme.set(v => (v === 'dark' ? 'light' : 'dark'))
theme.clear()
```

## SSR

Pass `getServerCookies` so the server reads the request's `Cookie` header.
Seitu cannot know the framework, so the app supplies the reader.

```ts
// TanStack Start
import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'

const theme = createCookieValue({
  key: 'theme',
  schema: z.enum(['light', 'dark']),
  defaultValue: 'light',
  getServerCookies: createIsomorphicFn().server(() => getRequestHeader('cookie')),
})
```

Next.js: `next/headers` is server-only and `cookies()` is async, so the
handle cannot read it at module scope. Read the cookie in a server component,
pass it to a client provider, and create the handle once per request there (a
module singleton would share one request's cookie with every visitor). Pass
only the cookies the handle needs (the full header would serialize `HttpOnly`
cookies into the page), and re-encode: Next.js decodes cookie values, while
`getServerCookies` expects the raw header.

```ts
// theme.ts
export const createTheme = (cookieHeader: string | null) =>
  createCookieValue({
    key: 'theme',
    schema: z.enum(['light', 'dark']),
    defaultValue: 'light',
    getServerCookies: () => cookieHeader,
  })
export type Theme = ReturnType<typeof createTheme>
```

```tsx
// theme-provider.tsx
'use client'
const ThemeContext = createContext<Theme | null>(null)

export function ThemeProvider({ cookieHeader, children }: { cookieHeader: string | null, children: React.ReactNode }) {
  const [theme] = useState(() => createTheme(cookieHeader))
  return <ThemeContext value={theme}>{children}</ThemeContext>
}

export function useTheme() {
  const theme = use(ThemeContext)
  if (!theme) throw new Error('useTheme() needs <ThemeProvider>')
  return theme
}
```

```tsx
// app/layout.tsx (server component)
import { cookies } from 'next/headers'

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookie = (await cookies()).get('theme')
  const cookieHeader = cookie ? `theme=${encodeURIComponent(cookie.value)}` : null
  return <html lang="en"><body><ThemeProvider cookieHeader={cookieHeader}>{children}</ThemeProvider></body></html>
}
```

Components call `useSubscription(useTheme())`.

`set` and `clear` are no-ops on the server; sending `Set-Cookie` is the
framework's job.

## Options

| Option | Type | Description |
|--------|------|-------------|
| `key` | `string` | Cookie name |
| `schema` | `StandardSchemaV1` | Validator |
| `defaultValue` | inferred | Fallback when the cookie is missing or invalid |
| `onValidationError?` | `(props) => void \| value` | Handle invalid data |
| `getServerCookies?` | `() => string \| null \| undefined` | Raw request `Cookie` header (values URL-encoded), read on the server |
| `attributes?` | `CookieAttributes` | `path` (`/`), `domain`, `maxAge` (400 days), `expires`, `sameSite` (`lax`), `secure`, `partitioned` |

## Interface

```ts
interface CookieValue<V> extends Subscribable<V>, ServerReadable<V>, Writable<V>, Clearable {}
```

Cross-tab sync via `cookieStore` change events, or a `BroadcastChannel`
fallback, while subscribed.

`getServer()` (the SSR/hydration snapshot) reads the cookie only when
`getServerCookies` is passed; without it, it is `defaultValue` on both sides.

Values are stored as URL-encoded JSON and re-validated by `schema` on every
read. A cookie that is not JSON is validated as the raw string; one that
parses as other JSON (e.g. `12345` with `z.string()`) falls back to
`defaultValue`. `set(undefined)` deletes the cookie, like `clear()`.

## Common Mistakes

### [HIGH] Using it for data instead of small preferences

Cookies travel with every request and the encoded `name=value` pair must stay
under 4 KB (bigger writes are skipped with a warning). Keep a language, theme,
or a short id in a cookie; put data in `createWebStorageValue` or IndexedDB.

### [HIGH] Expecting to read an `HttpOnly` cookie

`HttpOnly` cookies are invisible to JavaScript: `get()` returns `defaultValue`
in the browser, and `set` cannot replace them.

### [MEDIUM] Omitting `getServerCookies` in an SSR app

Without it the server and the hydration render both use `defaultValue` (no
mismatch), and the tree switches to the cookie value right after hydration, so
the default flashes first. Pass the reader whenever server HTML must show the
visitor's choice.

### [MEDIUM] Building the server header from decoded values

Wrong:

```ts
getServerCookies: () =>
  cookies.getAll().map(({ name, value }) => `${name}=${value}`).join('; ')
```

Correct:

```ts
getServerCookies: () => `theme=${encodeURIComponent(value)}` // or the raw `Cookie` header
```

Framework cookie APIs decode values; seitu decodes again, so a value with `;`,
`%` or `=` breaks. Pass the raw header or re-encode.

### [MEDIUM] Transforming schema

Stored values are re-validated on every read, so a schema with a transform
must accept its own output (e.g. `z.string().transform(Number)` fails on the
stored number). Prefer schemas without transforms.

### [CRITICAL] Creating new instance per render in React

Wrong:

```ts
useSubscription(createCookieValue({ key: 'x', ... }))
```

Correct:

```ts
const theme = createCookieValue({ key: 'x', ... })
useSubscription(theme)
```

## Source

`src/web/cookie-value/index.ts`
