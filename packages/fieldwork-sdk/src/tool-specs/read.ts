import { findImages } from "../tools/images.js";
import {
  PAGE_URL,
  chunksPerSource,
  country,
  limit,
  maxAge,
  maxAgeAtLeast600,
  maxCharsPerResult,
  maxCharsTotal,
  maxContentChars,
  resume,
  schemaField,
  stealth,
  urlField,
} from "./fields.js";
import {
  BEST_IMAGES_OUTPUT,
  CRAWL_OUTPUT,
  EXTRACT_OUTPUT,
  MAP_OUTPUT,
  PAGES_OUTPUT,
  PAGE_OUTPUT,
  PRODUCT_OUTPUT,
} from "./outputs.js";
import { choice, flag, list, text, url, whole } from "./schema.js";
import type { Field, ProviderName, Spec } from "./types.js";

/** Providers whose read takes `query`, to return the passages of a page that answer it. */
const QUERY_READERS: readonly ProviderName[] = [
  "exa",
  "firecrawl",
  "tavily",
  "parallel",
];

const query: Field = {
  name: "query",
  providers: QUERY_READERS,
  schema: text(
    "Also return the passages of each page that answer this, as excerpts."
  ),
};

/**
 * The tools that read pages: `read_page`, `read_pages`, `extract_values`,
 * `read_product`, `map_site` and `crawl_site`. Firecrawl runs `read_pages` and
 * `crawl_site` as jobs, so they take `resume` with it.
 */
export const READ_SPECS: Spec[] = [
  {
    capability: "read",
    description:
      "Read one web page and return its title and its text as Markdown. Use when you have a URL and need what the page says. Do not use to pull specific values into a structure (use extract_values), to read several pages (use read_pages), or to read many pages of one site (use crawl_site).",
    destructive: false,
    fields: [
      urlField(PAGE_URL),
      query,
      maxCharsPerResult(["exa", "parallel"]),
      maxCharsTotal(["parallel"]),
      maxContentChars(["exa", "parallel"]),
      chunksPerSource(5, "Requires query."),
      maxAge(["exa", "firecrawl"]),
      maxAgeAtLeast600(),
      country(["browserbase"], "Fetch the page through a proxy in"),
      stealth(["kernel"]),
      {
        name: "format",
        providers: ["kitesurf"],
        schema: choice(
          "Return Markdown (default) or the rendered HTML in rawHtml.",
          ["markdown", "raw"]
        ),
      },
      {
        name: "links",
        providers: ["kitesurf"],
        schema: flag("Also return the links from the same rendered page."),
      },
      {
        name: "waitForSelector",
        providers: ["kitesurf"],
        schema: text(
          "Wait for a CSS selector to appear before reading the page."
        ),
      },
    ],
    idempotent: true,
    name: "read_page",
    output: PAGE_OUTPUT,
    positional: ["url"],
    readOnly: true,
    title: "Read a page",
  },
  {
    capability: "readMany",
    description:
      "Read several web pages in one call and return each page's title and text as Markdown. URLs that could not be read come back in failed; the call still succeeds. Use when you have a list of URLs. Do not use for one page (use read_page) or to follow links across a site (use crawl_site).",
    destructive: false,
    fields: [
      {
        name: "urls",
        required: true,
        schema: list(
          url("A page's full URL, including https://."),
          "The pages' full URLs, including https://.",
          { minItems: 1 }
        ),
      },
      query,
      maxCharsPerResult(["exa", "parallel"]),
      maxCharsTotal(["parallel"]),
      maxContentChars(["exa", "parallel"]),
      chunksPerSource(5, "Requires query."),
      maxAge(["exa", "firecrawl"]),
      maxAgeAtLeast600(),
      resume(["firecrawl"]),
    ],
    idempotent: true,
    name: "read_pages",
    output: PAGES_OUTPUT,
    positional: ["urls"],
    readOnly: true,
    title: "Read several pages",
  },
  {
    capability: "extract",
    description:
      "Read one web page and return the values a JSON Schema asks for, such as dimensions, materials or prices. Use when you have a URL and know which fields you need. Do not use when you need the whole page text (use read_page), or when the values are spread across several sites (use research_question).",
    destructive: false,
    fields: [
      urlField(PAGE_URL),
      schemaField(
        'A JSON Schema object describing the values to return, such as {"type":"object","properties":{"width":{"type":"string"}}}.',
        undefined,
        true
      ),
      {
        name: "prompt",
        schema: text(
          "What to extract, in plain words, when the schema alone is not enough."
        ),
      },
      maxAge(["exa", "firecrawl"]),
      country(["parallel"], "Search from"),
      resume(["parallel"]),
    ],
    idempotent: true,
    name: "extract_values",
    output: EXTRACT_OUTPUT,
    positional: ["url"],
    readOnly: true,
    title: "Extract values from a page",
  },
  {
    capability: "product",
    description:
      "Read a product page's structured data and return the product with its variants: SKUs, option values such as color or size, prices, stock and images. No model reads the page, so it returns only what the page publishes. Use on one product page. Do not use on category or search pages, or for details the page's structured data does not carry (use extract_values).",
    destructive: false,
    fields: [urlField(PAGE_URL), maxAge(["firecrawl"])],
    idempotent: true,
    name: "read_product",
    output: PRODUCT_OUTPUT,
    positional: ["url"],
    readOnly: true,
    title: "Read a product page",
  },
  {
    capability: "read",
    description:
      "Find a page's images, best first: the largest, most prominent content images, each at its largest known original URL, with its size when known. Leaves out SVGs, images in the site's header, nav or footer, and images known to be under 100 pixels on a side, such as icons and tracking pixels. Use when you need a page's main image or its photos. Do not use to find pictures of a subject across the web (use search_images), or for where an image appears (use search_by_image).",
    destructive: false,
    fields: [
      urlField(PAGE_URL),
      {
        name: "limit",
        schema: whole(
          "The most images to return. Leave out for every image found.",
          1
        ),
      },
      {
        name: "render",
        schema: choice(
          "auto (the default) reads the page's HTML and renders it in a browser only when that leaves no image or no clear best one; never only reads the HTML; always renders, which finds images JavaScript loads and measures real sizes, and is slower.",
          ["auto", "never", "always"]
        ),
      },
    ],
    idempotent: true,
    name: "find_images",
    operation: findImages,
    output: BEST_IMAGES_OUTPUT,
    positional: ["url"],
    readOnly: true,
    title: "Find a page's images",
  },
  {
    capability: "map",
    description:
      "List the URLs of a website without reading the pages. Use to find which pages a site has before reading some of them. Do not use when you need page text (use read_page or crawl_site).",
    destructive: false,
    fields: [
      urlField("The site's address, such as https://example.com."),
      limit("The most URLs to return.", 5000, ["firecrawl", "tavily"]),
    ],
    idempotent: true,
    name: "map_site",
    output: MAP_OUTPUT,
    positional: ["url"],
    readOnly: true,
    title: "List a site's pages",
  },
  {
    capability: "crawl",
    description:
      "Start at a URL, follow links within the site and return the text of every page reached, up to limit. Slower and costlier than reading single pages. Use when you need the content of many pages from one site. Do not use for one page (use read_page), or when you only need the list of URLs (use map_site).",
    destructive: false,
    fields: [
      urlField("The page to start from, including https://."),
      limit("The most pages to read.", 100, ["firecrawl", "tavily"]),
      resume(["firecrawl"]),
    ],
    idempotent: false,
    name: "crawl_site",
    output: CRAWL_OUTPUT,
    positional: ["url"],
    readOnly: true,
    title: "Crawl a site",
  },
];
