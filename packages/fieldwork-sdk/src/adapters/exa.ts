// The Exa adapter: calls Exa's REST API with `fetch` and returns normalized results.
// Options and operation types are in exa/options.ts, request and result mapping in exa/parse.ts, response schemas in exa/response.ts.

import * as z from "zod/mini";

import { defineAdapter } from "../adapter.js";
import { FieldworkError, invalidRequest } from "../errors.js";
import { createRawClient, requireKey, segment } from "../http.js";
import type { RawClient } from "../http.js";
import { runJob, startJob } from "../job.js";
import { checkOutput, jsonSchemaOf } from "../schema.js";
import type { CallOptions, FailedUrl } from "../types.js";
import {
  callSettings,
  citationOf,
  compact,
  parseJson,
  uniqueCitations,
} from "../util.js";
import { exaMonitor } from "./exa/monitor.js";
import type {
  ExaAnswerOptions,
  ExaConfig,
  ExaExtractOptions,
  ExaOperations,
  ExaResearchOptions,
} from "./exa/options.js";
import type { ContentsBody } from "./exa/parse.js";
import {
  MAX_READ_URLS,
  checkResearch,
  checkSearch,
  dateTime,
  extractBody,
  failedStatuses,
  failureCode,
  generatedAnswer,
  pageFrom,
  provider,
  readBody,
  researchBody,
  researchResult,
  responseMeta,
  runState,
  searchContents,
  searchResult,
  statusReason,
} from "./exa/parse.js";
import {
  AnswerResponse,
  ContentsResponse,
  RunEntry,
  RunStart,
  SearchResponse,
} from "./exa/response.js";

export type {
  ExaAnswerOptions,
  ExaConfig,
  ExaExtractOptions,
  ExaHighlightOptions,
  ExaMonitor,
  ExaMonitorCreateOptions,
  ExaMonitorEventsOptions,
  ExaOperations,
  ExaOutputSchema,
  ExaReadManyOptions,
  ExaReadOptions,
  ExaResearchOptions,
  ExaSearchOptions,
  ExaWebhookEvent,
} from "./exa/options.js";

/** Calls `/contents` for these URLs. A URL Exa could not read is in `statuses`, not an error. */
const fetchContents = async (
  raw: RawClient,
  urls: string[],
  body: ContentsBody,
  call: CallOptions
) => {
  const response = await raw.request("POST", "/contents", {
    ...call,
    body: { urls, ...body },
  });

  return { body: z.parse(ContentsResponse, response), response };
};

/** Reads one URL. Throws when Exa reports a failure for it or returns no result. */
const readOne = async (
  raw: RawClient,
  url: string,
  body: ContentsBody,
  call: CallOptions
) => {
  const { body: parsed, response } = await fetchContents(
    raw,
    [url],
    body,
    call
  );

  const [failed] = failedStatuses(parsed.statuses);

  if (failed) {
    const { httpStatusCode, tag } = failed.error;
    throw new FieldworkError(
      failureCode(tag, httpStatusCode),
      `exa could not read ${url}: ${statusReason(failed)}`,
      { cause: response, provider, status: httpStatusCode }
    );
  }

  const [result] = parsed.results;

  if (result === undefined) {
    throw new FieldworkError(
      "ProviderError",
      `exa returned no content for ${url}`,
      { cause: response, provider }
    );
  }

  return { body: parsed, response, result: result.value };
};

/** Search and answer: one request each. */
const searching = (
  raw: RawClient
): Pick<ExaOperations, "answer" | "search"> => ({
  async answer<T>(question: string, options: ExaAnswerOptions<T> = {}) {
    const { call, rest: o } = callSettings(options);

    const response = await raw.request("POST", "/answer", {
      ...call,
      body: compact({
        model: o.model,
        outputSchema:
          o.schema === undefined
            ? undefined
            : jsonSchemaOf(o.schema, "draft-07"),
        query: question,
        systemPrompt: o.systemPrompt,
        text: o.content === true ? true : undefined,
        userLocation:
          o.country === undefined || o.country === ""
            ? undefined
            : { country: o.country },
      }),
    });

    const body = z.parse(AnswerResponse, response);
    const { structure, text } = body.answer;
    const answer = structure === undefined ? text : JSON.stringify(structure);

    if (answer === undefined || answer === "") {
      throw new FieldworkError("ProviderError", "exa returned no answer text", {
        cause: response,
        provider,
      });
    }

    return compact({
      answer,
      citations: uniqueCitations(
        body.citations.flatMap((source) => {
          const citation = citationOf(source);

          return citation === undefined
            ? []
            : [
                compact({
                  ...citation,
                  content: o.content === true ? source.text : undefined,
                }),
              ];
        })
      ),
      meta: responseMeta(body),
      output:
        structure === undefined
          ? undefined
          : await checkOutput(o.schema, structure, { provider }),
      raw: response,
    });
  },

  async search(query, options = {}) {
    const { call, rest: o } = callSettings(options);
    checkSearch(o);

    const response = await raw.request("POST", "/search", {
      ...call,
      body: compact({
        additionalQueries: o.additionalQueries,
        category: o.category,
        contents: searchContents(o),
        endPublishedDate: dateTime(o.publishedBefore, true),
        excludeDomains: o.excludeDomains,
        includeDomains: o.includeDomains,
        moderation: o.moderation,
        numResults: o.limit,
        outputSchema: o.outputSchema,
        query,
        startPublishedDate: dateTime(o.publishedAfter, false),
        systemPrompt: o.systemPrompt,
        type: o.type,
        userLocation:
          o.country === undefined || o.country === ""
            ? undefined
            : { country: o.country },
      }),
    });

    const body = z.parse(SearchResponse, response);

    return compact({
      answer: generatedAnswer(body.output),
      meta: responseMeta(
        body,
        [...body.warnings, ...body.notices].filter((note) => note !== undefined)
      ),
      raw: response,
      results: body.results.map((item) => searchResult(item)),
    });
  },
});

