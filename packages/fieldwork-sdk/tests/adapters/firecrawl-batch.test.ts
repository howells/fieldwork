import { describe, expect, it } from "vitest";

import { firecrawl } from "../../src/adapters/firecrawl.js";
import type { FirecrawlReadManyOptions } from "../../src/adapters/firecrawl.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: firecrawl({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const requests = (calls: { method: string; url: URL }[]) =>
  calls.map((call) => `${call.method} ${call.url.pathname}`);

const batchReplies = () => [
  { body: { id: "b1", invalidURLs: ["not a url"], success: true } },
  { body: { completed: 1, status: "scraping", total: 3 } },
  {
    body: {
      creditsUsed: 2,
      data: [{ markdown: "a", metadata: { url: "https://s.test/a" } }],
      next: "https://api.firecrawl.dev/v2/batch/scrape/b1?skip=1",
      status: "completed",
      total: 2,
    },
  },
  {
    body: {
      data: [{ markdown: "b", metadata: { url: "https://s.test/b" } }],
      status: "completed",
    },
  },
  {
    body: {
      errors: [{ error: "timed out", id: "e1", url: "https://s.test/c" }],
      robotsBlocked: [],
    },
  },
];

describe("firecrawl readMany", () => {
  const urls = [
    "https://s.test/a",
    "https://s.test/b",
    "https://s.test/c",
    "not a url",
  ];

  const settings = {
    include: ["links"],
    interval: 1,
    maxAge: 60,
    maxConcurrency: 2,
  } satisfies FirecrawlReadManyOptions;

  it("starts a batch scrape job and follows it to its last page of results", async () => {
    const { web, calls } = client(...batchReplies());
    await web.readMany(urls, settings);

    expect(requests(calls)).toStrictEqual([
      "POST /v2/batch/scrape",
      "GET /v2/batch/scrape/b1",
      "GET /v2/batch/scrape/b1",
      "GET /v2/batch/scrape/b1",
      "GET /v2/batch/scrape/b1/errors",
    ]);
    expect(calls[0]?.body).toStrictEqual({
      formats: ["markdown", "links"],
      maxAge: 60_000,
      maxConcurrency: 2,
      urls,
    });
    expect(calls[3]?.url.search).toBe("?skip=1");
  });

  it("returns every page, the URLs that failed, and the job's credits", async () => {
    const { web } = client(...batchReplies());
    const batch = await web.readMany(urls, settings);

    expect(batch.pages.map((page) => page.url)).toStrictEqual([
      "https://s.test/a",
      "https://s.test/b",
    ]);
    expect(batch).toMatchObject({
      failed: [
        { error: "timed out", url: "https://s.test/c" },
        { error: "invalid URL", url: "not a url" },
      ],
      id: "b1",
      meta: { requestId: "b1", usage: { credits: 2 } },
    });
  });

  it("lists a page that answered 404 as failed, not as a page", async () => {
    const { web } = client(
      {
        body: {
          data: [
            {
              markdown: "a",
              metadata: { statusCode: 200, url: "https://s.test/a" },
            },
            {
              markdown: "gone",
              metadata: { statusCode: 404, url: "https://s.test/b" },
            },
          ],
          status: "completed",
        },
      },
      { body: { errors: [] } }
    );

    const batch = await web.readMany([], { resume: "b8" });

    expect(batch.pages.map((page) => page.url)).toStrictEqual([
      "https://s.test/a",
    ]);
    expect(batch.failed).toStrictEqual([
      { error: "the page returned 404", url: "https://s.test/b" },
    ]);
  });

  it("resumes a job by id without starting another", async () => {
    const { web, calls } = client(
      {
        body: {
          data: [{ markdown: "a", metadata: { url: "https://s.test/a" } }],
          status: "completed",
        },
      },
      { body: { errors: [] } }
    );

    const batch = await web.readMany([], { resume: "b9" });

    expect(batch.pages).toHaveLength(1);
    expect(requests(calls)).toStrictEqual([
      "GET /v2/batch/scrape/b9",
      "GET /v2/batch/scrape/b9/errors",
    ]);
  });

  it("keeps the job id when the batch fails", async () => {
    const { web } = client({ body: { status: "failed" } });

    await expect(web.readMany([], { resume: "b10" })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "b10",
    });
  });
});

