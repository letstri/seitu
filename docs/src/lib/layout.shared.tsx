import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

import { Logo } from '@/components/icons'

import { appName, docsRoute, githubUrl } from './shared'

export function baseOptions(): BaseLayoutProps {
  return {
    githubUrl,
    nav: {
      title: (
        <>
          <Logo className="text-fd-primary size-5" />
          <span className="font-semibold tracking-tight">{appName}</span>
        </>
      ),
    },
  }
}

export function homeOptions(): BaseLayoutProps {
  return {
    ...baseOptions(),
    links: [{ text: 'Documentation', url: docsRoute, active: 'nested-url' }],
  }
}
