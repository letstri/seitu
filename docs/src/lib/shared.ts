import { createGetUrl } from 'fumadocs-core/source'

export const appName = 'Seitu'
export const appTagline = 'One contract for every reactive value'
export const appDescription =
  'Type-safe reactive primitives that share one API: get(), set(), subscribe(). Stores, validated storage, IndexedDB, cookies and browser state for React, Vue, Solid and Svelte.'
export const siteUrl = 'https://seitu.letstri.dev'
export const docsRoute = '/docs'
export const docsImageRoute = '/og/docs'

export const gitConfig = {
  user: 'letstri',
  repo: 'seitu',
  branch: 'main',
}

export const githubUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`

const getImageUrl = createGetUrl(docsImageRoute)

export function getPageImageUrl(page: { slugs: string[] }) {
  return getImageUrl([...page.slugs, 'image.webp'])
}
