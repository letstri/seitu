import { llms, loader } from 'fumadocs-core/source'
import { lucideIconsPlugin } from 'fumadocs-core/source/lucide-icons'

import { docs } from './docs'
import { docsRoute, siteUrl } from './shared'

export const source = loader({
  source: docs.toFumadocsSource(),
  baseUrl: docsRoute,
  plugins: [lucideIconsPlugin()],
})

export const docsLlms = llms(source, {
  renderPage: async (page) => `# ${page.data.title}
URL: ${siteUrl}${page.url}

${page.data.description ?? ''}

${await page.data.getText('processed')}`,
})

export async function serveLlms(request: Request) {
  const pathname = new URL(request.url).pathname
    // The prerenderer requests `/llms.txt/`: `serve` only matches the bare path.
    .replace(/(.)\/$/, '$1')
    // Pages were served as `.mdx` before; keep those links working.
    .replace(/\.mdx$/, '.md')

  return (await docsLlms.serve(pathname)) ?? new Response(null, { status: 404 })
}
