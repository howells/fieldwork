import { describe, expect, it } from "vitest";

import { parallel } from "../../src/adapters/parallel.js";
import { fieldwork } from "../../src/index.js";
import type { JsonObject } from "../../src/json.js";
import { fakeFetch, nth } from "../helpers.js";

const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const connect = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: parallel({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const run = (status: string, extra: JsonObject = {}) => ({
  interaction_id: "trun_1_int",
  is_active: ["queued", "running", "cancelling"].includes(status),
  processor: "base",
  run_id: "trun_1",
  status,
  ...extra,
});

describe("parallel search", () => {
  it("sends Parallel's v1 request with advanced settings", async () => {
    const { web, calls } = connect({ body: { results: [], search_id: "s" } });
    await web.search("porcelain tile", {
      country: "GB",
      includeDomains: ["tilebar.com", "docs.example.com/tiles"],
      limit: 5,
      maxAge: 3600,
      maxCharsPerResult: 800,
      maxCharsTotal: 4000,
      mode: "fast",
      objective: "Find porcelain tile makers",
      publishedAfter: "2026-01-01",
      queries: ["porcelain tile makers", "porcelain tile brands"],
      sessionId: "session-1",
    });

    expect(calls[0]).toMatchObject({
      headers: { "content-type": "application/json", "x-api-key": "k" },
      method: "POST",
    });
    expect(nth(calls, 0).url.pathname).toBe("/v1/search");
    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: {
        excerpt_settings: { max_chars_per_result: 800 },
        fetch_policy: { max_age_seconds: 3600 },
        location: "GB",
        max_results: 5,
        source_policy: {
          after_date: "2026-01-01",
          include_domains: ["tilebar.com", "docs.example.com/tiles"],
        },
      },
      max_chars_total: 4000,
      mode: "fast",
      objective: "Find porcelain tile makers",
      search_queries: ["porcelain tile makers", "porcelain tile brands"],
      session_id: "session-1",
    });
  });

  it("sends only the query when no option is set", async () => {
    const { web, calls } = connect({ body: { results: [], search_id: "s" } });
    await web.search("porcelain tile");

    expect(nth(calls, 0).body).toStrictEqual({
      objective: "porcelain tile",
      search_queries: ["porcelain tile"],
    });
  });

  it("normalizes results, the publish date and meta", async () => {
    const { web } = connect({
      body: {
        results: [
          {
            excerpts: ["Glazed ceramic", "3x8"],
            publish_date: "2026-03-04",
            title: "Portmore",
            url,
          },
          { excerpts: [], url: "https://b.test" },
        ],
        search_id: "search_1",
        session_id: "session-1",
        usage: [{ count: 1, name: "sku_search" }],
        warnings: [
          { message: "location ignored for this mode", type: "warning" },
        ],
      },
    });

    const response = await web.search("tile");

    expect(response.results).toStrictEqual([
      {
        publishedAt: "2026-03-04",
        snippet: "Glazed ceramic … 3x8",
        title: "Portmore",
        url,
      },
      { url: "https://b.test" },
    ]);
    expect(response.meta).toStrictEqual({
      requestId: "search_1",
      usage: { units: { sku_search: 1 } },
      warnings: ["location ignored for this mode"],
    });
    expect(response.raw).toMatchObject({ session_id: "session-1" });
  });

  it("refuses include and exclude domains together, since Parallel ignores the second", async () => {
    const { web, calls } = connect();

    await expect(
      web.search("tile", {
        excludeDomains: ["b.test"],
        includeDomains: ["a.test"],
      })
    ).rejects.toMatchObject({ code: "InvalidRequest", provider: "parallel" });
    expect(calls).toHaveLength(0);
  });

  it("refuses a maxAge below Parallel's 600 second minimum", async () => {
    const { web, calls } = connect();

    await expect(web.search("tile", { maxAge: 0 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(web.search("tile", { maxAge: 599 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses zero or non-integer character caps before sending", async () => {
    const { web, calls } = connect();

    await expect(
      web.search("tile", { maxCharsPerResult: 0 })
    ).rejects.toMatchObject({ code: "InvalidRequest", provider: "parallel" });
    await expect(
      web.search("tile", { maxCharsTotal: 0 })
    ).rejects.toMatchObject({ code: "InvalidRequest", provider: "parallel" });
    await expect(
      web.search("tile", { maxCharsTotal: 10.5 })
    ).rejects.toMatchObject({ code: "InvalidRequest", provider: "parallel" });
    expect(calls).toHaveLength(0);
  });
});

describe("parallel images", () => {
  it("searches /v1/images/search", async () => {
    const { web, calls } = connect({
      body: {
        results: [
          {
            height: 600,
            image_url: "https://img.test/a.jpg",
            source_page_url: url,
            title: "Aqua tile",
            width: 800,
          },
          {
            height: null,
            image_url: "https://img.test/b.jpg",
            source_page_url: "https://b.test",
            title: "Bare",
            width: null,
          },
        ],
        search_id: "img_1",
        session_id: "s",
        usage: [{ count: 1, name: "sku_image_search" }],
        warnings: [{ message: "max_results reduced", type: "warning" }],
      },
    });

    const images = await web.images("aqua glazed tile", {
      country: "GB",
      limit: 5,
      mode: "advanced",
      sessionId: "s",
    });

    expect(nth(calls, 0).url.pathname).toBe("/v1/images/search");
    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: { location: "GB", max_results: 5 },
      mode: "advanced",
      objective: "aqua glazed tile",
      search_queries: ["aqua glazed tile"],
      session_id: "s",
    });
    expect(images.results).toStrictEqual([
      {
        height: 600,
        sourceUrl: url,
        title: "Aqua tile",
        url: "https://img.test/a.jpg",
        width: 800,
      },
      {
        sourceUrl: "https://b.test",
        title: "Bare",
        url: "https://img.test/b.jpg",
      },
    ]);
    expect(images.meta).toStrictEqual({
      requestId: "img_1",
      usage: { units: { sku_image_search: 1 } },
      warnings: ["max_results reduced"],
    });
  });
});

describe("parallel read", () => {
  it("reads full content with Extract", async () => {
    const { web, calls } = connect({
      body: {
        errors: [],
        results: [{ full_content: "# Portmore", title: "Portmore", url }],
      },
    });

    const page = await web.read(url);

    expect(nth(calls, 0).url.pathname).toBe("/v1/extract");
    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: { full_content: true },
      urls: [url],
    });
    expect(page.markdown).toBe("# Portmore");
  });

  it("puts every setting inside advanced_settings", async () => {
    const { web, calls } = connect({
      body: { errors: [], extract_id: "e", results: [{ excerpts: [], url }] },
    });

    await web.read(url, {
      maxAge: 600,
      maxCharsPerResult: 700,
      maxCharsTotal: 900,
      maxContentChars: 5000,
      queries: ["finish"],
      query: "What is the finish?",
      sessionId: "s",
    });

    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: {
        excerpt_settings: { max_chars_per_result: 700 },
        fetch_policy: { max_age_seconds: 600 },
        full_content: { max_chars_per_result: 5000 },
      },
      max_chars_total: 900,
      objective: "What is the finish?",
      search_queries: ["finish"],
      session_id: "s",
      urls: [url],
    });
  });

  it("returns the publish date, excerpts and meta", async () => {
    const { web } = connect({
      body: {
        errors: [],
        extract_id: "extract_1",
        results: [
          {
            excerpts: ["Glazed ceramic"],
            full_content: "# Portmore",
            publish_date: "2026-02-03",
            title: "Portmore",
            url,
          },
        ],
        usage: [{ count: 1, name: "sku_extract_excerpts" }],
        warnings: [{ message: "page was cached", type: "warning" }],
      },
    });

    const page = await web.read(url);

    expect(page).toMatchObject({
      excerpts: ["Glazed ceramic"],
      markdown: "# Portmore",
      meta: {
        requestId: "extract_1",
        usage: { units: { sku_extract_excerpts: 1 } },
        warnings: ["page was cached"],
      },
      publishedAt: "2026-02-03",
      title: "Portmore",
      url,
    });
    expect(page.raw).toMatchObject({ extract_id: "extract_1" });
  });

  it("raises the per-URL error when the page cannot be read", async () => {
    const { web } = connect({
      body: {
        errors: [
          {
            content: "Forbidden",
            error_type: "fetch_error",
            http_status_code: 403,
            url,
          },
        ],
        results: [],
      },
    });

    await expect(web.read(url)).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("fetch_error: HTTP 403: Forbidden"),
    });
  });

  it("refuses a maxAge below the minimum", async () => {
    const { web, calls } = connect();

    await expect(web.read(url, { maxAge: 0 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses zero or non-integer character caps before sending", async () => {
    const { web, calls } = connect();

    await expect(web.read(url, { maxContentChars: 0 })).rejects.toMatchObject({
      code: "InvalidRequest",
      provider: "parallel",
    });
    await expect(web.read(url, { maxCharsPerResult: 0 })).rejects.toMatchObject(
      { code: "InvalidRequest", provider: "parallel" }
    );
    await expect(web.read(url, { maxCharsTotal: 0 })).rejects.toMatchObject({
      code: "InvalidRequest",
      provider: "parallel",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("parallel readMany", () => {
  it("reads several URLs in one call and lists the ones that failed", async () => {
    const other = "https://b.test/page";

    const { web, calls } = connect({
      body: {
        errors: [
          {
            content: "Not found",
            error_type: "fetch_error",
            http_status_code: 404,
            url: other,
          },
        ],
        extract_id: "extract_2",
        results: [
          { full_content: "# A", publish_date: "2026-01-01", title: "A", url },
        ],
        usage: [{ count: 2, name: "sku_extract_excerpts" }],
      },
    });

    const batch = await web.readMany([url, other], { query: "finish" });

    expect(nth(calls, 0).url.pathname).toBe("/v1/extract");
    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: { full_content: true },
      objective: "finish",
      urls: [url, other],
    });
    expect(batch).toMatchObject({
      failed: [{ error: "fetch_error: HTTP 404: Not found", url: other }],
      id: "extract_2",
      meta: {
        requestId: "extract_2",
        usage: { units: { sku_extract_excerpts: 2 } },
      },
      pages: [{ markdown: "# A", publishedAt: "2026-01-01", title: "A", url }],
    });
  });

  it("refuses more than 20 URLs before sending", async () => {
    const { web, calls } = connect();
    const urls = Array.from({ length: 21 }, (_, i) => `https://a.test/${i}`);

    await expect(web.readMany(urls)).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("parallel extract", () => {
  const output = {
    basis: [
      {
        citations: [{ excerpts: ["SKU TLPRSRNAQU3X8"], url }],
        confidence: "high",
        field: "sku",
        reasoning: "Printed on the page",
      },
    ],
    content: { sku: "TLPRSRNAQU3X8" },
    type: "json",
  };

  it("extracts through a Task run and keeps its basis", async () => {
    const { web, calls } = connect(
      { body: run("queued") },
      { body: run("completed") },
      {
        body: {
          output,
          run: run("completed", {
            warnings: [{ message: "one field was guessed", type: "warning" }],
          }),
        },
      }
    );

    const result = await web.extract(url, {
      country: "GB",
      interval: 1,
      metadata: { source: "test" },
      schema,
    });

    expect(calls.map((call) => call.method)).toStrictEqual([
      "POST",
      "GET",
      "GET",
    ]);
    expect(calls.map((call) => call.url.pathname)).toStrictEqual([
      "/v1/tasks/runs",
      "/v1/tasks/runs/trun_1",
      "/v1/tasks/runs/trun_1/result",
    ]);
    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: { location: "GB" },
      input: {
        instructions:
          "Extract the values in the output schema from this page only.",
        url,
      },
      metadata: { source: "test" },
      processor: "base",
      source_policy: {
        include_domains: [
          "www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html",
        ],
      },
      task_spec: { output_schema: { json_schema: schema, type: "json" } },
    });
    expect(result).toMatchObject({
      data: { sku: "TLPRSRNAQU3X8" },
      fields: [
        {
          citations: [{ excerpts: ["SKU TLPRSRNAQU3X8"], url }],
          confidence: "high",
          field: "sku",
          reasoning: "Printed on the page",
        },
      ],
      meta: { requestId: "trun_1", warnings: ["one field was guessed"] },
    });
  });

  it("asks Parallel for its auto schema when no schema is given", async () => {
    const { web, calls } = connect(
      { body: run("queued") },
      { body: run("completed") },
      {
        body: {
          output: {
            basis: [],
            content: { title: "Portmore" },
            output_schema: { type: "object" },
            type: "json",
          },
          run: run("completed"),
        },
      }
    );

    const result = await web.extract<{ title: string }>(url, {
      interval: 1,
      processor: "pro",
    });

    expect(nth(calls, 0).body).toMatchObject({
      processor: "pro",
      task_spec: { output_schema: { type: "auto" } },
    });
    expect(result.data).toStrictEqual({ title: "Portmore" });
  });

  it("raises JobFailed with the run id when the run fails", async () => {
    const { web } = connect(
      { body: run("queued") },
      {
        body: run("failed", {
          error: { message: "could not read the page", ref_id: "e1" },
        }),
      }
    );

    await expect(
      web.extract(url, { interval: 1, schema })
    ).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "trun_1",
      message: expect.stringContaining("could not read the page"),
      retryable: false,
    });
  });

  it("raises JobFailed with the run id when a completed run has no content", async () => {
    const result = {
      output: { basis: [], type: "json" },
      run: run("completed"),
    };

    const { web } = connect(
      { body: run("queued") },
      { body: run("completed") },
      { body: result }
    );

    await expect(
      web.extract(url, { interval: 1, schema })
    ).rejects.toMatchObject({
      cause: result,
      code: "JobFailed",
      jobId: "trun_1",
    });
  });

  it("refuses a URL it cannot parse as InvalidRequest, before sending", async () => {
    const { web, calls } = connect();

    await expect(web.extract("not a url", { schema })).rejects.toMatchObject({
      code: "InvalidRequest",
      message: "parallel cannot extract not a url: it is not a URL",
      provider: "parallel",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("parallel capabilities", () => {
  it("offers only what Parallel has", () => {
    const { web } = connect();

    expect(web.capabilities).toMatchObject({
      act: false,
      answer: true,
      browser: false,
      crawl: false,
      decide: true,
      discover: true,
      extract: true,
      images: true,
      map: false,
      monitor: true,
      parse: false,
      product: false,
      read: true,
      readMany: true,
      research: true,
      search: true,
      // Parallel's balance API takes an OAuth token, not the API key.
      usage: false,
    });
  });

  it("refuses a capability Parallel lacks instead of falling back", async () => {
    const { web, calls } = connect();
    // @ts-expect-error Parallel has no account usage call for an API key.
    // oxlint-disable-next-line typescript/no-unsafe-call -- calling the missing method is the point of the test
    const attempt = web.usage();

    await expect(attempt).rejects.toMatchObject({ code: "Unsupported" });
    expect(calls).toHaveLength(0);
  });
});
