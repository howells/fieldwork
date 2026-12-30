// The LlamaParse adapter: `parse` uploads a document, runs it through `runJob`
// and normalizes the result. llamaparse/response.ts holds the response schemas and
// the box conversion.

import * as z from "zod/mini";

import { defineAdapter } from "../adapter.js";
import { documentPart, documentUrl, refuseLarger } from "../document.js";
import { FieldworkError } from "../errors.js";
import { createRawClient, readSigned, requireKey, segment } from "../http.js";
import type { RawClient } from "../http.js";
import { jobState, runJob, startJob } from "../job.js";
import type { JobStates } from "../job.js";
import type {
  CallOptions,
  DocumentInput,
  DocumentUrl,
  ParsedDocument,
} from "../types.js";
import { callSettings, compact, meta, parseJson } from "../util.js";
import {
  documentBlocks,
  ItemsPage,
  JobResult,
  JobStart,
  pageSizes,
} from "./llamaparse/response.js";
import type { JobResultBlock } from "./llamaparse/response.js";

/** Settings for `llamaparse()`. */
export interface LlamaParseConfig {
  /** Defaults to the LLAMA_CLOUD_API_KEY environment variable. */
  apiKey?: string;
  /** Defaults to https://api.cloud.llamaindex.ai; the EU region is https://api.cloud.eu.llamaindex.ai. */
  baseUrl?: string;
  /** Defaults to the global `fetch`. It also downloads result files from the presigned URLs LlamaParse returns. A test passes a fake. */
  fetch?: typeof fetch;
  /** Repeats of a request that can succeed on repeat; 2 unless set. `0` turns retrying off. */
  retries?: number;
}

/**
 * LlamaParse's tiers, cheapest first. `fast` reads the text layer only, with
 * no AI model; `agentic` reads tables, scans and multi-column layouts.
 */
export type LlamaParseTier =
  | "fast"
  | "cost_effective"
  | "agentic"
  | "agentic_plus";

/** Options for `parse`. */
export interface LlamaParseParseOptions extends CallOptions {
  /** Defaults to "agentic". */
  tier?: LlamaParseTier;
  /** The parser version: "latest" (the default) or a date such as "2026-09-28". */
  version?: string;
  /** Return layout blocks with positions, and each page's size in points. */
  blocks?: boolean;
  /**
   * Also return where each word, line and table cell sits in each block, and
   * each line of a cell, from a second download. Returns blocks too.
   */
  wordBoxes?: boolean;
  /** Leave out text a reader cannot see, such as white text on white. */
  ignoreHiddenText?: boolean;
  /**
   * Also return a picture of each page as `pages[].image`, an address that
   * expires after about an hour. Collect fresh addresses with
   * `parse({ resume: id, pageImages: true })`; a parse started without
   * `pageImages` saved no pictures, so resuming it with them throws.
   * LlamaParse draws no pictures of a spreadsheet, so its pages come back
   * without `image`.
   */
  pageImages?: boolean;
  /** The id of a job from an error's `jobId`; waits for it instead of starting another. */
  resume?: string;
  /** Milliseconds between checks. Defaults to 2000. */
  interval?: number;
}

/** Options for collecting an earlier parse by its id, without the file. */
export type LlamaParseResumeOptions = Omit<LlamaParseParseOptions, "resume"> & {
  resume: string;
};

/** What the LlamaParse adapter offers. */
export interface LlamaParseOperations {
  parse: {
    /** Uploads the file and waits for the parse. An error after the upload carries `jobId`. */
    (
      document: DocumentInput | DocumentUrl,
      options?: LlamaParseParseOptions
    ): Promise<ParsedDocument>;
    /** Collects an earlier parse by its id, without sending the file again. */
    (options: LlamaParseResumeOptions): Promise<ParsedDocument>;
  };
}

const provider = "llamaparse";

/** LlamaParse names each page's screenshot `page_<n>.jpg`. */
const PAGE_IMAGE = /^page_(?<page>\d+)\.jpg$/u;

/** The largest file LlamaParse takes, in megabytes. */
const MAX_PARSE_MB = 512;

/** The upload's `configuration`. The tier and version are always sent; the rest only when asked for. */
const configuration = (o: LlamaParseParseOptions) =>
  compact({
    output_options:
      o.wordBoxes === true || o.pageImages === true
        ? compact({
            granular_bboxes:
              o.wordBoxes === true ? ["word", "line", "cell"] : undefined,
            images_to_save: o.pageImages === true ? ["screenshot"] : undefined,
          })
        : undefined,
    processing_options:
      o.ignoreHiddenText === true
        ? { ignore: { ignore_hidden_text: true } }
        : undefined,
    tier: o.tier ?? "agentic",
    version: o.version ?? "latest",
  });

