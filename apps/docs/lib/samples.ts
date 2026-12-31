// The home page's code samples. Each provider's hero sample calls only methods
// that provider offers; the check below proves it against the SDK at build time.

import { CAPABILITIES } from "@howells/fieldwork-sdk";

import { PROVIDERS } from "./capabilities";

const imports = (factory: string) =>
  `import { fieldwork } from "@howells/fieldwork-sdk";
import { ${factory} } from "@howells/fieldwork-sdk/${factory}";

const web = fieldwork({ adapter: ${factory}() });
`;

export interface HeroSample {
  label: string;
  code: string;
}

export const HERO_SAMPLES: HeroSample[] = [
  {
    code: `${imports("exa")}
const { results } = await web.search("Framework Laptop 13 specs");
const page = await web.read(results[0].url);
const report = await web.research("Does the Framework Laptop 13 support USB4?");

page.markdown;     // the page as Markdown
report.sources;    // the pages the report cites
report.raw;        // Exa's own response`,
    label: "Exa",
  },
  {
    code: `${imports("firecrawl")}
const { results } = await web.search("Framework Laptop 13 specs");
const page = await web.read(results[0].url);
const product = await web.product(page.url);

page.markdown;     // the page as Markdown
product.variants;  // sku, values, price, availability, images
product.raw;       // Firecrawl's own response`,
    label: "Firecrawl",
  },
  {
    code: `${imports("tavily")}
const { results } = await web.search("Framework Laptop 13 specs");
const site = await web.map("https://frame.work");
const reply = await web.answer("Does the Framework Laptop 13 support USB4?");

site.links;        // URLs found on the site
reply.citations;   // the sources the answer cites
reply.raw;         // Tavily's own response`,
    label: "Tavily",
  },
  {
    code: `${imports("parallel")}
const { results } = await web.search("Framework Laptop 13 specs");
const page = await web.read(results[0].url);
const reply = await web.answer("Does the Framework Laptop 13 support USB4?");

page.markdown;     // the page as Markdown
reply.citations;   // the sources the answer cites
reply.raw;         // Parallel's own response`,
    label: "Parallel",
  },
  {
    code: `${imports("perplexity")}
const { results } = await web.search("Framework Laptop 13 specs");
const reply = await web.answer("Does the Framework Laptop 13 support USB4?");
const report = await web.research("Which repairable laptops support USB4?");

reply.citations;   // the sources the answer cites
report.sources;    // the pages the report cites
report.raw;        // Perplexity's own response`,
    label: "Perplexity",
  },
  {
    code: `${imports("brave")}
const { results } = await web.search("Framework Laptop 13 specs");
const images = await web.images("Framework Laptop 13");
const reply = await web.answer("Does the Framework Laptop 13 support USB4?");

images.results;    // each image and the page it is on
reply.citations;   // the sources the answer cites
reply.raw;         // Brave's own response`,
    label: "Brave",
  },
  {
    code: `${imports("serpapi")}
const { results } = await web.search("Framework Laptop 13 specs");
const images = await web.images("Framework Laptop 13");
const usage = await web.usage();

results[0].kind;   // "web", "shopping", "place" and so on
usage.remaining;   // credits left this period
usage.raw;         // SerpApi's own response`,
    label: "SerpApi",
  },
  {
    code: `${imports("dataforseo")}
const { results } = await web.search("Framework Laptop 13 specs");
const matches = await web.reverseImage("https://frame.work/laptop13.jpg");
const reply = await web.answer("Does the Framework Laptop 13 support USB4?");

matches.results;   // the pages the image appears on
reply.citations;   // the sources the answer cites
reply.raw;         // DataForSEO's own response`,
    label: "DataForSEO",
  },
  {
    code: `${imports("browserbase")}
const { results } = await web.search("Framework Laptop 13 specs");
const page = await web.read(results[0].url);
const session = await web.browser.open();

page.markdown;     // the page as Markdown
session.cdpUrl;    // connect Playwright here
session.raw;       // Browserbase's own response

await web.browser.close(session.id);`,
    label: "Browserbase",
  },
  {
    code: `${imports("kernel")}
const page = await web.read("https://frame.work/laptop13");
const run = await web.act(\`
  await page.goto("https://frame.work/laptop13");
  return await page.title();
\`);
const session = await web.browser.open();

page.markdown;     // the page after its JavaScript runs
run.result;        // what the script returned
session.raw;       // Kernel's own response

await web.browser.close(session.id);`,
    label: "Kernel",
  },
  {
    code: `${imports("kitesurf")}
const page = await web.read("https://frame.work/laptop13", {
  links: true,
  waitForSelector: "body",
});

page.markdown;     // the page after JavaScript runs
page.links;        // links from the same snapshot
page.raw;          // Cloudflare's own response`,
    label: "Kitesurf",
  },
  {
    code: `${imports("zyte")}
const product = await web.product(
  "https://www.deltafaucet.com/kitchen/product/9159-AR-DST.html"
);

product.sku;         // the selected product
product.properties;  // specifications in source order
product.variants;    // each option's own details and link`,
    label: "Zyte",
  },
];

for (const sample of HERO_SAMPLES) {
  const provider = PROVIDERS.find((entry) => entry.label === sample.label);

  if (provider === undefined) {
    throw new Error(`hero sample references unknown provider ${sample.label}`);
  }

  for (const match of sample.code.matchAll(/\bweb\.(?<method>\w+)\b/gu)) {
    const capability = CAPABILITIES.find(
      (name) => name === match.groups?.method
    );

    if (capability === undefined || !provider.supports[capability]) {
      throw new Error(
        `hero sample for ${sample.label} calls unsupported web.${match.groups?.method ?? ""}`
      );
    }
  }
}

export const HONEST_SAMPLE = `
const web = fieldwork({ adapter: tavily() });

// @ts-expect-error Tavily has no browser
await web.act(script);

try {
  await web.crawl("https://frame.work");
} catch (error) {
  if (error instanceof FieldworkError) {
    error.code;       // "RateLimited"
    error.retryable;  // true
    error.retryAfter; // 30
  }
}`;

export const RESUME_SAMPLE = `
try {
  return await web.research(question, { timeout: 60_000 });
} catch (error) {
  if (
    error instanceof FieldworkError &&
    error.code === "Timeout" &&
    error.jobId
  ) {
    return await web.research(question, { resume: error.jobId });
  }
  throw error;
}`;

export const CODE_SURFACE_SAMPLE = `
const { output, sources } =
  await web.research(
    "Does Framework 13 have USB4?"
  );`;

export const TOOLS_SURFACE_SAMPLE = `
const tools = toolsFor(web);
tools.map((t) => t.name);
// search_web, read_page, extract_values…
// only what web's provider offers`;

export const MCP_SURFACE_SAMPLE = `$ npx -y @howells/fieldwork-mcp \\
  --search exa,brave \\
  --read firecrawl \\
  --research exa`;

export const HTTP_SURFACE_SAMPLE = `$ curl $FIELDWORK_URL/api/v1/tools/search_web \\
  -H "authorization: Bearer $FIELDWORK_AGENT_KEY" \\
  -H "content-type: application/json" \\
  -d '{"query":"USB4 laptops"}'`;
