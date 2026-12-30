import { describe, expect, it } from "vitest";

import { perplexity } from "../../src/adapters/perplexity.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: perplexity({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const message = (value: string, annotations: unknown[] = []) => ({
  content: [{ annotations, text: value, type: "output_text" }],
  type: "message",
});

describe("perplexity research", () => {
  const done = {
    effort: "high@2026-10-28.0",
    id: "resp_9",
    output: [
      {
        results: [
          { id: 1, snippet: "s", title: "A", url: "https://a.test" },
          { id: 2, snippet: "s", title: "B", url: "https://b.test" },
        ],
        type: "search_results",
      },
      {
        contents: [{ snippet: "SKU", title: "Portmore", url }],
        type: "fetch_url_results",
      },
      message("Report text.", [
        { title: "A", type: "url_citation", url: "https://a.test" },
      ]),
    ],
    status: "completed",
    usage: {
      cost: { currency: "USD", total_cost: 0.5 },
      input_tokens: 1000,
      input_tokens_details: { cache_read_input_tokens: 400 },
      output_tokens: 300,
      output_tokens_details: { reasoning_tokens: 120 },
      total_tokens: 1300,
    },
  };

  const wait = { interval: 1 };

  it("runs on an effort alone, in the background, and polls by id", async () => {
    const { web, calls } = client(
      { body: { id: "resp_9", status: "queued" } },
      { body: { id: "resp_9", status: "in_progress" } },
      { body: done }
    );

    await web.research("Which tiles are frost resistant?", {
      effort: "high",
      ...wait,
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/v1/agent");
    expect(nth(calls, 0).body).toStrictEqual({
      background: true,
      effort: "high",
      input: "Which tiles are frost resistant?",
    });
    expect(
      calls.slice(1).map((call) => [call.method, call.url.pathname])
    ).toStrictEqual([
      ["GET", "/v1/agent/resp_9"],
      ["GET", "/v1/agent/resp_9"],
    ]);
  });

  it("uses the high effort when nothing is chosen", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done }
    );

    await web.research("q", wait);

    expect(nth(calls, 0).body).toMatchObject({
      background: true,
      effort: "high",
    });
  });

  it("passes ultra-preview and version pins through", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done },
      { body: { id: "r2", status: "queued" } },
      { body: done }
    );

    await web.research("q", { effort: "ultra-preview", ...wait });
    await web.research("q", { effort: "xhigh@2026-10-29.0", ...wait });

    expect(nth(calls, 0).body).toMatchObject({ effort: "ultra-preview" });
    expect(nth(calls, 2).body).toMatchObject({ effort: "xhigh@2026-10-29.0" });
  });

  it("returns cited sources, retrieved pages, cost and a continuation id", async () => {
    const { web } = client(
      { body: { id: "resp_9", status: "queued" } },
      { body: done }
    );

    const run = await web.research("q", wait);

    expect(run).toMatchObject({
      continuationId: "resp_9",
      id: "resp_9",
      output: "Report text.",
      status: "completed",
    });
    expect(run.stopReason).toBeUndefined();
    expect(run.sources).toStrictEqual([{ title: "A", url: "https://a.test" }]);
    expect(run.retrieved).toStrictEqual([
      { title: "A", url: "https://a.test" },
      { title: "B", url: "https://b.test" },
      { title: "Portmore", url },
    ]);
  });

  it("reports the run's cost and token units in meta", async () => {
    const { web } = client(
      { body: { id: "resp_9", status: "queued" } },
      { body: done }
    );

    const run = await web.research("q", wait);

    expect(run.meta).toStrictEqual({
      requestId: "resp_9",
      usage: {
        costUsd: 0.5,
        units: {
          cacheReadInputTokens: 400,
          inputTokens: 1000,
          outputTokens: 300,
          reasoningTokens: 120,
          totalTokens: 1300,
        },
      },
    });
    expect(run.raw).toMatchObject({ effort: "high@2026-10-28.0" });
  });

  it("parses structured output and sends the schema as response_format", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      {
        body: {
          id: "r",
          output: [message('{"sku":"TLPRSRNAQU3X8"}')],
          status: "completed",
        },
      }
    );

    const run = await web.research("SKU", { schema, ...wait });

    expect(run.output).toMatchObject({ sku: "TLPRSRNAQU3X8" });
    expect(nth(calls, 0).body).toMatchObject({
      response_format: {
        json_schema: { name: "output", schema },
        type: "json_schema",
      },
    });
  });

  it("keeps the run id when a completed run's structured output is not JSON", async () => {
    const { web } = client(
      { body: { id: "r", status: "queued" } },
      { body: { id: "r", output: [message("not json")], status: "completed" } }
    );

    await expect(
      web.research("SKU", { schema, ...wait })
    ).rejects.toMatchObject({
      code: "ProviderError",
      jobId: "r",
    });
  });

  it.each([{ id: "r", status: "paused" }, { id: "r" }])(
    "fails at once, with the run id, on a missing or undocumented status: %j",
    async (reply) => {
      const { web, calls } = client(
        { body: { id: "r", status: "queued" } },
        { body: reply }
      );

      await expect(web.research("SKU", wait)).rejects.toMatchObject({
        cause: reply,
        code: "ProviderError",
        jobId: "r",
      });
      expect(calls).toHaveLength(2);
    }
  );

  it("sends a model chain with the default tools and ten steps", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done }
    );

    await web.research("q", {
      instructions: "Cite everything.",
      languagePreference: "fr",
      maxOutputTokens: 4096,
      models: ["openai/gpt-6-luna", "openai/gpt-6.1-terra"],
      ...wait,
    });

    expect(nth(calls, 0).body).toStrictEqual({
      background: true,
      input: "q",
      instructions: "Cite everything.",
      language_preference: "fr",
      max_output_tokens: 4096,
      max_steps: 10,
      models: ["openai/gpt-6-luna", "openai/gpt-6.1-terra"],
      tools: [{ type: "web_search" }, { type: "fetch_url" }],
    });
  });

  it("keeps an explicit step budget and sends one model", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done }
    );

    await web.research("q", {
      maxSteps: 3,
      model: "openai/gpt-6-luna",
      ...wait,
    });

    expect(nth(calls, 0).body).toMatchObject({
      max_steps: 3,
      model: "openai/gpt-6-luna",
    });
    expect(nth(calls, 0).body).not.toHaveProperty("effort");
  });

  it("refuses more than five models before sending", async () => {
    const { web, calls } = client();

    await expect(
      web.research("q", { models: ["a/1", "a/2", "a/3", "a/4", "a/5", "a/6"] })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("puts domains, dates, recency and country on the web_search tool", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done }
    );

    await web.research("q", {
      country: "GB",
      effort: "medium",
      excludeDomains: ["pinterest.com"],
      lastUpdatedAfter: "2026-02-01",
      publishedAfter: "2026-01-31",
      publishedBefore: "2026-03-01",
      recency: "year",
      ...wait,
    });

    expect(nth(calls, 0).body).toMatchObject({
      effort: "medium",
      tools: [
        {
          filters: {
            last_updated_after_filter: "02/01/2026",
            search_after_date_filter: "01/31/2026",
            search_before_date_filter: "03/01/2026",
            search_domain_filter: ["-pinterest.com"],
            search_recency_filter: "year",
          },
          type: "web_search",
          user_location: { country: "GB" },
        },
      ],
    });
  });

  it("keeps the caller's filters on the web_search tool next to fetch_url for a direct model", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done }
    );

    await web.research("q", {
      includeDomains: ["nature.com"],
      model: "openai/gpt-6-luna",
      ...wait,
    });

    expect(nth(calls, 0).body).toMatchObject({
      tools: [
        {
          filters: { search_domain_filter: ["nature.com"] },
          type: "web_search",
        },
        { type: "fetch_url" },
      ],
    });
  });

  it("refuses include and exclude domains together before sending", async () => {
    const { web, calls } = client();

    await expect(
      web.research("q", {
        excludeDomains: ["b.test"],
        includeDomains: ["a.test"],
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("continues from an earlier response", async () => {
    const { web, calls } = client(
      { body: { id: "r", status: "queued" } },
      { body: done }
    );

    await web.research("and the grout?", { continueFrom: "resp_8", ...wait });

    expect(nth(calls, 0).body).toMatchObject({
      previous_response_id: "resp_8",
    });
  });

  it("returns incomplete output as partial with the stop reason", async () => {
    const { web } = client(
      { body: { id: "r", status: "queued" } },
      { body: { ...done, status: "incomplete" } }
    );

    const run = await web.research("q", wait);

    expect(run.status).toBe("partial");
    expect(run.stopReason).toBe("incomplete");
    expect(run.output).toBe("Report text.");
    expect(run.sources).toStrictEqual([{ title: "A", url: "https://a.test" }]);
  });

  it("throws JobFailed with the job id when an incomplete run has no output", async () => {
    const { web } = client(
      { body: { id: "r", status: "queued" } },
      { body: { id: "r", output: [], status: "incomplete" } }
    );

    await expect(web.research("q", wait)).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "r",
    });
  });

  it("throws JobFailed with the provider's message when the run failed", async () => {
    const { web } = client(
      { body: { id: "r", status: "queued" } },
      {
        body: {
          error: { message: "step budget spent", type: "error" },
          id: "r",
          output: [],
          status: "failed",
        },
      }
    );

    await expect(web.research("q", wait)).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "r",
      message: expect.stringContaining("step budget spent"),
    });
  });

  it("throws JobFailed when a cut-off run leaves broken JSON", async () => {
    const { web } = client(
      { body: { id: "r", status: "queued" } },
      { body: { id: "r", output: [message('{"sku":')], status: "incomplete" } }
    );

    await expect(web.research("q", { schema, ...wait })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "r",
    });
  });

  it("keeps the run id when the run outlasts the timeout", async () => {
    const { web } = client(
      { body: { id: "resp_9", status: "queued" } },
      { body: { id: "resp_9", status: "in_progress" } }
    );

    await expect(
      web.research("q", { interval: 5, timeout: 1 })
    ).rejects.toMatchObject({
      code: "Timeout",
      jobId: "resp_9",
      retryable: false,
    });
  });

  it("resumes a run by id without starting another", async () => {
    const { web, calls } = client({ body: done });
    const run = await web.research("q", { resume: "resp_9", ...wait });

    expect(calls).toHaveLength(1);
    expect(nth(calls, 0).method).toBe("GET");
    expect(nth(calls, 0).url.pathname).toBe("/v1/agent/resp_9");
    expect(run.id).toBe("resp_9");
  });

  it("adds the job id to an error raised while polling", async () => {
    const { web } = client(
      { body: { id: "r", status: "queued" } },
      {
        body: { error: { message: "slow down" } },
        headers: { "retry-after": "3" },
        status: 429,
      }
    );

    await expect(web.research("q", wait)).rejects.toMatchObject({
      code: "RateLimited",
      jobId: "r",
    });
  });
});
