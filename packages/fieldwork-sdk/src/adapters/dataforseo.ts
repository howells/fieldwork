// The DataForSEO adapter: Google/News/Bing SERP search (with optional AI Overview),
// Google Images, asynchronous Google Search by Image (via runJob + resume),
// ChatGPT/Gemini LLM web scrapers (answer), and account usage (/appendix/user_data).
// Option types and encoders are in ./dataforseo/options.ts, response schemas in
// ./dataforseo/response.ts, result readers in ./dataforseo/parse.ts, and ISO country
// location codes in ./dataforseo/countries.ts.

import * as z from "zod/mini";

import { defineAdapter } from "../adapter.js";
import { FieldworkError, invalidRequest } from "../errors.js";
import { createRawClient, requireKey, segment } from "../http.js";
import type { RawClient } from "../http.js";
import { runJob } from "../job.js";
import type { JsonObject, JsonValue } from "../json.js";
import type { CallOptions } from "../types.js";
import { callSettings, compact, requireJobId } from "../util.js";
import type {
  DataForSeoAnswerEngine,
  DataForSeoAnswerFields,
  DataForSeoConfig,
  DataForSeoEngine,
  DataForSeoOperations,
  DataForSeoSearchFields,
} from "./dataforseo/options.js";
import {
  boundedDepth,
  checkDeviceOs,
  checkPoisonedResults,
  googleSearchParam,
  languageField,
  locationFields,
  onlyAllowed,
  provider,
} from "./dataforseo/options.js";
import {
  NO_RESULTS_STATUS,
  OK_STATUS,
  PARTIAL_RESULTS_STATUS,
  RUNNING_STATUS_CODES,
  aiOverviewText,
  answerCitations,
  imageResults,
  newsResults,
  organicResults,
  requireTask,
  reverseImageResults,
  statusError,
  taskMeta,
  usageFromUserData,
} from "./dataforseo/parse.js";
import { EnvelopeResponse, UserDataResponse } from "./dataforseo/response.js";
import type { EnvelopeBody, TaskBlock } from "./dataforseo/response.js";

export type {
  DataForSeoAnswerEngine,
  DataForSeoAnswerOptions,
  DataForSeoBingOptions,
  DataForSeoChatGptAnswerOptions,
  DataForSeoConfig,
  DataForSeoDevice,
  DataForSeoEngine,
  DataForSeoGeminiAnswerOptions,
  DataForSeoGoogleOptions,
  DataForSeoImagesOptions,
  DataForSeoLocationOptions,
  DataForSeoNewsOptions,
  DataForSeoOperations,
  DataForSeoOs,
  DataForSeoReverseImageOptions,
  DataForSeoSearchOptions,
} from "./dataforseo/options.js";

const SEARCH_SPECS: Record<
  DataForSeoEngine,
  {
    allowed: readonly string[];
    path: string;
    supportsTbs: boolean;
  }
> = {
  bing: {
    allowed: [
      "country",
      "depth",
      "device",
      "language",
      "location",
      "locationCode",
      "os",
      "searchParam",
    ],
    path: "/v3/serp/bing/organic/live/advanced",
    supportsTbs: false,
  },
  google: {
    allowed: [
      "country",
      "depth",
      "device",
      "language",
      "loadAsyncAiOverview",
      "location",
      "locationCode",
      "os",
      "publishedAfter",
      "publishedBefore",
      "recency",
      "resolvePoisonedResults",
      "searchParam",
    ],
    path: "/v3/serp/google/organic/live/advanced",
    supportsTbs: true,
  },
  google_news: {
    allowed: [
      "country",
      "depth",
      "device",
      "language",
      "location",
      "locationCode",
      "os",
      "publishedAfter",
      "publishedBefore",
      "recency",
      "searchParam",
    ],
    path: "/v3/serp/google/news/live/advanced",
    supportsTbs: true,
  },
};

const IMAGE_ALLOWED = [
  "country",
  "depth",
  "device",
  "language",
  "location",
  "locationCode",
  "os",
  "publishedAfter",
  "publishedBefore",
  "recency",
  "searchParam",
] as const;

const ANSWER_SPECS: Record<
  DataForSeoAnswerEngine,
  { allowed: readonly string[]; path: string }
> = {
  chatgpt: {
    allowed: [
      "country",
      "forceWebSearch",
      "language",
      "location",
      "locationCode",
    ],
    path: "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced",
  },
  gemini: {
    allowed: ["country", "language", "location", "locationCode"],
    path: "/v3/ai_optimization/gemini/llm_scraper/live/advanced",
  },
};

