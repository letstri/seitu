import { createFileRoute, Link } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type * as PageTree from 'fumadocs-core/page-tree'
import {
  CodeBlockTab,
  CodeBlockTabs,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
} from 'fumadocs-ui/components/codeblock'
import { HomeLayout } from 'fumadocs-ui/layouts/home'
import {
  ArrowRightIcon,
  BotIcon,
  FeatherIcon,
  ServerIcon,
  ShieldCheckIcon,
} from 'lucide-react'

import { GithubIcon } from '@/components/icons'
import { getMDXComponents } from '@/components/mdx'
import { homeOptions } from '@/lib/layout.shared'
import { appDescription, githubUrl } from '@/lib/shared'
import { source } from '@/lib/source'

import ComponentCode from './-code/component.mdx'
import StorageCode from './-code/storage.mdx'
import StoreCode from './-code/store.mdx'

const integrationSlugs = ['react', 'vue', 'solid', 'svelte', 'effect']

function firstPage(node: PageTree.Node): PageTree.Item | undefined {
  if (node.type === 'page') {
    return node
  }
  if (node.type === 'folder') {
    return node.index ?? node.children.map(firstPage).find(Boolean)
  }
}

const integrationsLoader = createServerFn({ method: 'GET' }).handler(() =>
  source
    .getPageTree()
    .children.flatMap((node) => {
      const item = firstPage(node)
      const page = item && source.getNodePage(item)
      const order = page ? integrationSlugs.indexOf(page.slugs[0]!) : -1
      if (!page || order === -1) {
        return []
      }

      const title =
        node.type === 'folder' && typeof node.name === 'string'
          ? node.name
          : page.data.title

      return [{ url: page.url, title, order }]
    })
    .sort((a, b) => a.order - b.order)
    .map(({ url, title }) => ({ url, title }))
)

export const Route = createFileRoute('/')({
  component: Home,
  loader: () => integrationsLoader(),
})

const samples = [
  { value: 'store', title: 'store.ts', Code: StoreCode },
  { value: 'storage', title: 'theme.ts', Code: StorageCode },
  { value: 'component', title: 'counter.tsx', Code: ComponentCode },
]

const features = [
  {
    icon: ShieldCheckIcon,
    title: 'Validated by your schema',
    description:
      'Zod, Valibot or ArkType: any Standard Schema. Bad stored data falls back to your defaults.',
  },
  {
    icon: ServerIcon,
    title: 'SSR-safe',
    description:
      'Browser APIs are touched only on the client. Servers render your defaults, so hydration matches.',
  },
  {
    icon: FeatherIcon,
    title: 'Import what you use',
    description:
      'No framework in core. Entry points per area and per primitive keep bundles small.',
  },
  {
    icon: BotIcon,
    title: 'Agent-ready',
    description:
      'One small contract, versioned skills in the package and every docs page as Markdown.',
  },
]

const buttonClass =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm transition-colors [&_svg]:size-4'

function Home() {
  const integrations = Route.useLoaderData()
  const components = getMDXComponents()

  return (
    <HomeLayout {...homeOptions()}>
      <main className="mx-auto flex w-full max-w-(--fd-layout-width) flex-1 flex-col gap-20 px-4 py-16 md:px-8 md:py-24">
        <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <div className="flex flex-col items-start gap-6">
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              One contract for every reactive value
            </h1>
            <p className="text-fd-muted-foreground max-w-xl text-lg text-pretty">
              {appDescription}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/docs/$"
                params={{ _splat: '' }}
                className={`${buttonClass} bg-fd-primary text-fd-primary-foreground hover:bg-fd-primary/80`}
              >
                Get started
                <ArrowRightIcon aria-hidden />
              </Link>
              <a
                href={githubUrl}
                className={`${buttonClass} text-fd-foreground hover:bg-fd-accent`}
              >
                <GithubIcon />
                GitHub
              </a>
            </div>
          </div>
          <CodeBlockTabs defaultValue={samples[0]!.value} className="my-0">
            <CodeBlockTabsList>
              {samples.map((sample) => (
                <CodeBlockTabsTrigger key={sample.value} value={sample.value}>
                  {sample.title}
                </CodeBlockTabsTrigger>
              ))}
            </CodeBlockTabsList>
            {samples.map(({ value, Code }) => (
              <CodeBlockTab key={value} value={value}>
                <Code components={components} />
              </CodeBlockTab>
            ))}
          </CodeBlockTabs>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="bg-fd-card flex flex-col gap-3 rounded-xl p-5 ring ring-(--color-fd-border)"
            >
              <Icon aria-hidden className="text-fd-primary size-5" />
              <h2 className="font-medium">{title}</h2>
              <p className="text-fd-muted-foreground text-sm text-pretty">
                {description}
              </p>
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-xl font-semibold tracking-tight">
              Works with your stack
            </h2>
            <p className="text-fd-muted-foreground text-sm">
              Bindings for every major framework ship in the same package.
            </p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {integrations.map((integration) => (
              <li key={integration.url}>
                <Link
                  to={integration.url}
                  className="bg-fd-card hover:bg-fd-accent text-fd-foreground inline-flex h-8 items-center rounded-lg px-3 text-sm ring ring-(--color-fd-border) transition-colors"
                >
                  {integration.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </HomeLayout>
  )
}
