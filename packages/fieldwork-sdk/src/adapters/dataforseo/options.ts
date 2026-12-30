// DataForSEO's option types, as exported from `@howells/fieldwork-sdk/dataforseo`,
// and the request encoders and validators shared across search, images,
// reverseImage and answer.

import { invalidRequest } from "../../errors.js";
import type { JobSettings } from "../../job.js";
import type {
  AccountUsage,
  Answer,
  CallOptions,
  ImageSearch,
  Recency,
  ReverseImageSearch,
  SearchResponse,
} from "../../types.js";
import { positiveWhole, refuseTogether } from "../../util.js";
import {
  DEFAULT_LANGUAGE_CODE,
  DEFAULT_LOCATION_CODE,
  countryLocationCode,
} from "./countries.js";

/** The name this adapter reports in errors and results. */
export const provider = "dataforseo";

/** Settings for `dataforseo()`. */
export interface DataForSeoConfig {
  /**
   * Credentials as `"login:password"` for HTTP Basic authentication.
   * Defaults to the `DATAFORSEO_API_KEY` environment variable.
   */
  apiKey?: string;
  /** Defaults to https://api.dataforseo.com. */
  baseUrl?: string;
  /** Used in place of the global `fetch`. */
  fetch?: typeof fetch;
  /** Repeats of a request that can succeed on repeat; 2 unless set. `0` turns retrying off. */
  retries?: number;
}

/** Target device for DataForSEO SERP calls. */
export type DataForSeoDevice = "desktop" | "mobile";

/** Target operating system for DataForSEO SERP calls. */
export type DataForSeoOs = "windows" | "macos" | "android" | "ios";

/** Shared localization options across DataForSEO endpoints. */
export interface DataForSeoLocationOptions {
  /** ISO 3166-1 alpha-2 country code such as "GB"; mapped to `location_code`. Not allowed with `location` or `locationCode`. */
  country?: string;
  /** Full DataForSEO location name such as "London,England,United Kingdom"; sent as `location_name`. Not allowed with `country` or `locationCode`. */
  location?: string;
  /** Numeric DataForSEO `location_code` such as 2840 (United States). Not allowed with `country` or `location`. */
  locationCode?: number;
  /** Language code such as "en", "de" or "zh-TW"; sent as `language_code` (defaults to "en"). */
  language?: string;
}

interface DataForSeoSerpBase extends CallOptions, DataForSeoLocationOptions {
  /** SERP parsing depth (items to parse, 1 to 200); sent as `depth`. Counts all SERP elements, not only organic links, and bills per 10-result page. */
  depth?: number;
  device?: DataForSeoDevice;
  /** Operating system: "windows" or "macos" for desktop, "android" or "ios" for mobile. */
  os?: DataForSeoOs;
  /** Raw query parameters appended to the search URL (`search_param`). Not allowed with `recency`, `publishedAfter` or `publishedBefore`. */
  searchParam?: string;
}

/** Google web search: `POST /v3/serp/google/organic/live/advanced`. This is the default engine. */
export interface DataForSeoGoogleOptions extends DataForSeoSerpBase {
  engine?: "google";
  /** Sent via `search_param` as `&tbs=qdr:<code>`. Not allowed with `publishedAfter`, `publishedBefore` or `searchParam`. */
  recency?: Recency;
  /** YYYY-MM-DD. Sent via `search_param` as `&tbs=cdr:1,cd_min:...`. */
  publishedAfter?: string;
  /** YYYY-MM-DD. Sent via `search_param` as `&tbs=cdr:1,cd_max:...`. */
  publishedBefore?: string;
  /** Load Google's asynchronous AI Overview when present (`load_async_ai_overview`). When returned, its Markdown is also placed in `answer`. */
  loadAsyncAiOverview?: boolean;
  /** Restore organic results Google has poisoned (`resolve_poisoned_results`). DataForSEO does this unless told not to, and charges one more SERP page for it. `true` is not allowed with a `searchParam` that asks for Google's Web results (`udm=web` or `udm=14`). */
  resolvePoisonedResults?: boolean;
}

/** Google News: `POST /v3/serp/google/news/live/advanced`. */
export interface DataForSeoNewsOptions extends DataForSeoSerpBase {
  engine: "google_news";
  /** Sent via `search_param` as `&tbs=qdr:<code>`. Not allowed with `publishedAfter`, `publishedBefore` or `searchParam`. */
  recency?: Recency;
  /** YYYY-MM-DD. Sent via `search_param` as `&tbs=cdr:1,cd_min:...`. */
  publishedAfter?: string;
  /** YYYY-MM-DD. Sent via `search_param` as `&tbs=cdr:1,cd_max:...`. */
  publishedBefore?: string;
}

/** Bing web search: `POST /v3/serp/bing/organic/live/advanced`. */
export interface DataForSeoBingOptions extends DataForSeoSerpBase {
  engine: "bing";
}

