import { createRequire } from "node:module";
import path from "node:path";

import { defineConfig } from "blume";
import { vercel } from "blume/deploy";
import { openapi } from "blume/reference";
import { pagefind } from "blume/search";

import { guides } from "./lib/guides";
import { fieldworkLight } from "./lib/shiki-theme";

// Blume's <AutoTypeTable> imports the TypeScript compiler API lazily from the
// prerender bundle. Vite leaves that import as the bare specifier, so Node
// resolves it from the workspace and finds this repo's TypeScript 7, which has
// no compiler API. Pin the import to the TypeScript Blume itself depends on,
// resolved from Blume's own package, so no version or path is written here.
const blumeRequire = createRequire(
  createRequire(import.meta.url).resolve("blume/package.json")
);

const blumeRoot = path.dirname(blumeRequire.resolve("blume/package.json"));
const blumeTypescript = blumeRequire.resolve("typescript");

const blumeTypescriptExternal = {
  hooks: {
    "astro:config:setup": ({ updateConfig }) => {
      updateConfig({
        vite: {
          plugins: [
            {
              enforce: "pre",
              name: "fieldwork:blume-typescript",
              resolveId: (source, importer) =>
                source === "typescript" &&
                importer !== undefined &&
                importer.startsWith(`${blumeRoot}/`)
                  ? { external: true, id: blumeTypescript }
                  : null,
            },
          ],
        },
      });
    },
  },
  name: "fieldwork:blume-typescript",
} satisfies NonNullable<
  Parameters<typeof defineConfig>[0]["integrations"]
>[number];

const fieldworkEndpoints = {
  hooks: {
    "astro:config:setup": ({ injectRoute }) => {
      const entrypoint = new URL("endpoints/gateway.ts", import.meta.url);

      for (const pattern of ["/api/v1/[...path]", "/mcp"]) {
        injectRoute({ entrypoint, pattern, prerender: false });
      }

      injectRoute({
        entrypoint: new URL("endpoints/downloads.ts", import.meta.url),
        pattern: "/benchmark/[file]",
        prerender: true,
      });
    },
  },
  name: "fieldwork:endpoints",
} satisfies NonNullable<
  Parameters<typeof defineConfig>[0]["integrations"]
>[number];

const site = "https://fieldwork-sdk.dev";

const guideLinks = Object.values(guides)
  .filter((guide) => guide !== guides.mcp)
  .map(({ href, title }) => `- [${title}](${site}${href})`)
  .join("\n");

export default defineConfig({
  agents: {
    llmsTxt: {
      details:
        "Use Fieldwork when a TypeScript or JavaScript project needs to search the web, read pages, extract values, crawl sites, answer or research questions, watch for changes or drive a remote browser, without tying its code to one provider. Install with `npm i @howells/fieldwork-sdk`, construct `fieldwork({ adapter: firecrawl() })` with an adapter from its own subpath, and call the methods that provider offers. `@howells/fieldwork-mcp` serves the same capabilities as MCP tools over stdio, or as an HTTP gateway with a JSON API and remote MCP behind a bearer key per agent. A running gateway describes itself at `/api/v1/openapi.json`." +
        `\n\n[Replay requests](${site}/compare), [check the benchmark](${site}/benchmark) or read the guides.\n\n${guideLinks}`,
    },
    // Hand-written skills; skills/fieldwork replaces the one Blume generates from the navigation.
    skills: "./skills",
  },
  content: {
    include: ["docs/**/*.{md,mdx}"],
    root: ".",
  },
  // The canonical origin, for the sitemap, canonical tags and absolute llms.txt links.
  deployment: vercel({ maxDuration: 60, site }),
  description:
    "Search the web, read pages, extract data and parse PDFs with one TypeScript SDK and MCP server for Exa, Firecrawl, Tavily and eleven other providers.",
  footer: {
    copyright: "© 2026 Daniel Howells · MIT License",
    links: [
      {
        href: "https://www.npmjs.com/package/@howells/fieldwork-sdk",
        label: "npm",
      },
      { href: "https://github.com/howells/fieldwork/issues", label: "Issues" },
      { href: "/llms.txt", label: "llms.txt" },
    ],
  },
  github: {
    branch: "main",
    dir: "apps/docs",
    owner: "howells",
    repo: "fieldwork",
  },
  integrations: [blumeTypescriptExternal, fieldworkEndpoints],
  // Each page's date comes from the last commit that touched it.
  lastModified: "git",
  // The image is the whole wordmark, so no text beside it.
  logo: { image: "/logo.svg", text: "" },
  markdown: {
    code: { theme: { dark: fieldworkLight, light: fieldworkLight } },
  },
  navigation: {
    actions: [
      { href: "/docs", label: "Docs" },
      { href: "/guides", label: "Guides" },
      { href: "/compare", label: "Compare" },
      { href: "/benchmark", label: "Benchmark" },
      { href: "/tools", label: "Provider guide" },
      { href: "/reference", label: "API reference" },
      { href: "https://github.com/howells/fieldwork", label: "GitHub" },
    ],
    cta: { href: "/docs/installation", label: "Get started" },
  },
  // The deployed gateway describes itself; the reference renders that
  // description, so the build reads the live site and fails if it is down.
  reference: [
    openapi({
      route: "/reference",
      overlays: ["./openapi-overlay.yaml"],
      spec: "https://fieldwork-sdk.dev/api/v1/openapi.json",
    }),
  ],
  search: {
    popular: [
      { href: "/docs/installation", label: "Installation" },
      { href: "/docs/keys", label: "Provider API keys" },
      { href: guides.index.href, label: "Guides and examples" },
      { href: guides.mcp.href, label: "MCP server" },
      { href: "/compare", label: "Compare providers" },
      { href: "/benchmark", label: "Provider benchmarks" },
    ],
    // Only the rendered pages include the illustrated guides and comparisons.
    provider: pagefind(),
  },
  seo: {
    // The site has one light scheme, so the phone's status bar and browser
    // chrome take the header's paper white in every mode.
    metatags: { "color-scheme": "light", "theme-color": "#ffffff" },
    og: {
      description:
        "One TypeScript API for web search, page reading and PDF parsing.",
    },
  },
  theme: {
    accent: "#1F3FD1",
    fonts: {
      body: { name: "Inter", weights: [400, 500, 600] },
      display: {
        name: "Signifier",
        variants: [{ src: "./fonts/Signifier-Light.woff2", weight: 300 }],
      },
      mono: { name: "Geist Mono", weights: [400, 500] },
    },
    mode: "light",
    radius: "md",
    toggle: false,
  },
  title: "Fieldwork",
});
