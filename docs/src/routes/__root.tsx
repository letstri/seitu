import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import { Analytics } from '@vercel/analytics/react'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'

import { appDescription, appName, appTagline, siteUrl } from '@/lib/shared'

import appCss from '@/styles/app.css?url'

const title = `${appName} - ${appTagline}`

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title },
      { name: 'description', content: appDescription },
      {
        name: 'keywords',
        content:
          'reactive, store, state, signals, localstorage, indexeddb, cookies, media-query, typescript, react, vue, solid, svelte, type-safe, standard-schema',
      },
      { property: 'og:title', content: title },
      { property: 'og:description', content: appDescription },
      { property: 'og:url', content: siteUrl },
      { property: 'og:site_name', content: appName },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootComponent,
})

function RootComponent() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-screen flex-col">
        <RootProvider>
          <Outlet />
        </RootProvider>
        <Analytics />
        <Scripts />
      </body>
    </html>
  )
}
