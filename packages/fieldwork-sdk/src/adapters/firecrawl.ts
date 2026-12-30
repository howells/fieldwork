// The Firecrawl adapter: calls Firecrawl's v2 REST API with `fetch` and returns normalized results.
// Options and operation types are in firecrawl/options.ts, request bodies in firecrawl/request.ts, result mapping in firecrawl/response.ts, response schemas in firecrawl/shapes.ts.

import * as z from "zod/mini";

import { defineAdapter } from "../adapter.js";
import { FieldworkError } from "../errors.js";
import { createRawClient, requireKey, segment } from "../http.js";
import type { RawClient } from "../http.js";
import { runJob, startJob } from "../job.js";
import { checkOutput, jsonSchemaOf } from "../schema.js";
import type { CallOptions } from "../types.js";
import { callSettings, compact, presentPage } from "../util.js";
import { batching } from "./firecrawl/batch.js";
import { downloadFile } from "./firecrawl/download.js";
import { firecrawlMonitor } from "./firecrawl/monitor.js";
import type {
  FirecrawlConfig,
  FirecrawlExtractOptions,
  FirecrawlOperations,
  FirecrawlPageSettings,
  FirecrawlResearchOptions,
} from "./firecrawl/options.js";
import {
  imagesBody,
  mapBody,
  pageBody,
  scrapeTimeout,
  parseForm,
  REPORT_GRACE_MS,
  readFormats,
  researchBody,
  searchBody,
} from "./firecrawl/request.js";
import {
  imagesResult,
  noProductReason,
  pageMeta,
  parseResult,
  researchResult,
  researchState,
  searchResult,
  toPage,
  toProduct,
  usageResult,
} from "./firecrawl/response.js";
import { browsing } from "./firecrawl/session.js";
import {
  AgentRun,
  MapResponse,
  ParseResponse,
  RunStart,
  ScrapeResponse,
  SearchResponse,
  UsageResponse,
} from "./firecrawl/shapes.js";
import { provider } from "./firecrawl/shared.js";

export type {
  FirecrawlAction,
  FirecrawlActOptions,
  FirecrawlBrowserOptions,
  FirecrawlConfig,
  FirecrawlCrawlOptions,
  FirecrawlExtractOptions,
  FirecrawlFormat,
  FirecrawlImagesOptions,
  FirecrawlMapOptions,
  FirecrawlMonitorOptions,
  FirecrawlOperations,
  FirecrawlPageOptions,
  FirecrawlPageSettings,
  FirecrawlParseOptions,
  FirecrawlParser,
  FirecrawlPdfParser,
  FirecrawlReadManyOptions,
  FirecrawlReadOptions,
  FirecrawlReadSettings,
  FirecrawlResearchOptions,
  FirecrawlSearchOptions,
  FirecrawlSessionSettings,
} from "./firecrawl/options.js";

/** Scrapes one URL with the formats and page settings given. */
const scrape = async (
  raw: RawClient,
  url: string,
  formats: unknown[],
  settings: FirecrawlPageSettings,
  call: CallOptions
) => {
  const response = await raw.request("POST", "/scrape", {
    ...call,
    body: compact({
      formats,
      timeout: scrapeTimeout(call.timeout),
      url,
      ...pageBody(settings),
    }),
  });

  const body = z.parse(ScrapeResponse, response);

  return { body, data: body.data, response };
};

/** `read`, `extract` and `product`: one scrape each. */
const scraping = (
  raw: RawClient
): Pick<FirecrawlOperations, "extract" | "product" | "read"> => ({
  async extract<T>(url: string, options: FirecrawlExtractOptions<T>) {
    const { call, rest: o } = callSettings(options);
    const { schema, prompt, ...page } = o;

    const { body, response, data } = await scrape(
      raw,
      url,
      [compact({ prompt, schema: jsonSchemaOf(schema), type: "json" })],
      page,
      call
    );

    // A 404 or 410 page's text would yield invented values, so it fails as read does.
    presentPage(provider, { ...toPage(data, url), raw: response });

    if (data.json === undefined) {
      const why = data.warning.text;
      throw new FieldworkError(
        "ProviderError",
        `firecrawl returned no JSON for ${url}${why === undefined ? "" : `: ${why}`}`,
        { cause: response, provider }
      );
    }

    return compact({
      data: await checkOutput(schema, data.json, { provider }),
      meta: pageMeta(data, body.warning.notes),
      raw: response,
    });
  },

  async product(url, options = {}) {
    const { call, rest: o } = callSettings(options);
    const { body, response } = await scrape(raw, url, ["product"], o, call);
    const product = toProduct(body);

    if (product === undefined) {
      const why = noProductReason(body);
      throw new FieldworkError(
        "NotFound",
        `firecrawl found no product on ${url}${why === undefined ? "" : `: ${why}`}`,
        { cause: response, provider }
      );
    }

    return { ...product, raw: response };
  },

  async read(url, options = {}) {
    const { call, rest: o } = callSettings(options);

    const { body, data, response } = await scrape(
      raw,
      url,
      readFormats(o),
      o,
      call
    );

    return presentPage(provider, {
      ...toPage(data, url, body.warning.notes),
      raw: response,
    });
  },
});