/** Read, readMany and extract, all through `/contents`. */
const reading = (
  raw: RawClient
): Pick<ExaOperations, "extract" | "read" | "readMany"> => ({
  async extract<T>(url: string, options: ExaExtractOptions<T>) {
    const { call, rest: o } = callSettings(options);

    const { body, response, result } = await readOne(
      raw,
      url,
      extractBody(o),
      call
    );

    const { value: summary } = result.summary;

    if (summary === undefined) {
      throw new FieldworkError(
        "ProviderError",
        `exa returned no structured summary for ${url}`,
        { cause: response, provider }
      );
    }

    return compact({
      data: await checkOutput(o.schema, parseJson(provider, summary), {
        provider,
      }),
      meta: responseMeta(body),
      raw: response,
    });
  },

  async read(url, options = {}) {
    const { call, rest: o } = callSettings(options);

    const { body, response, result } = await readOne(
      raw,
      url,
      readBody(o),
      call
    );

    return compact({
      ...pageFrom(url, result),
      meta: responseMeta(body),
      raw: response,
    });
  },

  async readMany(urls, options = {}) {
    const { call, rest: o } = callSettings(options);

    if (urls.length === 0) {
      throw invalidRequest(provider, "readMany needs at least one URL");
    }

    if (urls.length > MAX_READ_URLS) {
      throw invalidRequest(
        provider,
        `readMany reads at most ${MAX_READ_URLS} URLs per call`
      );
    }

    const { body, response } = await fetchContents(
      raw,
      urls,
      readBody(o),
      call
    );

    const failed: FailedUrl[] = failedStatuses(body.statuses).map((status) => ({
      error: statusReason(status),
      url: status.id ?? "",
    }));

    return {
      failed,
      meta: responseMeta(body),
      pages: body.results.map((entry) => ({
        ...pageFrom("", entry.value),
        raw: entry.original,
      })),
      raw: response,
    };
  },
});

/** Research: a run Exa's agent works through, polled to its result. */
const researching = (raw: RawClient): Pick<ExaOperations, "research"> => ({
  async research<T>(question: string, options: ExaResearchOptions<T> = {}) {
    const { call, rest: o } = callSettings(options);
    checkResearch(o);

    return await runJob(
      provider,
      {
        check: async (id, request) =>
          runState(
            id,
            z.parse(
              RunEntry,
              await raw.request("GET", `/agent/runs/${segment(id)}`, request)
            )
          ),
        finish: async (run, id) => {
          // A resumed run echoes the request it was started with.
          const { outputSchema } = run.value.request;

          const structured =
            o.schema !== undefined ||
            (outputSchema !== undefined && outputSchema !== null);

          const result = researchResult(id, run, structured);

          return {
            ...result,
            output: await checkOutput(o.schema, result.output, { provider }),
          };
        },
        start: async () =>
          await startJob(
            raw,
            "/agent/runs",
            { ...call, body: researchBody(question, o) },
            RunStart,
            (reply) => reply.id
          ),
      },
      { ...call, interval: o.interval, resume: o.resume }
    );
  },
});

/**
 * An adapter for Exa: search, read, readMany, extract, answer, research and monitor. Pass it to `fieldwork({ adapter })`.
 *
 * Throws `Unauthorized` when neither `apiKey` nor `EXA_API_KEY` is set.
 */
export const exa = (config: ExaConfig = {}) => {
  const raw = createRawClient({
    baseUrl: config.baseUrl ?? "https://api.exa.ai",
    fetch: config.fetch,
    headers: {
      "x-api-key": requireKey(provider, config.apiKey, "EXA_API_KEY"),
    },
    provider,
    retries: config.retries,
  });

  const operations: ExaOperations = {
    ...searching(raw),
    ...reading(raw),
    ...researching(raw),
    monitor: exaMonitor(raw),
  };

  return defineAdapter({ name: provider, operations, raw });
};