/** One live POST call: sends a single-element task array and validates envelope + task. */
const liveCall = async (
  raw: RawClient,
  path: string,
  payload: JsonObject,
  call: CallOptions,
  allowNoResults = true
) => {
  const response = await raw.request("POST", path, {
    ...call,
    body: [compact(payload)],
  });

  const body = z.parse(EnvelopeResponse, response);
  const { task, warnings } = requireTask(body, response, allowNoResults);

  return { body, response, task, warnings };
};

/** `search` and `images`: live Google, News, Bing and Google Images SERPs. */
const searching = (
  raw: RawClient
): Pick<DataForSeoOperations, "images" | "search"> => ({
  async images(query, options = {}) {
    const { call, rest: o } = callSettings(options);
    onlyAllowed("google_images", o, IMAGE_ALLOWED);
    checkDeviceOs(o);

    const { body, response, task, warnings } = await liveCall(
      raw,
      "/v3/serp/google/images/live/advanced",
      {
        ...locationFields(o),
        ...languageField(o),
        depth: boundedDepth("google_images", o.depth, 200),
        device: o.device,
        keyword: query,
        os: o.os,
        search_param: googleSearchParam(o),
      },
      call
    );

    const parsed = imageResults(task.result[0]);

    return compact({
      meta: taskMeta(body, task, [...warnings, ...parsed.warnings]),
      raw: response,
      results: parsed.results,
    });
  },

  async search(query, options = {}) {
    const { call, rest } = callSettings(options);
    const { engine = "google", ...chosen } = rest;
    const o: DataForSeoSearchFields = chosen;

    if (!Object.hasOwn(SEARCH_SPECS, engine)) {
      throw invalidRequest(provider, `does not offer the engine "${engine}"`);
    }

    const spec = SEARCH_SPECS[engine];
    onlyAllowed(engine, o, spec.allowed);
    checkDeviceOs(o);
    checkPoisonedResults(o);

    const { body, response, task, warnings } = await liveCall(
      raw,
      spec.path,
      {
        ...locationFields(o),
        ...languageField(o),
        depth: boundedDepth(engine, o.depth, 200),
        device: o.device,
        keyword: query,
        load_async_ai_overview:
          engine === "google" ? o.loadAsyncAiOverview : undefined,
        os: o.os,
        resolve_poisoned_results:
          engine === "google" ? o.resolvePoisonedResults : undefined,
        search_param: spec.supportsTbs ? googleSearchParam(o) : o.searchParam,
      },
      call
    );

    const [first] = task.result;

    return compact({
      answer: engine === "google" ? aiOverviewText(first) : undefined,
      meta: taskMeta(body, task, warnings),
      raw: response,
      results:
        engine === "google_news" ? newsResults(first) : organicResults(first),
    });
  },
});

interface FinishedReverseImage {
  body: EnvelopeBody;
  response: JsonValue | undefined;
  task: TaskBlock;
  warnings: string[];
}

const checkReverseImage = async (
  raw: RawClient,
  id: string,
  request: CallOptions
): Promise<FinishedReverseImage | undefined> => {
  const response = await raw.request(
    "GET",
    `/v3/serp/google/search_by_image/task_get/advanced/${segment(id)}`,
    request
  );

  const body = z.parse(EnvelopeResponse, response);

  if (body.status_code !== OK_STATUS) {
    throw statusError(body.status_code, body.status_message, response);
  }

  const [task] = body.tasks;

  if (task === undefined) {
    throw new FieldworkError(
      "ProviderError",
      `${provider} job ${id} returned no task`,
      { cause: response, jobId: id, provider }
    );
  }

  const code = task.status_code;

  const terminal =
    code === OK_STATUS ||
    code === NO_RESULTS_STATUS ||
    code === PARTIAL_RESULTS_STATUS;

  if (!terminal && (code === undefined || !RUNNING_STATUS_CODES.has(code))) {
    throw statusError(code, task.status_message, response);
  }

  let warnings: string[] = [];

  if (code === NO_RESULTS_STATUS) {
    warnings = [task.status_message ?? "No search results."];
  } else if (code === PARTIAL_RESULTS_STATUS) {
    warnings = [task.status_message ?? "Task completed with partial results."];
  }

  return terminal ? { body, response, task, warnings } : undefined;
};

const startReverseImage = async (
  raw: RawClient,
  call: CallOptions,
  startPayload: JsonObject[] | undefined
): Promise<string> => {
  const response = await raw.request(
    "POST",
    "/v3/serp/google/search_by_image/task_post",
    { ...call, body: startPayload, creates: true }
  );

  const body = z.parse(EnvelopeResponse, response);

  if (body.status_code !== OK_STATUS) {
    throw statusError(body.status_code, body.status_message, response);
  }

  const [task] = body.tasks;

  if (
    task !== undefined &&
    task.status_code !== undefined &&
    task.status_code !== OK_STATUS &&
    !RUNNING_STATUS_CODES.has(task.status_code)
  ) {
    throw statusError(task.status_code, task.status_message, response);
  }

  return requireJobId(
    provider,
    task?.id ?? { original: response, value: undefined }
  );
};