describe("firecrawl crawl", () => {
  it("follows crawl pages until the last batch", async () => {
    const { web, calls } = client(
      { body: { id: "c1", success: true } },
      { body: { status: "scraping" } },
      {
        body: {
          creditsUsed: 2,
          data: [{ markdown: "a", metadata: { url: "https://s.test/a" } }],
          next: "https://api.firecrawl.dev/v2/crawl/c1?skip=1",
          status: "completed",
          total: 2,
        },
      },
      {
        body: {
          data: [{ markdown: "b", metadata: { url: "https://s.test/b" } }],
          status: "completed",
        },
      },
      { body: { errors: [] } }
    );

    const crawl = await web.crawl("https://s.test", { interval: 1, limit: 2 });

    expect(crawl.pages.map((page) => page.url)).toStrictEqual([
      "https://s.test/a",
      "https://s.test/b",
    ]);
    expect(nth(calls, 3).url.pathname + nth(calls, 3).url.search).toBe(
      "/v2/crawl/c1?skip=1"
    );
    expect(nth(calls, 4).url.pathname).toBe("/v2/crawl/c1/errors");
  });

  it("sends the crawl options by Firecrawl's names", async () => {
    const { web, calls } = client(
      { body: { id: "c2", success: true } },
      { body: { data: [], status: "completed" } },
      { body: { errors: [] } }
    );

    await web.crawl("https://s.test", {
      allowSubdomains: true,
      crawlEntireDomain: true,
      excludePaths: ["^/blog/.*"],
      includePaths: ["^/products/.*"],
      interval: 1,
      limit: 20,
      maxDiscoveryDepth: 3,
      prompt: "only product pages",
      scrapeOptions: { include: ["links"], maxAge: 10, onlyMainContent: true },
      sitemap: "include",
    });

    expect(nth(calls, 0).body).toStrictEqual({
      allowSubdomains: true,
      crawlEntireDomain: true,
      excludePaths: ["^/blog/.*"],
      includePaths: ["^/products/.*"],
      limit: 20,
      maxDiscoveryDepth: 3,
      prompt: "only product pages",
      scrapeOptions: {
        formats: ["markdown", "links"],
        maxAge: 10_000,
        onlyMainContent: true,
      },
      sitemap: "include",
      url: "https://s.test",
    });
  });

  it("reports failed pages, robots blocks, totals and credits", async () => {
    const { web } = client(
      { body: { id: "c3", success: true } },
      {
        body: {
          completed: 2,
          creditsUsed: 3,
          data: [{ markdown: "a", metadata: { url: "https://s.test/a" } }],
          status: "completed",
          total: 3,
        },
      },
      {
        body: {
          errors: [{ error: "403", id: "e", url: "https://s.test/x" }],
          robotsBlocked: ["https://s.test/private"],
        },
      }
    );

    const crawl = await web.crawl("https://s.test", { interval: 1 });

    expect(crawl).toMatchObject({
      failed: [{ error: "403", url: "https://s.test/x" }],
      id: "c3",
      meta: { requestId: "c3", usage: { credits: 3 } },
      robotsBlocked: ["https://s.test/private"],
      total: 3,
    });
  });

  it("lists pages that answered 404 or 410 as failed, after the job's own failures", async () => {
    const { web } = client(
      {
        body: {
          data: [
            {
              markdown: "a",
              metadata: { statusCode: 200, url: "https://s.test/a" },
            },
            {
              markdown: "gone",
              metadata: { statusCode: 404, url: "https://s.test/b" },
            },
            {
              markdown: "removed",
              metadata: { statusCode: 410, url: "https://s.test/c" },
            },
          ],
          status: "completed",
          total: 4,
        },
      },
      {
        body: {
          errors: [{ error: "403", id: "e", url: "https://s.test/x" }],
          robotsBlocked: ["https://s.test/private"],
        },
      }
    );

    const crawl = await web.crawl("https://s.test", { resume: "c9" });

    expect(crawl.pages.map((page) => page.url)).toStrictEqual([
      "https://s.test/a",
    ]);
    expect(crawl.failed).toStrictEqual([
      { error: "403", url: "https://s.test/x" },
      { error: "the page returned 404", url: "https://s.test/b" },
      { error: "the page returned 410", url: "https://s.test/c" },
    ]);
    expect(crawl).toMatchObject({
      id: "c9",
      meta: { requestId: "c9" },
      raw: {
        batches: [
          {
            data: [
              { markdown: "a" },
              { markdown: "gone" },
              { markdown: "removed" },
            ],
          },
        ],
      },
      robotsBlocked: ["https://s.test/private"],
      total: 4,
    });
  });

  it("keeps the job id when the crawl ends failed or cancelled", async () => {
    const { web } = client(
      { body: { id: "c4", success: true } },
      { body: { status: "cancelled" } }
    );

    await expect(
      web.crawl("https://s.test", { interval: 1 })
    ).rejects.toMatchObject({ code: "JobFailed", jobId: "c4" });
  });

  it("fails at once, with the job id, on a status Firecrawl does not document", async () => {
    const { web, calls } = client(
      { body: { id: "c6", success: true } },
      { body: { status: "paused" } }
    );

    await expect(
      web.crawl("https://s.test", { interval: 1 })
    ).rejects.toMatchObject({
      cause: { status: "paused" },
      code: "ProviderError",
      jobId: "c6",
      message: expect.stringContaining('"paused"'),
    });
    expect(calls).toHaveLength(2);
  });

  it("keeps checking a crawl whose reply has no status, which Firecrawl does not promise", async () => {
    const { web } = client(
      { body: { id: "c7", success: true } },
      { body: { success: true } },
      { body: { data: [], status: "completed" } },
      { body: { errors: [] } }
    );

    await expect(
      web.crawl("https://s.test", { interval: 1 })
    ).resolves.toMatchObject({ id: "c7", pages: [] });
  });

  it("follows a next link given as a path", async () => {
    const { web, calls } = client(
      {
        body: {
          data: [{ markdown: "a", metadata: { url: "https://s.test/a" } }],
          next: "/v2/crawl/c8?skip=1",
          status: "completed",
        },
      },
      {
        body: {
          data: [{ markdown: "b", metadata: { url: "https://s.test/b" } }],
          status: "completed",
        },
      },
      { body: { errors: [] } }
    );

    const crawl = await web.crawl("https://s.test", { resume: "c8" });

    expect(crawl.pages).toHaveLength(2);
    expect(nth(calls, 1).url.href).toBe(
      "https://api.firecrawl.dev/v2/crawl/c8?skip=1"
    );
  });

  it("resumes a crawl by job id", async () => {
    const { web, calls } = client(
      { body: { data: [], status: "completed" } },
      { body: { errors: [] } }
    );

    await web.crawl("https://s.test", { resume: "c5" });

    expect(requests(calls)).toStrictEqual([
      "GET /v2/crawl/c5",
      "GET /v2/crawl/c5/errors",
    ]);
  });
});
