// Maps DataForSEO v3 status codes to FieldworkError and parses SERP, image,
// reverse image, LLM scraper and user_data responses into Fieldwork types.

import { FieldworkError } from "../../errors.js";
import type { FieldworkErrorCode } from "../../errors.js";
import type { JsonValue } from "../../json.js";
import type {
  AccountUsage,
  Citation,
  ImageMatch,
  ImageResult,
  Meta,
  Price,
  SearchResult,
} from "../../types.js";
import { compact, meta, uniqueCitations } from "../../util.js";
import { provider } from "./options.js";
import type {
  EnvelopeBody,
  LlmSourceBlock,
  SerpItemBlock,
  TaskBlock,
  TaskResultBlock,
  UserDataBody,
} from "./response.js";

/** DataForSEO status codes indicating a task is still queued or being processed. */
export const RUNNING_STATUS_CODES = new Set([20_100, 40_601, 40_602]);

/** DataForSEO status code for a completed search that matched no results. */
export const NO_RESULTS_STATUS = 40_102;

/** DataForSEO status code for a task that returned partial results after retries. */
export const PARTIAL_RESULTS_STATUS = 40_106;

/** DataForSEO status code for a successful response or task. */
export const OK_STATUS = 20_000;

// Official DataForSEO v3 status codes from GET /v3/appendix/errors.
// 40100 not authorized, 40104 verify account, 40201 paused, 40204 subscription, 40207 IP, 40208 region.
const UNAUTHORIZED_CODES = new Set([
  40_100, 40_104, 40_201, 40_204, 40_207, 40_208,
]);

// 40202 per-minute rate limit, 40205/40206 duplicate task limits, 40209 simultaneous query limit.
const RATE_LIMIT_RETRYABLE = new Set([40_202, 40_205, 40_206, 40_209]);

// 40200 payment required, 40203 cost limit exceeded, 40210 insufficient funds.
const RATE_LIMIT_ACCOUNT = new Set([40_200, 40_203, 40_210]);

// 40105 task deleted, 40400-40408 not found / expired / invalid target.
const NOT_FOUND_CODES = new Set([
  40_105, 40_400, 40_401, 40_402, 40_403, 40_404, 40_405, 40_406, 40_407,
  40_408,
]);

// 40107 model response timeout, 50401 internal timeout, 50402 target page timeout.
const TIMEOUT_CODES = new Set([40_107, 50_401, 50_402]);

// 40101 internal SE server error, 40103 task execution failed (resubmit).
const RETRYABLE_PROVIDER_CODES = new Set([40_101, 40_103]);

/** Validated first task and any non-fatal warnings from a DataForSEO response. */
export interface CheckedTask {
  task: TaskBlock;
  warnings: string[];
}

const isInvalidRequestCode = (code: number): boolean =>
  (code >= 40_000 && code <= 40_006) || (code >= 40_501 && code <= 40_507);

/** Maps a DataForSEO numeric `status_code` to a `FieldworkErrorCode` and retryability. */
export const statusError = (
  code: number | undefined,
  message: string | undefined,
  cause?: JsonValue
): FieldworkError => {
  const detail =
    message ?? (code === undefined ? "unexpected response" : `status ${code}`);

  let errorCode: FieldworkErrorCode = "ProviderError";
  let retryable = false;

  if (code !== undefined) {
    if (UNAUTHORIZED_CODES.has(code)) {
      errorCode = "Unauthorized";
    } else if (RATE_LIMIT_RETRYABLE.has(code)) {
      errorCode = "RateLimited";
      retryable = true;
    } else if (RATE_LIMIT_ACCOUNT.has(code)) {
      errorCode = "RateLimited";
    } else if (NOT_FOUND_CODES.has(code)) {
      errorCode = "NotFound";
    } else if (TIMEOUT_CODES.has(code)) {
      errorCode = "Timeout";
      retryable = true;
    } else if (RETRYABLE_PROVIDER_CODES.has(code) || code >= 50_000) {
      errorCode = "ProviderError";
      retryable = true;
    } else if (isInvalidRequestCode(code)) {
      errorCode = "InvalidRequest";
    }
  }

  return new FieldworkError(
    errorCode,
    `${provider} error${code === undefined ? "" : ` (${code})`}: ${detail}`,
    { cause, provider, retryable }
  );
};