/** Uploads the file and returns the job id. Refuses a missing document, or a file over the size limit, before sending. */
const startParse = async (
  raw: RawClient,
  document: DocumentInput | DocumentUrl | undefined,
  o: LlamaParseParseOptions,
  call: CallOptions
) => {
  if (document === undefined) {
    throw new FieldworkError(
      "InvalidRequest",
      "parse needs a document, or resume with the id of an earlier parse",
      { provider }
    );
  }

  if (document.url !== undefined) {
    return await startJob(
      raw,
      "/api/v2/parse",
      {
        ...call,
        body: {
          ...configuration(o),
          source_url: documentUrl(provider, document),
        },
      },
      JobStart,
      (reply) => reply.id
    );
  }

  refuseLarger(provider, document, MAX_PARSE_MB);
  const form = new FormData();
  form.set("configuration", JSON.stringify(configuration(o)));
  form.set("file", documentPart(document), document.name);

  return await startJob(
    raw,
    "/api/v2/parse/upload",
    { ...call, form },
    JobStart,
    (reply) => reply.id
  );
};

// LlamaParse's job statuses, always sent: the `Job` model in
// github.com/run-llama/llama-cloud-py, src/llama_cloud/types/parsing_get_response.py.
const JOB_STATES: JobStates = {
  done: ["COMPLETED"],
  failed: ["FAILED", "CANCELLED"],
  running: ["PENDING", "RUNNING"],
};

/** The result once the job has completed, undefined while it runs; throws `JobFailed` when LlamaParse failed or cancelled it. */
const finished = (id: string, found: JobResultBlock) => {
  const { error_message: message, status } = found.value.job;

  const state = jobState(provider, id, JOB_STATES, {
    original: found.original,
    value: status,
  });

  if (state === "failed") {
    throw new FieldworkError(
      "JobFailed",
      `llamaparse job ${status?.toLowerCase()}${message === undefined ? "" : `: ${message}`}`,
      { cause: found.original, provider }
    );
  }

  return state === "done" ? found : undefined;
};

/** The grounded items: one JSON line per page, each page's items with word, line and cell boxes. */
const groundedPages = async (
  found: JobResultBlock,
  options: { fetch?: typeof fetch; signal?: AbortSignal }
) => {
  const url = found.value.result_content_metadata.grounded_items.presigned_url;

  if (url === undefined) {
    throw new FieldworkError(
      "ProviderError",
      "llamaparse finished without the word boxes it was asked for",
      { cause: found.original, provider }
    );
  }

  const text = await readSigned(provider, url, options);

  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => parseJson(provider, line));
};

/**
 * Spreadsheet files, which LlamaParse reads sheet by sheet into tables and
 * never draws, so it saves no page pictures for them: the inputs its
 * Spreadsheets page lists, by extension.
 */
const SPREADSHEET =
  /\.(?:csv|dbf|dif|numbers|ods|slk|tsv|xls|xlsb|xlsm|xlsx)$/iu;

/**
 * Each page's picture, keyed by page number, from the job's saved
 * screenshots; empty when LlamaParse drew none for a job that asked.
 * LlamaParse does not say what a job asked for, so a job counts as having
 * asked when this call started it with `pageImages`, or when its file is a
 * spreadsheet, which has no pictures whatever it asked. A resumed job with
 * no pictures otherwise was started without `pageImages`, and throws.
 */
const pageImageAddresses = (
  found: JobResultBlock,
  id: string,
  started: boolean
) => {
  const addresses = new Map<number, string>();

  for (const image of found.value.images_content_metadata.images) {
    const page = PAGE_IMAGE.exec(image.filename ?? "")?.groups?.page;

    if (page !== undefined && image.presigned_url !== undefined) {
      addresses.set(Number(page), image.presigned_url);
    }
  }

  const asked = started || SPREADSHEET.test(found.value.job.name ?? "");

  if (addresses.size === 0 && !asked) {
    throw new FieldworkError(
      "ProviderError",
      `llamaparse job ${id} has no page pictures; only a parse started with pageImages saves them`,
      { cause: found.original, provider }
    );
  }

  return addresses;
};