/** The options of `search`, chosen by `engine` (`"google"` when omitted). */
export type DataForSeoSearchOptions =
  | DataForSeoGoogleOptions
  | DataForSeoNewsOptions
  | DataForSeoBingOptions;

/** The engine names `search` accepts. */
export type DataForSeoEngine = NonNullable<DataForSeoSearchOptions["engine"]>;

/** Google Images: `POST /v3/serp/google/images/live/advanced`. */
export interface DataForSeoImagesOptions
  extends CallOptions, DataForSeoLocationOptions {
  /** SERP parsing depth (items to parse, 1 to 200); sent as `depth`. */
  depth?: number;
  device?: DataForSeoDevice;
  /** Operating system: "windows" or "macos" for desktop, "android" or "ios" for mobile. */
  os?: DataForSeoOs;
  /** Sent via `search_param` as `&tbs=qdr:<code>`. Not allowed with `publishedAfter`, `publishedBefore` or `searchParam`. */
  recency?: Recency;
  /** YYYY-MM-DD. Sent via `search_param` as `&tbs=cdr:1,cd_min:...`. */
  publishedAfter?: string;
  /** YYYY-MM-DD. Sent via `search_param` as `&tbs=cdr:1,cd_max:...`. */
  publishedBefore?: string;
  /** Raw query parameters appended to the search URL (`search_param`). Not allowed with `recency`, `publishedAfter` or `publishedBefore`. */
  searchParam?: string;
}

/**
 * Google Search by Image: asynchronous `task_post` polled via `task_get/advanced/{id}`.
 * Supports `resume` and `interval` from `JobSettings`. Do not pass location, language
 * or priority options together with `resume`.
 */
export interface DataForSeoReverseImageOptions
  extends JobSettings, DataForSeoLocationOptions {
  /** Queue priority: `1` for standard (cheaper, slower) or `2` for high priority (faster). */
  priority?: 1 | 2;
}

/** ChatGPT web UI scraper: `POST /v3/ai_optimization/chat_gpt/llm_scraper/live/advanced`. Default for `answer`. */
export interface DataForSeoChatGptAnswerOptions
  extends CallOptions, DataForSeoLocationOptions {
  engine?: "chatgpt";
  /** Force ChatGPT to run a live web search before answering (`force_web_search`). */
  forceWebSearch?: boolean;
}

/** Gemini web UI scraper: `POST /v3/ai_optimization/gemini/llm_scraper/live/advanced`. */
export interface DataForSeoGeminiAnswerOptions
  extends CallOptions, DataForSeoLocationOptions {
  engine: "gemini";
}

/** The options of `answer`, chosen by `engine` (`"chatgpt"` when omitted). */
export type DataForSeoAnswerOptions =
  | DataForSeoChatGptAnswerOptions
  | DataForSeoGeminiAnswerOptions;

/** The engine names `answer` accepts. */
export type DataForSeoAnswerEngine = NonNullable<
  DataForSeoAnswerOptions["engine"]
>;

/** What DataForSEO offers: search, images, reverseImage, answer and usage. */
export interface DataForSeoOperations {
  answer: (
    question: string,
    options?: DataForSeoAnswerOptions
  ) => Promise<Answer<never>>;
  images: (
    query: string,
    options?: DataForSeoImagesOptions
  ) => Promise<ImageSearch>;
  reverseImage: (
    imageUrl: string,
    options?: DataForSeoReverseImageOptions
  ) => Promise<ReverseImageSearch>;
  search: (
    query: string,
    options?: DataForSeoSearchOptions
  ) => Promise<SearchResponse>;
  usage: (options?: CallOptions) => Promise<AccountUsage>;
}

/** Merged fields across all `search` engines for internal validation and encoding. */
export interface DataForSeoSearchFields extends DataForSeoLocationOptions {
  depth?: number;
  device?: DataForSeoDevice;
  loadAsyncAiOverview?: boolean;
  os?: DataForSeoOs;
  publishedAfter?: string;
  publishedBefore?: string;
  recency?: Recency;
  resolvePoisonedResults?: boolean;
  searchParam?: string;
}

const RECENCY_CODE: Readonly<Record<Recency, string>> = {
  day: "d",
  hour: "h",
  month: "m",
  week: "w",
  year: "y",
};

const isoDate = (
  name: string,
  value: string | undefined
): string | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw invalidRequest(provider, `${name} must be YYYY-MM-DD`);
  }

  return value;
};

const usDate = (
  name: string,
  value: string | undefined
): string | undefined => {
  const [year, month, day] = isoDate(name, value)?.split("-") ?? [];

  return year === undefined
    ? undefined
    : `${Number(month)}/${Number(day)}/${year}`;
};

/** Merged fields across all `answer` engines for internal validation. */
export interface DataForSeoAnswerFields extends DataForSeoLocationOptions {
  forceWebSearch?: boolean;
}

/** Resolved DataForSEO location payload fields. */
export interface LocationPayload {
  location_code?: number;
  location_name?: string;
}