/** Checks the top-level envelope and returns its first task, throwing on errors. */
export const requireTask = (
  body: EnvelopeBody,
  raw: JsonValue | undefined,
  allowNoResults = true
): CheckedTask => {
  if (body.status_code !== OK_STATUS) {
    throw statusError(body.status_code, body.status_message, raw);
  }

  const [task] = body.tasks;

  if (task === undefined) {
    throw new FieldworkError(
      "ProviderError",
      `${provider} returned no task in response`,
      { cause: raw, provider }
    );
  }

  if (allowNoResults && task.status_code === NO_RESULTS_STATUS) {
    return {
      task,
      warnings: [task.status_message ?? "No search results."],
    };
  }

  if (task.status_code === PARTIAL_RESULTS_STATUS) {
    return {
      task,
      warnings: [task.status_message ?? "Task completed with partial results."],
    };
  }

  if (task.status_code !== OK_STATUS) {
    throw statusError(task.status_code, task.status_message, raw);
  }

  return { task, warnings: [] };
};

/** Builds `Meta` from the envelope and task, preserving exact USD cost and request id. */
export const taskMeta = (
  body: EnvelopeBody,
  task: TaskBlock | undefined,
  warnings: readonly string[] = []
): Meta | undefined => {
  const cost = task?.cost ?? body.cost;

  return meta({
    costUsd: cost !== undefined && cost > 0 ? cost : undefined,
    requestId: task?.id.value,
    warnings,
  });
};

const priceOf = (item: SerpItemBlock): Price | undefined => {
  if (item.price === undefined) {
    return undefined;
  }

  const built = compact({
    amount: item.price.current,
    currency: item.price.currency,
    formatted: item.price.displayed_price,
  });

  return Object.keys(built).length > 0 ? built : undefined;
};

/** Parses `organic` SERP items into normalized `web` results. */
export const organicResults = (
  result: TaskResultBlock | undefined
): SearchResult[] =>
  (result?.items ?? []).flatMap((item) => {
    if (item.type !== "organic" || item.url === undefined) {
      return [];
    }

    return [
      compact({
        kind: "web",
        price: priceOf(item),
        publishedAt: item.timestamp,
        rating: item.rating?.value,
        reviewCount: item.rating?.votes_count,
        snippet: item.description ?? item.snippet,
        title: item.title,
        url: item.url,
      }),
    ];
  });

/** Returns the Markdown of the first `ai_overview` SERP item, when present. */
export const aiOverviewText = (
  result: TaskResultBlock | undefined
): string | undefined =>
  result?.items.find((item) => item.type === "ai_overview")?.markdown;

/** Parses `news_search` items into normalized `news` results. */
export const newsResults = (
  result: TaskResultBlock | undefined
): SearchResult[] =>
  (result?.items ?? []).flatMap((item) => {
    if (item.type !== "news_search" || item.url === undefined) {
      return [];
    }

    return [
      compact({
        image: item.image_url,
        kind: "news",
        publishedAt: item.timestamp ?? item.time_published,
        snippet: item.snippet ?? item.description,
        title: item.title,
        url: item.url,
      }),
    ];
  });

/** Normalized image search results with any dropped-item warnings. */
export interface ParsedImages {
  results: ImageResult[];
  warnings: string[];
}

/**
 * Parses `images_search` items. In DataForSEO's Google Images payload,
 * `source_url` is the image file URL, `url` is the source page URL, and
 * `encoded_url` is the Google thumbnail.
 */
