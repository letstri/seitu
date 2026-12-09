# docs

Documentation site for [Seitu](https://seitu.letstri.dev), built with [Fumadocs](https://fumadocs.dev) on [TanStack Start](https://tanstack.com/start).

| Path | Purpose |
| --- | --- |
| `content/docs/` | MDX pages and `meta.json` navigation |
| `scripts/generate-docs.ts` | Generates API pages from JSDoc in `../seitu/src` |
| `source.config.ts` | Global MDX options: Twoslash, Shiki themes |
| `src/lib/source.ts` | Docs collection (`fumadocs-mdx/macro`), loader, LLM text |
| `src/styles/app.css` | Fumadocs theme tokens and overrides |
| `src/routes/-code/` | Homepage code samples |

API pages under `content/docs/**` (except `index.mdx`, `ai-agents.mdx`, `custom-primitives.mdx`, `effect.mdx` and `meta.json`) are generated from JSDoc — edit the source comments, not the MDX:

```bash
pnpm run docs:generate
```

## Development

```bash
pnpm dev
```

Runs at http://localhost:3000.

## Build

```bash
pnpm build
pnpm preview
```

Machine-readable exports: `/llms.txt`, `/llms-full.txt`, and any page as Markdown by appending `.md` (or `.mdx`) to its URL.