/** `reverseImage`: Google Search by Image via asynchronous `task_post` + `task_get`. */
const matching = (
  raw: RawClient
): Pick<DataForSeoOperations, "reverseImage"> => ({
  async reverseImage(imageUrl, options = {}) {
    const { call, rest } = callSettings(options);
    const { interval, priority, resume, ...locationAndLanguage } = rest;

    if (resume === undefined) {
      if (
        !URL.canParse(imageUrl) ||
        !/^https?:$/u.test(new URL(imageUrl).protocol)
      ) {
        throw invalidRequest(provider, "imageUrl must be an http or https URL");
      }

      if (priority !== undefined && priority !== 1 && priority !== 2) {
        throw invalidRequest(provider, "priority must be 1 or 2");
      }
    } else {
      onlyAllowed(
        "reverseImage with resume",
        { ...locationAndLanguage, ...(priority !== undefined && { priority }) },
        []
      );
    }

    const startPayload =
      resume === undefined
        ? [
            compact({
              ...locationFields(locationAndLanguage),
              ...languageField(locationAndLanguage),
              image_url: imageUrl,
              priority,
            }),
          ]
        : undefined;

    return await runJob<
      FinishedReverseImage,
      Awaited<ReturnType<DataForSeoOperations["reverseImage"]>>
    >(
      provider,
      {
        check: async (id, request) => await checkReverseImage(raw, id, request),
        finish({ body, response, task, warnings }) {
          return compact({
            meta: taskMeta(body, task, warnings),
            raw: response,
            results: reverseImageResults(task.result[0]),
          });
        },
        start: async () => await startReverseImage(raw, call, startPayload),
      },
      { ...call, interval, resume }
    );
  },
});

/** `answer`: ChatGPT or Gemini web UI scrapers via AI Optimization LLM Scraper. */
const answering = (raw: RawClient): Pick<DataForSeoOperations, "answer"> => ({
  async answer(question, options = {}) {
    const { call, rest } = callSettings(options);
    const { engine = "chatgpt", ...chosen } = rest;

    if (!Object.hasOwn(ANSWER_SPECS, engine)) {
      throw invalidRequest(
        provider,
        `does not offer the answer engine "${engine}"`
      );
    }

    const spec = ANSWER_SPECS[engine];
    const o: DataForSeoAnswerFields = chosen;
    onlyAllowed(engine, o, spec.allowed);

    const { body, response, task, warnings } = await liveCall(
      raw,
      spec.path,
      {
        ...locationFields(o),
        ...languageField(o),
        force_web_search: engine === "chatgpt" ? o.forceWebSearch : undefined,
        keyword: question,
      },
      call,
      false
    );

    const [first] = task.result;
    const answer = first?.markdown?.trim();

    if (answer === undefined || answer === "") {
      throw new FieldworkError(
        "ProviderError",
        `${provider} returned no answer text`,
        { cause: response, provider }
      );
    }

    return compact({
      answer,
      citations: answerCitations(first?.sources ?? []),
      meta: taskMeta(body, task, warnings),
      raw: response,
    });
  },
});

/** `usage`: account balance and daily spend from `/v3/appendix/user_data`. */
const accounting = (raw: RawClient): Pick<DataForSeoOperations, "usage"> => ({
  async usage(options = {}) {
    const { call } = callSettings(options);
    const response = await raw.request("GET", "/v3/appendix/user_data", call);
    const body = z.parse(UserDataResponse, response);

    return usageFromUserData(body, response);
  },
});

/**
 * An adapter for DataForSEO: search, images, reverse image, answer (ChatGPT/Gemini
 * web scrapers) and usage. Pass it to `fieldwork({ adapter })`.
 *
 * Expects `apiKey` or `DATAFORSEO_API_KEY` formatted as `"login:password"`.
 * Throws `Unauthorized` when neither is set.
 */
export const dataforseo = (config: DataForSeoConfig = {}) => {
  const key = requireKey(provider, config.apiKey, "DATAFORSEO_API_KEY");
  const credentials = Buffer.from(key, "utf-8").toString("base64");

  const raw = createRawClient({
    baseUrl: config.baseUrl ?? "https://api.dataforseo.com",
    fetch: config.fetch,
    headers: {
      Authorization: `Basic ${credentials}`,
    },
    provider,
    retries: config.retries,
  });

  const operations: DataForSeoOperations = {
    ...accounting(raw),
    ...answering(raw),
    ...matching(raw),
    ...searching(raw),
  };

  return defineAdapter({ name: provider, operations, raw });
};