export const imageResults = (
  result: TaskResultBlock | undefined
): ParsedImages => {
  const results: ImageResult[] = [];
  let withoutImage = 0;

  for (const item of result?.items ?? []) {
    if (item.type !== "images_search") {
      continue;
    }

    if (item.source_url === undefined) {
      withoutImage += 1;
      continue;
    }

    results.push(
      compact({
        description:
          item.subtitle !== undefined && item.subtitle !== item.title
            ? item.subtitle
            : undefined,
        sourceUrl: item.url,
        thumbnailUrl: item.encoded_url,
        title: item.title ?? item.alt,
        url: item.source_url,
      })
    );
  }

  const warnings =
    withoutImage > 0
      ? [`${withoutImage} image results had no image URL and were left out`]
      : [];

  return { results, warnings };
};

/**
 * Parses Google Search by Image items: `organic` page matches first, then
 * `images` visual match blocks (`images_element` entries).
 */
export const reverseImageResults = (
  result: TaskResultBlock | undefined
): ImageMatch[] => {
  const items = result?.items ?? [];

  const organic: ImageMatch[] = items.flatMap((item) => {
    if (item.type !== "organic" || item.url === undefined) {
      return [];
    }

    return [
      compact({
        description: item.description ?? item.snippet,
        publishedAt: item.timestamp,
        siteName: item.website_name ?? item.domain,
        sourceUrl: item.url,
        thumbnailUrl: item.images[0]?.image_url,
        title: item.title,
      }),
    ];
  });

  const images: ImageMatch[] = items.flatMap((item) => {
    if (item.type !== "images") {
      return [];
    }

    return item.items.flatMap((entry) =>
      entry.url === undefined
        ? []
        : [
            compact({
              sourceUrl: entry.url,
              thumbnailUrl: entry.image_url,
              title: entry.title ?? entry.alt,
            }),
          ]
    );
  });

  return [...organic, ...images];
};

/** Parses and deduplicates cited sources from ChatGPT / Gemini LLM scraper responses. */
export const answerCitations = (
  sources: readonly LlmSourceBlock[]
): Citation[] =>
  uniqueCitations(
    sources.flatMap((source) =>
      source.url === undefined
        ? []
        : [
            compact({
              excerpts:
                source.snippet === undefined ? undefined : [source.snippet],
              title: source.title ?? source.source_name,
              url: source.url,
            }),
          ]
    )
  );

/** Parses `GET /v3/appendix/user_data` into `AccountUsage`. */
export const usageFromUserData = (
  body: UserDataBody,
  raw: JsonValue | undefined
): AccountUsage => {
  if (body.status_code !== OK_STATUS) {
    throw statusError(body.status_code, body.status_message, raw);
  }

  const [task] = body.tasks;

  if (task === undefined) {
    throw new FieldworkError(
      "ProviderError",
      `${provider} user_data returned no task`,
      { cause: raw, provider }
    );
  }

  if (task.status_code !== OK_STATUS) {
    throw statusError(task.status_code, task.status_message, raw);
  }

  const [first] = task.result;
  const money = first?.money;
  const balance = money?.balance;
  const day = money?.statistics.day;
  const breakdown: Record<string, number> = {};

  if (day !== undefined) {
    const metrics: [string, number | undefined][] = [
      ["total", day.total],
      ["total_ai_optimization", day.total_ai_optimization],
      ["total_app_data", day.total_app_data],
      ["total_backlinks", day.total_backlinks],
      ["total_business_data", day.total_business_data],
      ["total_content_analysis", day.total_content_analysis],
      ["total_dataforseo_labs", day.total_dataforseo_labs],
      ["total_domain_analytics", day.total_domain_analytics],
      ["total_keywords_data", day.total_keywords_data],
      ["total_merchant", day.total_merchant],
      ["total_on_page", day.total_on_page],
      ["total_serp", day.total_serp],
    ];

    for (const [key, value] of metrics) {
      if (value !== undefined && value > 0) {
        breakdown[key] = value;
      }
    }
  }

  // DataForSEO is prepaid pay-as-you-go (money.total is lifetime deposits, not a
  // period allowance), so limit and used are left unset; remaining is USD balance
  // and breakdown carries today's USD spend by API.
  return compact({
    breakdown: Object.keys(breakdown).length > 0 ? breakdown : undefined,
    raw,
    remaining: balance,
  });
};
