import { describe, expect, it } from "vitest";

import { tavily } from "../../src/adapters/tavily.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const schema = {
  properties: { sku: { description: "The SKU", type: "string" } },
  required: ["sku"],
  type: "object",
};

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const make = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  const web = fieldwork({
    adapter: tavily({ apiKey: "k", fetch, retries: 0 }),
  });

  return { calls, web };
};

describe("tavily answer", () => {
  it("asks search for a basic answer by default", async () => {
    const { web, calls } = make({
      body: { answer: "Blue", results: [] },
    });

    await web.answer("What colour is Portmore Aqua?");

    expect(calls[0]).toMatchObject({
      body: {
        include_answer: "basic",
        include_usage: true,
        query: "What colour is Portmore Aqua?",
      },
      method: "POST",
      url: { pathname: "/search" },
    });
  });

  it("passes the answer depth and search options", async () => {
    const { web, calls } = make({ body: { answer: "Blue", results: [] } });
    await web.answer("q", {
      answerDepth: "advanced",
      limit: 3,
      recency: "year",
      searchDepth: "advanced",
    });

    expect(nth(calls, 0).body).toMatchObject({
      include_answer: "advanced",
      include_published_date: true,
      max_results: 3,
      search_depth: "advanced",
      time_range: "year",
    });
  });

  it("returns the answer with the results as citations", async () => {
    const body = {
      answer: "Blue",
      request_id: "req_7",
      results: [
        { content: "one [...] two", title: "A", url: "https://a.test" },
        { content: "three", title: "B", url: "https://b.test" },
      ],
      usage: { credits: 1 },
    };

    const { web } = make({ body });

    await expect(web.answer("q")).resolves.toStrictEqual({
      answer: "Blue",
      citations: [
        { excerpts: ["one", "two"], title: "A", url: "https://a.test" },
        { excerpts: ["three"], title: "B", url: "https://b.test" },
      ],
      meta: { requestId: "req_7", usage: { credits: 1 } },
      raw: body,
    });
  });

  it("throws when Tavily returns no answer", async () => {
    const { web } = make({ body: { results: [] } });

    await expect(web.answer("q")).rejects.toMatchObject({
      code: "ProviderError",
    });
  });
});

