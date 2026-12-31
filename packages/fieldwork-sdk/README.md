# Fieldwork

One API for searching the web, finding where an image appears, reading pages, extracting values, walking sites, answering and researching questions, finding entities, watching for changes, driving a browser, parsing documents and downloading files, across Exa, Firecrawl, Tavily, Parallel, Perplexity, Brave, SerpApi, DataForSEO, Browserbase, Kernel, Kitesurf, LlamaParse, Reducto and Zyte.

```sh
npm i @howells/fieldwork-sdk
```

```ts
import { fieldwork } from "@howells/fieldwork-sdk";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";

// Reads FIRECRAWL_API_KEY
const web = fieldwork({ adapter: firecrawl() });

const { results } = await web.search("TileBar Portmore Aqua 3x8");
const page = await web.read(results[0].url);
const product = await web.product(page.url); // variants, without a model
```

Swap the adapter to switch providers. Everything below the constructor stays the same, as long as the new provider offers the capability.

Read the [guides](https://fieldwork-sdk.dev/guides), [compare providers on saved tests](https://fieldwork-sdk.dev/compare) or follow the [MCP setup guide](https://fieldwork-sdk.dev/docs/mcp-server) for Claude Code, Codex and Cursor.

## Capabilities

Each instance has only the methods its provider offers, so a call the provider cannot serve does not compile. `fieldwork({ adapter: tavily() }).act(...)` is a type error, because Tavily has no browser. Untyped JavaScript gets a `FieldworkError` with code `Unsupported`, and no request is sent. Nothing falls back to another provider, and nothing is emulated: a provider without an answer endpoint has no `answer`, even though search plus a model could imitate one.

| Method | Exa | Firecrawl | Tavily | Parallel | Perplexity | Brave | SerpApi | DataForSEO | Browserbase | Kernel | Kitesurf | LlamaParse | Reducto | Zyte |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `search(query)` | yes | yes | yes | yes | yes | yes | yes | yes | yes |  |  |  |  |  |
| `images(query)` |  | yes | yes | yes |  | yes | yes | yes |  |  |  |  |  |  |
| `reverseImage(imageUrl)` |  |  |  |  |  |  | yes | yes |  |  |  |  |  |  |
| `read(url)` | yes | yes | yes | yes |  |  |  |  | yes | yes | yes |  |  |  |
| `readMany(urls)` | yes | yes | yes | yes |  |  |  |  |  |  |  |  |  |  |
| `extract(url, { schema })` | yes | yes |  | yes |  |  |  |  |  |  |  |  |  |  |
| `product(url)` |  | yes |  |  |  |  |  |  |  |  |  |  |  | yes |
| `map(url)` |  | yes | yes |  |  |  |  |  |  |  |  |  |  |  |
| `crawl(url)` |  | yes | yes |  |  |  |  |  |  |  |  |  |  |  |
| `answer(question)` | yes |  | yes | yes | yes | yes |  | yes |  |  |  |  |  |  |
| `research(question)` | yes | yes | yes | yes | yes |  |  |  |  |  |  |  |  |  |
| `discover(objective, { entityType, conditions })` |  |  |  | yes |  |  |  |  |  |  |  |  |  |  |
| `decide(context, questions)` |  |  |  | yes | yes |  |  |  |  |  |  |  |  |  |
| `act(code)` |  | yes |  |  |  |  |  |  |  | yes | yes |  |  |  |
| `browser.open()`, `browser.close(id)` |  | yes |  |  |  |  |  |  | yes | yes |  |  |  |  |
| `parse(document)` |  | yes |  |  |  |  |  |  |  |  |  | yes | yes |  |
| `download(url)` |  | yes |  |  |  |  |  |  | yes | yes |  |  |  |  |
| `monitor.create()`, `.get`, `.list`, `.delete`, `.events` | yes | yes |  | yes |  |  |  |  |  |  |  |  |  |  |
| `usage()` |  | yes | yes |  |  |  | yes | yes | yes |  |  |  |  |  |

`web.capabilities` and `web.supports("crawl")` report the same table at runtime.

- `answer` is a provider's own cited answer, returned in one call. `research` is a longer job of many steps, polled until it finishes.
- `discover` returns a list of entities, such as companies or products, and says with `matched` whether each one meets your conditions.
- `decide` answers closed questions about a context: yes or no, a choice, or a score on a rubric, each with a probability. Parallel's `decide` searches the live web and returns citations; Perplexity's `decide` judges only the given `context` (`citations` is empty), which suits pure-context checks such as verifying whether retrieved passages support a claim.
- `browser.open()` starts a remote browser and returns its CDP URL for Playwright or Puppeteer; `act(code)` runs one script in a fresh session; on Kernel it is a Playwright script with `page`, `context` and `browser` in scope, and what it returns comes back as `result`.
- `download` returns a file's bytes, its content type and the final URL after redirects, fetched through the provider's network. See [Downloading files](#downloading-files).
- `reverseImage` takes an image's URL and returns the pages it appears on. SerpApi (synchronous, across `"google_lens"`, `"google_reverse_image"`, `"bing_reverse_image"` and `"yandex_images"`) and DataForSEO (asynchronous Google Search by Image via `task_post`/`task_get` with `resume` and `priority`) offer it. Each match has `sourceUrl`, the page; `url` is the matched image when the provider returns one, and `kind` is `"exact"` or `"visual"` where the engine distinguishes them. See [Reverse image search](#reverse-image-search).
- `monitor` repeats a search or a page check on a schedule and reports what changed. Exa and Parallel monitors watch a query; Firecrawl monitors also watch specific pages (`urls`).

### Options

Options are typed per provider. An option means the same thing under the same name everywhere:

| Option | Meaning |
| --- | --- |
| `limit` | The most results or pages to return. |
| `includeDomains`, `excludeDomains` | Plain domains such as `example.com`. Options that take regular expressions or paths have their own names, such as Firecrawl's `includePaths`. |
| `publishedAfter`, `publishedBefore` | Dates as `YYYY-MM-DD`. |
| `recency` | `"hour"`, `"day"`, `"week"`, `"month"` or `"year"`, narrowed to what the provider supports. |
| `maxAge` | Seconds a cached copy may be old; `0` always fetches the page fresh. |
| `country` | An ISO 3166-1 code such as `"GB"`. |
| `language` | An ISO 639-1 code such as `"de"`. |
| `schema`, `prompt` | A JSON Schema or a Standard Schema such as Zod for structured output, and extraction instructions in plain words. |
| `query` | On `read`: return the passages that answer it as `excerpts`. On `reverseImage`: text to refine the search with. |
| `match` | On `reverseImage`: `"exact"` for pages showing the same image, `"visual"` for similar ones. |
| `content` | On `search`: include each result's page text. On `answer`: include each citation's page text (Exa). |
| `maxTokens`, `maxTokensPerResult` | On `search`: total and per-result token caps for returned passages (Brave with `content: true`, Perplexity). |
| `maxCharsPerResult` | On `search`, `read` and `readMany`: per-result character cap for returned excerpts or highlights (Exa, Parallel). |
| `maxCharsTotal` | On `search`, `read` and `readMany`: total character cap across returned excerpts (Parallel). |
| `maxContentChars` | On `read` and `readMany`: per-page character cap for full page `markdown` (Exa, Parallel). On `search`: the same cap for each result's `content` (Exa). |
| `continueFrom` | On `answer` and `research`: the `continuationId` of an earlier result, to ask a follow-up. |
| `maxBytes` | On `download`: the largest file accepted, in bytes. Defaults to, and may not exceed, the provider's ceiling. |
| `resume`, `interval` | On jobs: collect an earlier job by its id, and the milliseconds between status checks (unset: 500, doubling to 2000). |

Options only one provider has keep that provider's meaning and values, such as Tavily's `topic`, Exa's `category`, SerpApi's `engine`, Firecrawl's `proxy`, or DataForSEO's `engine` (`"google"`, `"google_news"`, `"bing"` on `search`; `"chatgpt"`, `"gemini"` on `answer`), `depth` (SERP parsing depth, 1 to 200), `location`, `locationCode`, `device`, `os`, `searchParam`, `loadAsyncAiOverview`, `resolvePoisonedResults` and `forceWebSearch` (DataForSEO defaults to US / `"en"` when location and language are omitted, and since 2026-12-21 restores poisoned Google results for the price of one more page unless `resolvePoisonedResults` is `false`). A combination a provider would reject or silently ignore, such as `includeDomains` with `excludeDomains` on Parallel, throws `InvalidRequest` before anything is sent.

### Structured output

`schema` takes a plain JSON Schema, or a Zod, Valibot or ArkType schema. Any library that implements Standard Schema with JSON Schema support works. Use the full `zod` package: `zod/mini` schemas do not write JSON Schema.

```ts
import { z } from "zod";

const page = await web.extract(url, {
  schema: z.object({ price: z.number(), title: z.string() }),
});
page.data; // { price: number; title: string }
```

Fieldwork turns the schema into the JSON Schema the provider reads, and checks the provider's output against your schema before returning it. Output that does not match throws `ProviderError` with the first paths that failed, such as `price: Invalid input: expected number, received string`. The error carries `jobId` when the call was a job. `data` and `output` are what your schema returns, so defaults and transforms apply.

A plain JSON Schema is sent as written and the output is not checked, so `data` is `unknown`: narrow it before reading it. Only a Standard Schema gives the result a type. Agent tools take plain JSON Schema only.

Providers differ in which keywords they accept; Exa reads draft 7 and the others draft 2020-12, and Fieldwork drops the `$schema` key. Tavily and Parallel accept only a subset, so keep schemas for them simple.

See [the variant price extraction example](https://fieldwork-sdk.dev/guides/extract-structured-data#prices) for a full script that extracts every variant and checks each name and price against the page.

## Results

Every result is normalized and keeps the provider's response in `raw`. Most also carry `meta`: the provider's `requestId`, `usage` (credits, US dollars, or counted units such as tokens) and `warnings`, when the provider returns them.

- `search` returns `{ results, answer, images, meta, raw }`. Every result has `url`. The provider may also supply `title`, `snippet`, `content`, `publishedAt`, `author`, `image`, `favicon` and `score`. Shopping, place, news, scholar and patent results set `kind` and carry `price`, `rating`, `reviewCount` and `place`.
- `reverseImage` returns `{ results, meta, raw }`. Each match has `sourceUrl` and, when the provider has them, `url` (the matched image), `thumbnailUrl`, `title`, `description`, `width`, `height` and `kind`.
- `read` returns a `Page`: `url`, `title`, `description`, `markdown`, `html`, `links`, `images`, `image` (the page's main image), `excerpts`, `summary`, `publishedAt`, `author`, `language`, `statusCode` and `screenshot`, as the provider has them. A page that answered 404 or 410 is not returned: `read` throws `NotFound` on every provider, and `readMany` lists the URL in `failed`.
- `readMany` returns `{ pages, failed }`. A URL that could not be read is listed in `failed` with the reason; `readMany` does not throw.
- `extract` returns `{ data, fields }`. `data` follows your schema; `fields` lists each field's citations when the provider returns them.
- `product` returns the selected product and a `variants` array. Each can have a `url`, `sku`, `mpn`, `gtin`, option `values`, `price` (`amount`, `currency`, `formatted`), `originalPrice`, `availability`, `inStock`, `images` and `properties`.
- `answer` returns `{ answer, output, citations, continuationId }`.
- `research` returns `{ id, status, output, sources, fields, continuationId }`. `output` follows your schema when you pass one, otherwise it is the report text.
- `crawl` returns `{ pages, failed, robotsBlocked, total }`.
- `download` returns `{ url, bytes, contentType, size, statusCode, etag, lastModified }`: `url` is the final URL, `bytes` a `Uint8Array` exactly as served, `contentType` the server's header unchanged. `etag` and `lastModified` come back from Browserbase and Kernel, which pass headers through.
- `parse` returns `{ id, markdown, pages, blocks, pageCount }`. With `blocks: true`, `blocks` lists the layout in reading order: each block's `page`, `type` (the provider's own word), `text` and `box`. With `wordBoxes: true` (LlamaParse and Reducto), blocks also carry `words` and table `cells`, each with its own box. LlamaParse also places each line: a block's `lines` and a cell's `lines` are `{ text, box }`, the text being the line's part of the block's or cell's text, Markdown included. A table's `words` and `lines` are its cells', in reading order. Reducto places no lines. LlamaParse also gives a cell that sits in several boxes each of them as `boxes`, with `box` enclosing them; marks a block read out of a page header or footer with `container: "header"` or `"footer"`; and, with `blocks` or `wordBoxes`, gives each page its `width` and `height` in points. With `pageImages: true` (LlamaParse), each page carries `image`, an address for a picture of the page that expires after about an hour; `parse({ resume: id, pageImages: true })` collects fresh addresses without the file: one request that reads the finished job, in under a second, with no new parse and no credits charged. LlamaParse draws no pictures of a spreadsheet (xlsx, xls, csv, ods and the like), so a spreadsheet's pages come back without `image`. LlamaParse does not publish how long it keeps a job's result; plan for 48 hours (its retention for parse caches and uploaded files) and treat `NotFound` on resume as a job that must be parsed again. Every box is `{ left, top, width, height }` in fractions of the page from its top-left corner, whatever units the provider used, so boxes from different providers line up.

A job that stopped early but produced output, for example on a credit or step limit, returns `status: "partial"` with `stopReason`. A job with no usable output throws `JobFailed`.

### Product extraction

Firecrawl reads the structured data a shop publishes. Use Zyte for specifications in the page itself. Its model reads the HTTP response without running JavaScript. Fieldwork makes one request and leaves variant links for you to follow.

```ts
import { fieldwork } from "@howells/fieldwork-sdk";
import { zyte } from "@howells/fieldwork-sdk/zyte";

const web = fieldwork({ adapter: zyte() }); // ZYTE_API_KEY
const product = await web.product(
  "https://www.deltafaucet.com/kitchen/product/9159-AR-DST.html"
);

product.sku; // The selected product
product.properties; // Ordered name and value pairs, including repeated names
product.variants; // Some rows have only a URL or a colour
```

Treat missing variant fields as unknown. Never copy the selected SKU or price onto another option. Zyte can return a prediction even for a category page. Fieldwork reports `NotFound` below [Zyte's recommended probability of 0.5](https://docs.zyte.com/zyte-api/usage/reference.html).

### Long jobs

Research, discovery, Firecrawl crawls and batch reads, Parallel extraction, DataForSEO reverse image search, and LlamaParse and Reducto parses are polled until they finish. A job status the provider does not document throws `ProviderError` with `jobId` at once, instead of polling until the timeout. Pass `timeout` and `signal` to bound or cancel any call.

When a job outlasts `timeout`, or `signal` stops the wait, the provider keeps running it and charging for it. The error carries the job's id as `jobId`; pass it back as `resume` to collect the result instead of starting another job:

```ts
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
}
```

### Monitors and browsers

`monitor` and `browser` are groups of methods:

```ts
const watch = await web.monitor.create({
  urls: ["https://www.tilebar.com/portmore-aqua"],
  query: "price or stock changes",
  schedule: { every: "day" },
  webhookUrl: "https://example.com/hooks/fieldwork",
});
const { events } = await web.monitor.events(watch.id);
await web.monitor.delete(watch.id);

const session = await web.browser.open();
// connect Playwright to session.cdpUrl
await web.browser.close(session.id);
```

A schedule is `{ every: "day" }`, `{ every: "6h" }` or `{ cron: "0 9 * * 1" }`. A schedule the provider cannot express throws `InvalidRequest`.

### Kitesurf

Set `KITESURF_API_KEY` to your Cloudflare account ID and a token with **Browser Run Write**, joined by a colon. Each call uses a fresh [Kitesurf](https://developers.cloudflare.com/browser-run/kitesurf/) browser.

```ts
import { fieldwork } from "@howells/fieldwork-sdk";
import { kitesurf } from "@howells/fieldwork-sdk/kitesurf";

const web = fieldwork({ adapter: kitesurf() });
const page = await web.read("https://frame.work/laptop13", {
  links: true,
  waitForSelector: "body",
});
```

Fieldwork converts the rendered HTML to Markdown. It uses the page’s main section when there is one clear `<main>` or `role="main"`, and otherwise removes site navigation from the body. `page.links` covers the whole snapshot. Pass `format: "raw"` for the full HTML in `page.rawHtml`. `page.meta?.usage?.units?.browser_ms` reports browser time in milliseconds when available.

For an interaction, `web.act(code)` takes a [JavaScript function expression](https://developers.cloudflare.com/browser-run/script/#run-a-script-on-kitesurf) such as `async ({ send }) => { await send("Page.navigate", { url: "https://example.com/" }); return "loaded" }`. Use `send` for Chrome DevTools Protocol commands. The script returns a JSON value in `result` or a failure message in `error`. The browser closes after the call.

### Downloading files

`download(url)` returns the file the URL serves, fetched through the provider's own network: the provider makes the request, and Fieldwork only decodes what it returns. Nothing fetches the file directly, not even a redirect.

```ts
const file = await web.download(
  "https://www.tilebar.com/media/wysiwyg/Certificates/EPD/EPD-Treveso-V3.pdf"
);
file.contentType; // "application/pdf"
const digest = await crypto.subtle.digest("SHA-256", file.bytes);
```

| Adapter | Ceiling | How | Cost |
| --- | --- | --- | --- |
| `firecrawl()` | 50 MiB | One scrape with `formats: ["rawBase64"]` and no parser. `maxAge: 0` skips Firecrawl's cache, which otherwise serves copies up to 2 days old. | 1 credit per file. |
| `kernel()` | 50 MiB | Playwright's request client in a new headless browser, which is then deleted. A file over the limit never leaves Kernel. | Browser seconds, as `meta.usage.units.uptime_ms`; 2 to 17 seconds observed. |
| `browserbase()` | 5 MB | Browserbase Fetch, one call per redirect, so the final URL is known. | One Fetch call per hop. |

A response that is not 2xx throws (`NotFound` for 404 and 410), a web page throws `NotAFile`, and a file over the limit throws `TooLarge`. Check `contentType` for anything narrower, such as "is this link really a PDF?". `download` is not an agent tool or MCP tool: a tool result cannot usefully carry tens of megabytes.

### Reverse image search

`reverseImage(imageUrl, options)` is SerpApi's. The image must be at a public `http` or `https` URL.

```ts
const web = fieldwork({ adapter: serpapi() });

const { results } = await web.reverseImage("https://example.com/chair.jpg", {
  match: "exact",
});
results[0].sourceUrl; // the page the image appears on
```

| `engine` | Reads | `kind` | Options |
| --- | --- | --- | --- |
| `google_lens` (default) | `exact_matches` and `visual_matches` | `"exact"` and `"visual"` | `match`, `query`, `country`, `language`, `noCache` |
| `google_reverse_image` | `image_results` and `visual_matches` | `"visual"` for `visual_matches`; absent for pages | `query`, `country`, `language`, `noCache` |
| `bing_reverse_image` | `pages_with_this_image` | `"exact"` | `limit` (sent as `count`, 1 to 150), `market`, `noCache` |
| `yandex_images` | "About the image" `image_results` | absent | `noCache` |

- `match` is Lens's `type`: `"exact"` is `exact_matches` and `"visual"` is `visual_matches`. Left out, Lens answers its default, which lists visual matches only, so ask for `"exact"` to get exact ones. The other engines cannot narrow by kind, so they refuse `match`.
- Lens applies `query` only to visual matches, so `query` with `match: "exact"` throws `InvalidRequest`.
- Only Bing has a result count. Lens, Google reverse image and Yandex refuse `limit` rather than cut the list after paying for it, as `images` does.
- Bing's `related_content` (similar images) is left out of `results`; it stays in `raw`. Yandex's "Similar images" tab names no source page, so it is not offered.
- Lens returns most exact matches' pages as Google redirect links (`google.com/goto?url=…`), whether or not `noCache` is set. The link is kept as received, and `meta.warnings` says how many there are; a GET on the link answers with a redirect to the page.
- `siteName` is the site's name as the engine shows it ("Mark D. Sikes", "Architectural Digest") and `publishedAt` the page's date, where Lens gives one. Both help tell an original source from a copy.

## Choosing a provider per capability

`router` sends each capability to exactly one adapter:

```ts
import { fieldwork, router } from "@howells/fieldwork-sdk";
import { brave } from "@howells/fieldwork-sdk/brave";
import { exa } from "@howells/fieldwork-sdk/exa";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";
import { parallel } from "@howells/fieldwork-sdk/parallel";

const web = fieldwork({
  adapter: router({
    search: brave(),
    read: firecrawl(),
    product: firecrawl(),
    answer: parallel(),
    research: exa(),
  }),
});
```

A capability without a route is unsupported. A route to an adapter that lacks the capability is a type error and throws when the router is built. For routes known only at run time, such as from flags or configuration, `runtimeRouter(routes)` makes the same check when it is called.

## Errors

Every failure is a `FieldworkError`. It carries:

- `code`, one of the codes below;
- `provider` and the HTTP `status`;
- `retryable`: whether repeating the same call can succeed;
- `retryAfter`, in seconds, when the provider sent one;
- `jobId`, when a job had already started;
- `meta`, when the provider billed the call before it failed: the usage it reported, in the shape a result's `meta` has, such as `meta.usage.credits` for a Firecrawl download that reached a web page;
- the provider's response, as `cause`.

`error.toJSON()` returns these fields without the provider's response or `meta`.

| Code | What happened | What to do |
| --- | --- | --- |
| `Unsupported` | The provider does not offer this capability. | Use an adapter that does. Nothing was sent. |
| `Unauthorized` | The key is missing, wrong or not allowed. | Fix the key. Repeating does not help. |
| `RateLimited` | A rate or plan limit was reached. | Wait `retryAfter` seconds, then repeat. |
| `NotFound` | The page, product or job does not exist. | Check the URL or id. |
| `InvalidRequest` | The input was refused, by Fieldwork or by the provider. | Correct the input; the message says what is wrong. |
| `JobFailed` | The job ended without a result. | Start a new job if needed; resuming fails again. |
| `Timeout` | The call or job outlasted its time. | With `jobId`, pass it as `resume`. Without one, repeat when `retryable` is true. |
| `Aborted` | `signal` cancelled the call. | With `jobId`, the job may still be running; pass it as `resume`. |
| `TooLarge` | A downloaded file is larger than `maxBytes` or the provider's ceiling. | Raise `maxBytes`, up to the ceiling, or use a provider with a higher one. |
| `NotAFile` | A download reached a web page (HTML), not a file. | Use `read` for pages; the link is not the file it looked like. |
| `ProviderError` | Any other provider failure. | Repeat when `retryable` is true (5xx and network failures). |

An error with a `jobId` is never `retryable`, because repeating the call would start and charge for a second job. Nor is a failure, other than a rate limit, of the request that starts a job, session or monitor: the provider may already have started it, so check before repeating.

### Retries

Fieldwork repeats a request that fails in a way that can succeed on repeat, twice by default, before throwing: a rate limit, a 5xx or a dropped connection. It waits as long as the provider's `retry-after` asks, up to 30 seconds, or backs off from half a second with jitter. A provider that asks for a longer wait gets the `RateLimited` error at once, with `retryAfter` set.

A request that starts a job, session or monitor, or runs a browser script, is repeated only after a rate limit. After a 5xx the provider may already have started it, and a second attempt could charge twice. `timeout` bounds the whole call, retries included: a wait that would outlast it throws the error at once. `signal` stops the wait between attempts.

```ts
const web = fieldwork({ adapter: exa({ retries: 4 }) }); // every call
await web.search("tiles", { retries: 0 }); // this call only
```

## Best images

`@howells/fieldwork-sdk/image` returns the images on a page, best first, each at its largest known URL. It reads the page through your instance's `read` and renders it through its `act`, so every request goes through the provider; Fieldwork fetches nothing itself. The instance needs a `read` that returns raw HTML with `format: "raw"` and an `act` that runs a Playwright script. Kernel provides both. A router can also read with Browserbase or Kitesurf and render with Kernel. An instance without a raw `read` and an `act` fails to compile, and one whose `act` is not Kernel's (Firecrawl's runs no Playwright script) throws `Unsupported` before any call, unless `render` is `"never"`.

```ts
import { fieldwork } from "@howells/fieldwork-sdk";
import { bestImages } from "@howells/fieldwork-sdk/image";
import { kernel } from "@howells/fieldwork-sdk/kernel";

const web = fieldwork({ adapter: kernel() });
const { images } = await bestImages(web, "https://shop.example/linen-shirt", {
  limit: 5,
});
images[0]; // { url, verified, variants, width, height, measured, sources: ["img", "srcset"], score }
```

It finds images named by og:image and twitter:image, JSON-LD, `img` (src, srcset and lazy-loading attributes such as `data-src`), `picture` sources, `noscript` fallbacks and inline background images. A srcset's entries, an image's lazy attributes and its placeholder are one entry: the largest is `url` and the others are `variants`.

Each image is then resolved to its largest original by the URL patterns of its image CDN: Condé Nast, Cloudinary, Cloudflare Images, Fastly IO, Shopify, Sanity, imgix, WordPress, Squarespace, Contentful, Prismic, Bunny, ImageKit, Storyblok, Builder and SpeedSize, and the usual resize parameters (`w`, `h`, `width`, `q` and the like) on any other host. A pattern strips resize parameters and size suffixes, or rewrites the URL to the master or original path. Resolution never fetches, so a URL a pattern built is a guess: it comes back with `verified: false`, and the page's own URL is first in `variants` to fall back to. `resolveOriginal(url)` is the same resolution on its own.

`render` says when the page is rendered in the provider's browser, which finds images only JavaScript loads and measures real sizes:

- `"auto"`, the default: read the HTML first, and render only when the read finds no image, its top pick has no size, or the top pick leads the next by less than 1.2×.
- `"never"`: read only.
- `"always"`: render without reading.

The render loads the page, notes its largest contentful paint before scrolling, scrolls in steps to wake lazy loading (8 seconds at most), collects the images with their rendered boxes, and loads the originals of the 12 likeliest as images to read their natural size (5 seconds at most); the whole script is limited to 90 seconds. A page whose own scripts keep the browser busy, as ads, trackers and chat widgets can, stops answering the script; each call into the page gets 10 seconds past its own cap, then the render fails with "the page stopped responding". A page that fails in the browser (it stops responding, times out or crashes the tab) is rendered once more with other sites' scripts blocked, which keeps ads, trackers and chat widgets out; the result's `meta.warnings` says so. Scripts are blocked only then, since some sites serve their own code from another domain and render nothing without it. An image that loaded has `measured: true` and its real size. After a render every `url` is one the page showed or one that loaded: a CDN original that did not load gives way to the page's own URL.

Images rank by area, weighted towards the largest contentful paint (`"lcp"` in `sources`), figures, images with alt text and images the page names for sharing. After an HTML read, the area is the declared size, or the size named in the CDN's URL (Sanity and Storyblok). On a rendered page, it is the largest box shown, and an image counts for less the further it runs below the first screen. Images in the site's header, nav or footer, SVGs (by a `.svg` path; `data:` URLs are never kept), and images whose known size is under 100 pixels on a side (icons, badges, small logos, 1×1 tracking pixels), are left out.

`timeout` bounds the read and the render together in milliseconds, `signal` cancels both, and `retries` applies to each, as on any call.

The `find_images` tool runs `bestImages` with `url`, `limit` and `render`. `toolsFor` makes it only when the instance's `read` returns raw HTML (Browserbase, Kernel or Kitesurf) and its `act` runs the render script (Kernel). It is not left out with `act`: it runs only its own script.

`rendered` says whether the page was rendered. `raw` holds each call's response, as `raw.read` and `raw.act`, a list with one entry per render; `meta` adds up the usage of every call, and keeps `requestId` only when one call ran. A page that answers 404 or 410 throws `NotFound`, and any other error status or an empty page throws `ProviderError`, with the `meta` of the calls so far, so an empty `images` always means the page has no images. For the same reason, a page with no images that is a bot check (Cloudflare's "Just a moment", a PerimeterX or DataDome captcha, or a reCAPTCHA or hCaptcha under a title that asks for a check), an "Access Denied" page or a consent wall throws `ProviderError` naming which, read or rendered. Under `"auto"`, a render that fails after a read that found images returns the read's images with `rendered: false` and the failure, a `FieldworkError`, as `renderError`; `meta` still counts the render. A render that fails anywhere else throws, with the usage so far.

`collectImages(document, baseUrl, probe?)` is the collector on its own: give it any DOM document and it returns every candidate it finds; in a rendered page, `probe` lays out each element. `collectImagesSource` is its source for a page script: an expression that evaluates to `collectImages`, with everything it calls defined beside it and nothing else in scope. `resolveOriginal` is one self-contained function, so `resolveOriginal.toString()` runs in a page the same way. `rankImages(candidates, measured?)` groups and ranks candidates as `bestImages` does; pass the natural sizes you measured, by URL, as `measured`, with `null` for a URL the browser could not load, which leaves that image out.

## Agent tools

`@howells/fieldwork-sdk/tools` turns an instance into tool definitions for a model, one per capability or group method: `search_web`, `search_images`, `search_by_image`, `read_page`, `read_pages`, `extract_values`, `read_product`, `find_images`, `map_site`, `crawl_site`, `answer_question`, `research_question`, `find_entities`, `make_decisions`, `parse_document`, `check_usage`, `run_browser_script`, `open_browser`, `close_browser`, `create_monitor`, `get_monitor`, `list_monitors`, `delete_monitor` and `list_monitor_events`. Each tool has:

- a description that says when to use it and which tool to use instead;
- a JSON Schema input that lists only the options its provider supports;
- an output schema;
- MCP annotations.

`execute(input)` checks the input, calls the capability, and returns the result without `raw`, with long text cut to a shared budget of 20,000 characters. Set `toolsFor(web, { maxCharacters })` for a different default, or pass a positive integer `maxCharacters` in any tool call to override it. This is a tool-shaping option and never reaches the provider. Stdio uses `--max-characters` for its default. The HTTP gateway and remote MCP default to 20,000 and accept at most 200,000 per call; larger values fail with `InvalidRequest` before a provider is called. This cap leaves room for JSON escaping and MCP's two copies of the result under Vercel's 4.5 MB response limit; oversized encoded results are also refused with `InvalidRequest`.

For large public PDFs, call `parse_document({ url, provider: "llamaparse" })` or select `reducto`. The SDK takes `web.parse({ url })` with either adapter; each provider fetches the document directly. Use `name` and `contentBase64` for inline tool input, or `name` and `data` in the SDK; combine neither with `url`. Firecrawl's parse endpoint accepts uploaded bytes only: use `read_page` (SDK `read`) for public document URLs. The gateway limits JSON bodies to 2 MiB, below Vercel's 4.5 MB request limit; base64 inflates files by about one third, leaving less than 1.5 MiB for an inline file. Oversized requests return HTTP 413 with `InvalidRequest` and the URL alternative.

Every cut keeps the inline `[cut: N of M characters shown]` note and adds top-level `truncated: [{ path, shown, length }]`, with one entry per cut field (for example `markdown` or `results[2].text`). `shown` excludes the note; `length` is the original JavaScript string length. `truncated` is absent when nothing was cut. Text of 500 characters or fewer is never cut and spends none of the budget. Check `truncated` before treating a page or extracted value as complete.

`read_pages` gives excerpts and summaries priority, then shares the remaining text budget evenly across long Markdown bodies. Longer pages receive any space shorter ones leave unused. A page can still show no body text if the budget runs out. Check `truncated` and any excerpts before requesting it again.

```ts
import { toolsFor } from "@howells/fieldwork-sdk/tools";
import { jsonSchema, tool } from "ai";

const tools = Object.fromEntries(
  toolsFor(web).map((t) => [
    t.name,
    tool({
      description: t.description,
      inputSchema: jsonSchema(t.inputSchema),
      execute: (input, { abortSignal }) =>
        t.execute(input, { signal: abortSignal }),
    }),
  ])
);
```

Exa extraction refuses JSON Schema `type` arrays (including nullable unions) with `InvalidRequest` and the schema path before sending. Tavily research requires `properties`, a single supported type and a description for every property, nested `properties` for objects, and `items` for arrays. Its supported types are object, string, integer, number and array; unsupported shapes fail with `InvalidRequest` before sending. Fieldwork never rewrites the caller's schema. Parallel supports nullable unions.

Tools that start remote browsers or create lasting, billed resources are left out unless you allow them: `toolsFor(web, { allow: ["act", "browser", "monitor"] })`. `toolError(error)` formats an error for a model.

To offer several providers under one tool name, such as keyword search (`brave`) and semantic search (`exa`) under `search_web`, use `toolCatalog(clients, { defaults })`:

```ts
import { fieldwork } from "@howells/fieldwork-sdk";
import { brave } from "@howells/fieldwork-sdk/brave";
import { exa } from "@howells/fieldwork-sdk/exa";
import { toolCatalog } from "@howells/fieldwork-sdk/tools";

const { tools } = toolCatalog(
  [fieldwork({ adapter: exa() }), fieldwork({ adapter: brave() })],
  { defaults: { search: "exa" } }
);
```

Multi-provider tools advertise a `provider` enum with per-provider `oneOf` option branches and query-style guidance in `search_web`'s description; single-provider tools keep their plain schema. Fieldwork never substitutes another provider on error.

For MCP clients such as Claude, Cursor and Codex, [`@howells/fieldwork-mcp`](https://www.npmjs.com/package/@howells/fieldwork-mcp) serves these tools over stdio; see the [MCP setup guide](https://fieldwork-sdk.dev/docs/mcp-server).

## The provider's own API

`web.raw.request(method, path, options)` calls the provider's HTTP API with authentication applied, for anything Fieldwork does not wrap. It returns the response's JSON as a `JsonValue`, unchecked; parse it before reading it:

```ts
const check = await fieldwork({ adapter: firecrawl() }).raw.request(
  "GET",
  `/monitor/${monitorId}/checks/${checkId}`
);
```

On a router, `raw` is keyed by provider name.

## Keys

| Adapter         | Environment variable                    |
| --------------- | --------------------------------------- |
| `exa()`         | `EXA_API_KEY`                           |
| `firecrawl()`   | `FIRECRAWL_API_KEY`                     |
| `tavily()`      | `TAVILY_API_KEY`                        |
| `parallel()`    | `PARALLEL_API_KEY`                      |
| `perplexity()`  | `PERPLEXITY_API_KEY`                    |
| `brave()`       | `BRAVE_API_KEY`                         |
| `serpapi()`     | `SERPAPI_API_KEY`                       |
| `dataforseo()`  | `DATAFORSEO_API_KEY` (`login:password`) |
| `browserbase()` | `BROWSERBASE_API_KEY`                   |
| `kernel()`      | `KERNEL_API_KEY`                        |
| `kitesurf()`    | `KITESURF_API_KEY` (`accountId:token`)  |
| `llamaparse()`  | `LLAMA_CLOUD_API_KEY`                   |
| `reducto()`     | `REDUCTO_API_KEY`                       |
| `zyte()`        | `ZYTE_API_KEY`                          |

Pass `apiKey` (and Browserbase's `projectId`) to override, and `fetch` to supply your own. Requests follow redirects only within the provider's origin; a redirect to any other host, scheme or port fails before the key is sent there.

ESM only, Node 22 or later. The dependencies are Zod, Turndown for browser Markdown, and domino for parsing HTML.
