// Firecrawl's crawls and batch scrapes: jobs whose results come back in pages
// that link to the next, with the pages that failed listed apart.

import * as z from "zod/mini";

import { segment } from "../../http.js";
import type { RawClient } from "../../http.js";
import { runJob, startJob } from "../../job.js";
import type { JobSettings } from "../../job.js";
import type { CallOptions, FailedUrl } from "../../types.js";
import { callSettings, compact, meta, presentPages } from "../../util.js";
import type { FirecrawlOperations } from "./options.js";
import { crawlBody, readBody } from "./request.js";
import { batchState, failedPages, toPage } from "./response.js";
import { Batch, BatchErrors, CrawlStart, RunStart } from "./shapes.js";
import type { BatchBlock, BatchErrorsBlock } from "./shapes.js";
import { provider } from "./shared.js";

/** A finished crawl or batch scrape: every page of results and the pages that failed. */
interface BatchJob {
  batches: BatchBlock[];
  errors: BatchErrorsBlock;
  failed: FailedUrl[];
  first: BatchBlock;
}

/** The path of a `next` link, absolute or relative to the base URL, so the next page of results goes through the same client. */
const pathOf = (baseUrl: string, link: string): string => {
  const base = new URL(`${baseUrl.replace(/\/$/u, "")}/`);
  const next = new URL(link, base);

  return next.pathname.slice(base.pathname.length - 1) + next.search;
};

/**
 * This page of results and every one after it, in order: each `next` link is
 * followed only once the page that names it has come back.
 */
const readBatches = async (
  raw: RawClient,
  baseUrl: string,
  batch: BatchBlock,
  request: CallOptions
): Promise<BatchBlock[]> => {
  const { next } = batch.value;

  if (next === undefined) {
    return [batch];
  }

  const following = z.parse(
    Batch,
    await raw.request("GET", pathOf(baseUrl, next), request)
  );

  return [batch, ...(await readBatches(raw, baseUrl, following, request))];
};

/**
 * Runs a crawl or batch scrape: waits for it, then reads every page of its
 * results and the pages that failed.
 */
const batchJob = async <Result>(
  raw: RawClient,
  baseUrl: string,
  kind: "crawl" | "batch/scrape",
  start: () => Promise<string>,
  settings: JobSettings,
  finish: (job: BatchJob, id: string) => Result
): Promise<Result> =>
  await runJob(
    provider,
    {
      check: async (id, request) =>
        batchState(
          kind,
          id,
          z.parse(
            Batch,
            await raw.request("GET", `/${kind}/${segment(id)}`, request)
          )
        ),
      finish: async (first, id) => {
        const path = `/${kind}/${segment(id)}`;

        const request = {
          retries: settings.retries,
          signal: settings.signal,
        };

        const batches = await readBatches(raw, baseUrl, first, request);

        // Pages that failed show up only here, and robots.txt blocks with them.
        const errors = z.parse(
          BatchErrors,
          await raw.request("GET", `${path}/errors`, request)
        );

        return finish(
          { batches, errors, failed: failedPages(errors), first },
          id
        );
      },
      start,
    },
    settings
  );

/** `crawl` and `readMany`, the two batch jobs, calling through `raw`. */
export const batching = (
  raw: RawClient,
  baseUrl: string
): Pick<FirecrawlOperations, "crawl" | "readMany"> => ({
  async crawl(url, options = {}) {
    const { call, rest: o } = callSettings(options);

    return await batchJob(
      raw,
      baseUrl,
      "crawl",
      async () =>
        await startJob(
          raw,
          "/crawl",
          { ...call, body: crawlBody(url, o) },
          CrawlStart,
          (reply) => reply.id
        ),
      { ...call, interval: o.interval, resume: o.resume },
      (job, id) => {
        const { robotsBlocked } = job.errors.value;

        const { pages, gone } = presentPages(
          job.batches.flatMap((batch) =>
            batch.value.data.map((item) => ({
              ...toPage(item.value, url),
              raw: item.original,
            }))
          )
        );

        return compact({
          failed: [...job.failed, ...gone],
          id,
          meta: meta({ credits: job.first.value.creditsUsed, requestId: id }),
          pages,
          raw: {
            batches: job.batches.map((batch) => batch.original),
            errors: job.errors.original,
          },
          robotsBlocked: robotsBlocked.length > 0 ? robotsBlocked : undefined,
          total: job.first.value.total,
        });
      }
    );
  },

  async readMany(urls, options = {}) {
    const { call, rest: o } = callSettings(options);
    const { interval, resume, maxConcurrency, ignoreInvalidURLs, ...read } = o;
    // A resumed batch has no start response: no URLs were rejected at the start.
    let started = z.parse(RunStart, {});

    return await batchJob(
      raw,
      baseUrl,
      "batch/scrape",
      async () =>
        await startJob(
          raw,
          "/batch/scrape",
          {
            ...call,
            body: compact({
              urls,
              ...readBody(read),
              ignoreInvalidURLs,
              maxConcurrency,
            }),
          },
          RunStart,
          (reply) => {
            started = reply;

            return reply.value.id;
          }
        ),
      { ...call, interval, resume },
      (job, id) => {
        const rejected = started.value.invalidURLs.map((url) => ({
          error: "invalid URL",
          url,
        }));

        const { pages, gone } = presentPages(
          job.batches.flatMap((batch) =>
            batch.value.data.map((item) => ({
              ...toPage(item.value, ""),
              raw: item.original,
            }))
          )
        );

        return compact({
          failed: [...job.failed, ...rejected, ...gone],
          id,
          meta: meta({ credits: job.first.value.creditsUsed, requestId: id }),
          pages,
          raw: {
            batches: job.batches.map((batch) => batch.original),
            errors: job.errors.original,
            started: started.original,
          },
        });
      }
    );
  },
});