/** The finished job as a document, with word boxes and page pictures when they were asked for. */
const parsedDocument = async (
  found: JobResultBlock,
  id: string,
  o: LlamaParseParseOptions,
  read: { fetch?: typeof fetch; signal?: AbortSignal },
  started: boolean
): Promise<ParsedDocument> => {
  // A blank page still arrives as a page; a finished job with none lost its output.
  if (found.value.markdown.pages.length === 0) {
    throw new FieldworkError(
      "ProviderError",
      `llamaparse finished job ${id} without any pages of Markdown`,
      { cause: found.original, provider }
    );
  }

  const grounded =
    o.wordBoxes === true ? await groundedPages(found, read) : undefined;

  const images =
    o.pageImages === true ? pageImageAddresses(found, id, started) : undefined;

  let laidOut;

  if (grounded !== undefined) {
    laidOut = grounded.map((row) => z.parse(ItemsPage, row));
  } else if (o.blocks === true) {
    laidOut = found.value.items.pages;
  }

  const sizes = laidOut === undefined ? undefined : pageSizes(laidOut);

  const pages = found.value.markdown.pages.flatMap((page) => {
    if (page.page_number === undefined) {
      return [];
    }

    const image = images?.get(page.page_number);

    // Pictures of some pages but not this one is a lost picture, not a format LlamaParse never draws.
    if (images !== undefined && images.size > 0 && image === undefined) {
      throw new FieldworkError(
        "ProviderError",
        `llamaparse job ${id} has no picture of page ${page.page_number}`,
        { cause: found.original, provider }
      );
    }

    const size = sizes?.get(page.page_number);

    return [
      compact({
        height: size?.height,
        image,
        markdown: page.markdown ?? "",
        pageNumber: page.page_number,
        width: size?.width,
      }),
    ];
  });

  return compact({
    blocks: laidOut === undefined ? undefined : documentBlocks(laidOut),
    id,
    markdown: pages.map((page) => page.markdown).join("\n\n"),
    meta: meta({ credits: found.value.job.usage.credits }),
    pages,
    raw:
      grounded === undefined
        ? found.original
        : { groundedItems: grounded, job: found.original },
  });
};

/** Runs the job. `expand` names the sections of the result to include; blocks, word boxes and page images each add one. */
const parse = async (
  raw: RawClient,
  document: DocumentInput | DocumentUrl | undefined,
  options: LlamaParseParseOptions,
  fetchImpl: typeof fetch | undefined
): Promise<ParsedDocument> => {
  const { call, rest: o } = callSettings(options);
  const blocks = o.blocks === true || o.wordBoxes === true;
  // Set when this call uploads the file, so the job asked for exactly what `o` asks for.
  let started = false;

  const expand = [
    "markdown",
    "usage",
    ...(blocks ? ["items"] : []),
    ...(o.pageImages === true ? ["images_content_metadata"] : []),
  ].join(",");

  return await runJob(
    provider,
    {
      check: async (id, request) =>
        finished(
          id,
          z.parse(
            JobResult,
            await raw.request("GET", `/api/v2/parse/${segment(id)}`, {
              ...request,
              query: { expand },
            })
          )
        ),
      finish: async (found, id) =>
        await parsedDocument(
          found,
          id,
          o,
          {
            fetch: fetchImpl,
            signal: call.signal,
          },
          started
        ),
      start: async () => {
        started = true;

        return await startParse(raw, document, o, call);
      },
    },
    { ...call, interval: o.interval, resume: o.resume }
  );
};

/**
 * An adapter for LlamaParse: parse. Pass it to `fieldwork({ adapter })`.
 *
 * Throws `Unauthorized` when neither `apiKey` nor `LLAMA_CLOUD_API_KEY` is set.
 */
export const llamaparse = (config: LlamaParseConfig = {}) => {
  const raw = createRawClient({
    baseUrl: config.baseUrl ?? "https://api.cloud.llamaindex.ai",
    fetch: config.fetch,
    headers: {
      authorization: `Bearer ${requireKey(provider, config.apiKey, "LLAMA_CLOUD_API_KEY")}`,
    },
    provider,
    retries: config.retries,
  });

  const operations: LlamaParseOperations = {
    async parse(
      first: DocumentInput | DocumentUrl | LlamaParseResumeOptions,
      options: LlamaParseParseOptions = {}
    ) {
      return "resume" in first
        ? await parse(raw, undefined, first, config.fetch)
        : await parse(raw, first, options, config.fetch);
    },
  };

  return defineAdapter({ name: provider, operations, raw });
};
