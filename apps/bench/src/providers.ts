import { brave } from "@howells/fieldwork-sdk/brave";
import { browserbase } from "@howells/fieldwork-sdk/browserbase";
import { dataforseo } from "@howells/fieldwork-sdk/dataforseo";
import { exa } from "@howells/fieldwork-sdk/exa";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";
import { kernel } from "@howells/fieldwork-sdk/kernel";
import { kitesurf } from "@howells/fieldwork-sdk/kitesurf";
import { llamaparse } from "@howells/fieldwork-sdk/llamaparse";
import { parallel } from "@howells/fieldwork-sdk/parallel";
import { perplexity } from "@howells/fieldwork-sdk/perplexity";
import { reducto } from "@howells/fieldwork-sdk/reducto";
import { serpapi } from "@howells/fieldwork-sdk/serpapi";
import { tavily } from "@howells/fieldwork-sdk/tavily";

import type { Provider, SearchFilters, Suite } from "./types.ts";

export const FACTORIES = {
  brave,
  browserbase,
  dataforseo,
  exa,
  firecrawl,
  kernel,
  kitesurf,
  llamaparse,
  parallel,
  perplexity,
  reducto,
  serpapi,
  tavily,
};

export const PROVIDERS: readonly Provider[] = [
  "exa",
  "firecrawl",
  "tavily",
  "parallel",
  "perplexity",
  "brave",
  "serpapi",
  "dataforseo",
  "browserbase",
  "kernel",
  "kitesurf",
  "llamaparse",
  "reducto",
];

export const SUITE_PROVIDERS: Record<Suite, readonly Provider[]> = {
  parse: ["firecrawl", "llamaparse", "reducto"],
  read: [
    "exa",
    "firecrawl",
    "tavily",
    "parallel",
    "browserbase",
    "kernel",
    "kitesurf",
  ],
  search: [
    "exa",
    "firecrawl",
    "tavily",
    "parallel",
    "perplexity",
    "brave",
    "serpapi",
    "dataforseo",
    "browserbase",
  ],
};

export const KEY_NAMES: Record<Provider, string> = {
  brave: "BRAVE_API_KEY",
  browserbase: "BROWSERBASE_API_KEY",
  dataforseo: "DATAFORSEO_API_KEY",
  exa: "EXA_API_KEY",
  firecrawl: "FIRECRAWL_API_KEY",
  kernel: "KERNEL_API_KEY",
  kitesurf: "KITESURF_API_KEY",
  llamaparse: "LLAMA_CLOUD_API_KEY",
  parallel: "PARALLEL_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
  reducto: "REDUCTO_API_KEY",
  serpapi: "SERPAPI_API_KEY",
  tavily: "TAVILY_API_KEY",
};

// Mirrors the public search tool schema; cases.test.ts checks this against the
// installed SDK's toolsFor() definitions without executing any tool.
export const SEARCH_FILTER_PROVIDERS: Record<
  keyof SearchFilters,
  readonly Provider[]
> = {
  country: [
    "exa",
    "firecrawl",
    "tavily",
    "parallel",
    "perplexity",
    "brave",
    "serpapi",
    "dataforseo",
  ],
  excludeDomains: ["exa", "firecrawl", "tavily", "parallel", "perplexity"],
  includeDomains: ["exa", "firecrawl", "tavily", "parallel", "perplexity"],
  language: ["tavily", "perplexity", "brave", "serpapi", "dataforseo"],
  publishedAfter: [
    "exa",
    "firecrawl",
    "tavily",
    "parallel",
    "perplexity",
    "brave",
    "serpapi",
    "dataforseo",
  ],
};

export const unsupportedFilters = (
  provider: Provider,
  filters: SearchFilters
): string[] =>
  Object.entries(SEARCH_FILTER_PROVIDERS)
    .filter(
      ([name, providers]) =>
        Object.hasOwn(filters, name) && !providers.includes(provider)
    )
    .map(([name]) => name);