/** Resolved DataForSEO language payload field. */
export interface LanguagePayload {
  language_code: string;
}

/** Validates and resolves `country` / `location` / `locationCode`, defaulting to US (2840). */
export const locationFields = (
  o: DataForSeoLocationOptions
): LocationPayload => {
  refuseTogether(provider, o, "country", "location", "locationCode");

  if (o.locationCode !== undefined) {
    return {
      location_code: positiveWhole(provider, "locationCode", o.locationCode),
    };
  }

  if (o.location !== undefined) {
    if (o.location.trim() === "") {
      throw invalidRequest(provider, "location must not be empty");
    }

    return { location_name: o.location };
  }

  const code = countryLocationCode(provider, o.country);

  return { location_code: code ?? DEFAULT_LOCATION_CODE };
};

/** Resolves `language` to `language_code` (preserving region case like `"zh-TW"`), defaulting to `"en"`. */
export const languageField = (
  o: Pick<DataForSeoLocationOptions, "language">
): LanguagePayload => {
  const trimmed = o.language?.trim();

  if (o.language !== undefined && trimmed === "") {
    throw invalidRequest(provider, "language must not be empty");
  }

  return {
    language_code: trimmed ?? DEFAULT_LANGUAGE_CODE,
  };
};

/** Refuses mismatched `device` and `os` pairs before sending. */
export const checkDeviceOs = (
  o: Pick<DataForSeoSerpBase, "device" | "os">
): void => {
  const effectiveDevice = o.device ?? "desktop";

  if (effectiveDevice === "desktop" && (o.os === "android" || o.os === "ios")) {
    throw invalidRequest(
      provider,
      `os "${o.os}" requires device "mobile", not "${effectiveDevice}"`
    );
  }

  if (
    effectiveDevice === "mobile" &&
    (o.os === "windows" || o.os === "macos")
  ) {
    throw invalidRequest(
      provider,
      `os "${o.os}" requires device "desktop", not "mobile"`
    );
  }
};

/** Validates `depth` as an integer from 1 to `max`. */
export const boundedDepth = (
  engine: string,
  value: number | undefined,
  max: number
): number | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw invalidRequest(
      provider,
      `${engine} depth must be a whole number from 1 to ${max}`
    );
  }

  return value;
};

/** Google's Web results, which DataForSEO cannot restore. */
const WEB_RESULTS: ReadonlySet<string | null> = new Set(["14", "web"]);

export const checkPoisonedResults = (
  o: Pick<DataForSeoSearchFields, "resolvePoisonedResults" | "searchParam">
): void => {
  const udm = new URLSearchParams(o.searchParam).get("udm");

  if (o.resolvePoisonedResults === true && WEB_RESULTS.has(udm)) {
    throw invalidRequest(
      provider,
      `does not accept resolvePoisonedResults with udm=${udm} in searchParam`
    );
  }
};

/** Encodes `recency` or `publishedAfter`/`publishedBefore` into Google's `search_param`. */
export const googleSearchParam = (
  o: Pick<
    DataForSeoSearchFields,
    "publishedAfter" | "publishedBefore" | "recency" | "searchParam"
  >
): string | undefined => {
  refuseTogether(provider, o, "searchParam", "recency");
  refuseTogether(provider, o, "searchParam", "publishedAfter");
  refuseTogether(provider, o, "searchParam", "publishedBefore");
  refuseTogether(provider, o, "recency", "publishedAfter");
  refuseTogether(provider, o, "recency", "publishedBefore");

  if (o.searchParam !== undefined) {
    return o.searchParam;
  }

  if (o.recency !== undefined) {
    const code = Object.hasOwn(RECENCY_CODE, o.recency)
      ? RECENCY_CODE[o.recency]
      : undefined;

    if (code === undefined) {
      throw invalidRequest(
        provider,
        `recency must be one of hour, day, week, month or year`
      );
    }

    return `&tbs=qdr:${code}`;
  }

  const after = usDate("publishedAfter", o.publishedAfter);
  const before = usDate("publishedBefore", o.publishedBefore);

  if (after === undefined && before === undefined) {
    return undefined;
  }

  const parts = [
    "cdr:1",
    after === undefined ? undefined : `cd_min:${after}`,
    before === undefined ? undefined : `cd_max:${before}`,
  ].filter((part) => part !== undefined);

  return `&tbs=${parts.join(",")}`;
};

/** Refuses any set option outside `allowed`, naming all of them. */
export const onlyAllowed = (
  engine: string,
  options:
    | DataForSeoSearchFields
    | DataForSeoImagesOptions
    | DataForSeoAnswerFields
    | DataForSeoReverseImageOptions,
  allowed: readonly string[]
): void => {
  const refused = Object.entries(options)
    .filter(([name, value]) => value !== undefined && !allowed.includes(name))
    .map(([name]) => name);

  if (refused.length > 0) {
    throw invalidRequest(
      provider,
      `${engine} does not accept ${refused.join(", ")}`
    );
  }
};