/** The single-request operations: `search`, `images`, `map`, `parse`, `download` and `usage`. */
const requesting = (
  raw: RawClient
): Pick<
  FirecrawlOperations,
  "download" | "images" | "map" | "parse" | "search" | "usage"
> => ({
  download: async (url, options) => await downloadFile(raw, url, options),

  async images(query, options = {}) {
    const { call, rest: o } = callSettings(options);

    const response = await raw.request("POST", "/search", {
      ...call,
      body: imagesBody(query, o),
    });

    return {
      ...imagesResult(z.parse(SearchResponse, response)),
      raw: response,
    };
  },

  async map(url, options = {}) {
    const { call, rest: o } = callSettings(options);

    const response = await raw.request("POST", "/map", {
      ...call,
      body: mapBody(url, o),
    });

    return { links: z.parse(MapResponse, response).links, raw: response };
  },

  async parse(document, options = {}) {
    const { call, rest: o } = callSettings(options, REPORT_GRACE_MS);
    const form = parseForm(document, o, call.timeout);

    const response = await raw.request("POST", "/parse", {
      ...call,
      form,
      timeout:
        call.timeout === undefined ? undefined : call.timeout + REPORT_GRACE_MS,
    });

    return {
      ...parseResult(z.parse(ParseResponse, response)),
      raw: response,
    };
  },

  async search(query, options = {}) {
    const { call, rest: o } = callSettings(options);

    const response = await raw.request("POST", "/search", {
      ...call,
      body: searchBody(query, o),
    });

    return {
      ...searchResult(z.parse(SearchResponse, response)),
      raw: response,
    };
  },

  async usage(options = {}) {
    const { call } = callSettings(options);
    const response = await raw.request("GET", "/team/credit-usage", call);

    return {
      ...usageResult(z.parse(UsageResponse, response)),
      raw: response,
    };
  },
});

/** `research`: a run Firecrawl's agent works through, polled to its result. */
const researching = (
  raw: RawClient
): Pick<FirecrawlOperations, "research"> => ({
  async research<T>(
    question: string,
    options: FirecrawlResearchOptions<T> = {}
  ) {
    const { call, rest: o } = callSettings(options);
    // A resumed run has no start response.
    let started = z.parse(RunStart, {});

    return await runJob(
      provider,
      {
        check: async (id, request) =>
          researchState(
            id,
            z.parse(
              AgentRun,
              await raw.request("GET", `/agent/${segment(id)}`, request)
            )
          ),
        finish: async (run, id) => {
          const result = researchResult(id, started, run);

          return {
            ...result,
            output: await checkOutput(o.schema, result.output, { provider }),
          };
        },
        start: async () =>
          await startJob(
            raw,
            "/agent",
            { ...call, body: researchBody(question, o) },
            RunStart,
            (reply) => {
              started = reply;

              return reply.value.id;
            }
          ),
      },
      { ...call, interval: o.interval, resume: o.resume }
    );
  },
});

/**
 * An adapter for Firecrawl: search, images, read, readMany, extract, product, map, crawl, research, act, browser, parse, download, monitor and usage. Pass it to `fieldwork({ adapter })`.
 *
 * Throws `Unauthorized` when neither `apiKey` nor `FIRECRAWL_API_KEY` is set.
 */
export const firecrawl = (config: FirecrawlConfig = {}) => {
  const baseUrl = config.baseUrl ?? "https://api.firecrawl.dev/v2";

  const raw = createRawClient({
    baseUrl,
    fetch: config.fetch,
    headers: {
      authorization: `Bearer ${requireKey(provider, config.apiKey, "FIRECRAWL_API_KEY")}`,
    },
    provider,
    retries: config.retries,
  });

  const operations: FirecrawlOperations = {
    ...batching(raw, baseUrl),
    ...browsing(raw),
    ...requesting(raw),
    ...researching(raw),
    ...scraping(raw),
    monitor: firecrawlMonitor(raw),
  };

  return defineAdapter({ name: provider, operations, raw });
};
