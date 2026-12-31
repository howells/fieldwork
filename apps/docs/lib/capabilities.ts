// The capability table on the home page, read from the SDK itself so it can't
// drift from what each adapter offers. Building an adapter needs a key; these
// placeholders are never sent, because nothing here makes a request.
import { CAPABILITIES, fieldwork } from "@howells/fieldwork-sdk";
import type { Capability } from "@howells/fieldwork-sdk";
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
import { EXCLUDED_BY_DEFAULT, toolsFor } from "@howells/fieldwork-sdk/tools";
import { zyte } from "@howells/fieldwork-sdk/zyte";

const apiKey = "docs-build";

const adapters = [
  { adapter: exa({ apiKey }), label: "Exa" },
  { adapter: firecrawl({ apiKey }), label: "Firecrawl" },
  { adapter: tavily({ apiKey }), label: "Tavily" },
  { adapter: parallel({ apiKey }), label: "Parallel" },
  { adapter: perplexity({ apiKey }), label: "Perplexity" },
  { adapter: brave({ apiKey }), label: "Brave" },
  { adapter: serpapi({ apiKey }), label: "SerpApi" },
  { adapter: dataforseo({ apiKey }), label: "DataForSEO" },
  { adapter: browserbase({ apiKey }), label: "Browserbase" },
  { adapter: kernel({ apiKey }), label: "Kernel" },
  {
    adapter: kitesurf({
      apiKey: "0123456789abcdef0123456789abcdef:docs-build",
    }),
    label: "Kitesurf",
  },
  { adapter: llamaparse({ apiKey }), label: "LlamaParse" },
  { adapter: reducto({ apiKey }), label: "Reducto" },
  { adapter: zyte({ apiKey }), label: "Zyte" },
];

export interface Provider {
  label: string;
  /** The adapter's name: its factory, its subpath, and what `providerFor` returns. */
  name: string;
  supports: Readonly<Record<Capability, boolean>>;
}

export const PROVIDERS: Provider[] = adapters.map(({ adapter, label }) => {
  const web = fieldwork({ adapter });

  return { label, name: web.provider, supports: web.capabilities };
});

const SUMMARIES: Record<Capability, string> = {
  act: "A browser script, run once",
  answer: "A cited answer, in one call",
  browser: "A remote browser for Playwright",
  crawl: "Many pages from one starting URL",
  decide: "Closed questions, with probabilities",
  discover: "Entities that meet every condition",
  download: "A file's bytes, fetched by the provider",
  extract: "Named values from a page, by schema",
  images: "Images for a query",
  map: "Every URL on a site",
  monitor: "A query or page, checked on a schedule",
  parse: "A PDF or document as Markdown",
  product: "A product page and its variants",
  read: "A page as Markdown",
  readMany: "Many pages in one call",
  research: "A long research job you can resume",
  reverseImage: "The pages an image appears on",
  search: "Pages that answer a query",
  usage: "Credits used and left",
};

export interface CapabilityRow {
  name: Capability;
  summary: string;
  providers: string[];
}

export const CAPABILITY_ROWS: CapabilityRow[] = CAPABILITIES.map((name) => ({
  name,
  providers: PROVIDERS.flatMap((provider) =>
    provider.supports[name] ? [provider.label] : []
  ),
  summary: SUMMARIES[name],
}));

/** Distinct agent tools across every provider with every capability allowed. */
export const AGENT_TOOL_COUNT: number = new Set(
  adapters.flatMap(({ adapter }) =>
    toolsFor(fieldwork({ adapter }), {
      allow: [...EXCLUDED_BY_DEFAULT],
    }).map((tool) => tool.name)
  )
).size;