describe("tavily research", () => {
  const completed = {
    content: { sku: "TLPRSRNAQU3X8" },
    request_id: "r1",
    response_time: 31,
    sources: [{ favicon: "https://a.test/f.ico", title: "Portmore", url }],
    status: "completed",
    usage: { credits: 16 },
  };

  it("creates the task with every option", async () => {
    const { web, calls } = make(
      { body: { request_id: "r1", status: "pending" }, status: 201 },
      { body: completed }
    );

    await web.research("SKU", {
      citationFormat: "apa",
      excludeDomains: ["spam.test"],
      files: [
        { data: "hello", name: "notes.md" },
        { data: new Uint8Array([123, 125]), name: "data.json" },
      ],
      includeDomains: ["tilebar.com"],
      interval: 1,
      model: "pro",
      outputLength: "long",
      schema,
    });

    expect(calls[0]).toMatchObject({
      method: "POST",
      url: { pathname: "/research" },
    });
    expect(nth(calls, 0).body).toStrictEqual({
      citation_format: "apa",
      exclude_domains: ["spam.test"],
      files: [
        { data: "aGVsbG8=", name: "notes.md", type: "base64" },
        { data: "e30=", name: "data.json", type: "base64" },
      ],
      include_domains: ["tilebar.com"],
      input: "SKU",
      model: "pro",
      output_length: "long",
      output_schema: schema,
      stream: false,
    });
  });

  it("polls with usage on until the task completes", async () => {
    const { web, calls } = make(
      { body: { request_id: "r1", status: "pending" }, status: 201 },
      { body: { request_id: "r1", status: "in_progress" }, status: 202 },
      { body: completed }
    );

    const run = await web.research("SKU", {
      interval: 1,
      schema,
    });

    expect(
      calls.map(
        (call) => `${call.method} ${call.url.pathname}${call.url.search}`
      )
    ).toStrictEqual([
      "POST /research",
      "GET /research/r1?include_usage=true",
      "GET /research/r1?include_usage=true",
    ]);
    expect(run).toStrictEqual({
      id: "r1",
      meta: {
        requestId: "r1",
        usage: { credits: 16, units: { responseTimeSeconds: 31 } },
      },
      output: { sku: "TLPRSRNAQU3X8" },
      raw: completed,
      sources: [{ title: "Portmore", url }],
      status: "completed",
    });
  });

  it("returns a report as text when there is no schema", async () => {
    const { web } = make(
      { body: { request_id: "r1" }, status: 201 },
      { body: { ...completed, content: "Porcelain." } }
    );

    const run = await web.research("question", { interval: 1 });

    expect(run.output).toBe("Porcelain.");
  });

  it("throws JobFailed with the job id when the task failed", async () => {
    const { web } = make(
      { body: { request_id: "r2" }, status: 201 },
      { body: { request_id: "r2", response_time: 3, status: "failed" } }
    );

    await expect(
      web.research("question", { interval: 1 })
    ).rejects.toMatchObject({ code: "JobFailed", jobId: "r2" });
  });

  it("throws JobFailed when a completed task has no output", async () => {
    const { web } = make(
      { body: { request_id: "r3" }, status: 201 },
      { body: { request_id: "r3", sources: [], status: "completed" } }
    );

    await expect(
      web.research("question", { interval: 1 })
    ).rejects.toMatchObject({ code: "JobFailed", jobId: "r3" });
  });

  it.each([{ request_id: "r5", status: "queued" }, { request_id: "r5" }])(
    "fails at once, with the job id, on a missing or undocumented status: %j",
    async (reply) => {
      const { web, calls } = make(
        { body: { request_id: "r5" }, status: 201 },
        { body: reply, status: 202 }
      );

      await expect(
        web.research("question", { interval: 1 })
      ).rejects.toMatchObject({
        cause: reply,
        code: "ProviderError",
        jobId: "r5",
      });
      expect(calls).toHaveLength(2);
    }
  );

  it("resumes by id without creating a task", async () => {
    const { web, calls } = make({ body: completed });
    const run = await web.research("ignored", { resume: "r1" });

    expect(run.id).toBe("r1");
    expect(
      calls.map((call) => `${call.method} ${call.url.pathname}`)
    ).toStrictEqual(["GET /research/r1"]);
  });

  it("attaches the job id to an error raised while waiting", async () => {
    const { web } = make(
      { body: { request_id: "req_4" }, status: 201 },
      { body: { error: "bad gateway" }, status: 502 }
    );

    await expect(web.research("question")).rejects.toMatchObject({
      code: "ProviderError",
      jobId: "req_4",
      retryable: false,
      status: 502,
    });
  });

  it("maps an unknown task to NotFound with the job id", async () => {
    const { web } = make({ body: { detail: "not found" }, status: 404 });

    await expect(
      web.research("question", { resume: "gone" })
    ).rejects.toMatchObject({ code: "NotFound", jobId: "gone" });
  });

  it("refuses unsupported files and more than five", async () => {
    const { web, calls } = make();

    await expect(
      web.research("q", { files: [{ data: "x", name: "a.pdf" }] })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.research("q", {
        files: Array.from({ length: 6 }, (_, i) => ({
          data: "x",
          name: `${i}.txt`,
        })),
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("tavily usage", () => {
  it("reads the account and key usage", async () => {
    const body = {
      account: {
        crawl_usage: 50,
        current_plan: "Bootstrap",
        extract_usage: 75,
        map_usage: 15,
        paygo_limit: 100,
        paygo_usage: 25,
        plan_limit: 15_000,
        plan_usage: 500,
        research_usage: 10,
        search_usage: 350,
      },
      key: {
        crawl_usage: 15,
        extract_usage: 25,
        limit: 1000,
        map_usage: 7,
        research_usage: 3,
        search_usage: 100,
        usage: 150,
      },
    };

    const { web, calls } = make({ body });
    const usage = await web.usage();

    expect(calls[0]).toMatchObject({
      method: "GET",
      url: { pathname: "/usage" },
    });
    expect(usage).toStrictEqual({
      breakdown: {
        crawl: 50,
        extract: 75,
        keyTotal: 150,
        map: 15,
        paygo: 25,
        research: 10,
        search: 350,
      },
      limit: 15_000,
      raw: body,
      used: 500,
    });
  });
});
