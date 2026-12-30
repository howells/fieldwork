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

describe("parallel answer", () => {
  const response = {
    effort_used: "medium",
    id: "resp_1",
    model: "parallel",
    object: "response",
    output: [
      {
        action: { queries: ["portmore"], type: "search" },
        id: "ws_1",
        status: "completed",
        type: "web_search_call",
      },
      {
        content: [
          {
            annotations: [
              {
                end_index: 8,
                start_index: 0,
                title: "Portmore",
                type: "url_citation",
                url,
              },
              {
                end_index: 12,
                start_index: 9,
                title: "Portmore again",
                type: "url_citation",
                url,
              },
            ],
            text: "Portmore is glazed ceramic.",
            type: "output_text",
          },
        ],
        id: "msg_1",
        role: "assistant",
        status: "completed",
        type: "message",
      },
    ],
    status: "completed",
    usage: {
      input_tokens: 10,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 20,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 30,
    },
  };

  it("calls the Responses API synchronously", async () => {
    const { web, calls } = connect({ body: response });
    await web.answer("What is Portmore?", {
      continueFrom: "resp_0",
      effort: "high",
      includeDomains: ["tilebar.com"],
      instructions: "Be brief.",
      metadata: { case: "1" },
    });

    expect(nth(calls, 0).url.pathname).toBe("/v1/responses");
    expect(nth(calls, 0).body).toStrictEqual({
      input: "What is Portmore?",
      instructions: "Be brief.",
      metadata: { case: "1" },
      model: "parallel",
      previous_response_id: "resp_0",
      reasoning: { effort: "high" },
      tools: [
        { filters: { allowed_domains: ["tilebar.com"] }, type: "web_search" },
      ],
    });
  });

  it("returns the answer, its citations, a continuation id and meta", async () => {
    const { web } = connect({ body: response });
    const answer = await web.answer("What is Portmore?");

    expect(answer).toMatchObject({
      answer: "Portmore is glazed ceramic.",
      citations: [{ title: "Portmore", url }],
      continuationId: "resp_1",
      meta: {
        requestId: "resp_1",
        usage: {
          units: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
        },
      },
    });
    expect(answer.raw).toMatchObject({ effort_used: "medium" });
  });

  it("parses structured output when a schema is given", async () => {
    const structured = {
      ...response,
      output: [
        {
          content: [
            {
              annotations: [],
              text: '{"sku":"TLPRSRNAQU3X8"}',
              type: "output_text",
            },
          ],
          role: "assistant",
          status: "completed",
          type: "message",
        },
      ],
    };

    const { web, calls } = connect({ body: structured });
    const answer = await web.answer("SKU?", { schema });

    expect(nth(calls, 0).body).toMatchObject({
      text: { format: { name: "answer", schema, type: "json_schema" } },
    });
    expect(answer.output).toStrictEqual({ sku: "TLPRSRNAQU3X8" });
    expect(answer.answer).toBe('{"sku":"TLPRSRNAQU3X8"}');
  });

  it("notes an incomplete answer in meta", async () => {
    const { web } = connect({
      body: {
        ...response,
        incomplete_details: { reason: "max_output_tokens" },
        status: "incomplete",
      },
    });

    const answer = await web.answer("q");

    expect(answer.meta?.warnings).toStrictEqual([
      "the answer is incomplete: max_output_tokens",
    ]);
  });

  it("raises a failed response", async () => {
    const { web } = connect({
      body: {
        error: { code: "server_error", message: "upstream broke" },
        id: "resp_2",
        output: [],
        status: "failed",
      },
    });

    await expect(web.answer("q")).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("upstream broke"),
    });
  });

  it("refuses both domain lists, which Parallel does not combine", async () => {
    const { web, calls } = connect();

    await expect(
      web.answer("q", {
        excludeDomains: ["b.test"],
        includeDomains: ["a.test"],
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("parallel research", () => {
  it("runs a text Task and returns the continuation id", async () => {
    const { web, calls } = connect(
      { body: run("queued") },
      { body: run("completed") },
      {
        body: {
          output: {
            basis: [
              {
                citations: [{ title: "Portmore", url }],
                field: "output",
                reasoning: "Listed on the page",
              },
            ],
            content: "Blue",
            type: "text",
          },
          run: run("completed", {
            warnings: [{ message: "source policy narrowed", type: "warning" }],
          }),
        },
      }
    );

    const result = await web.research<string>("What colorway?", {
      continueFrom: "trun_0_int",
      country: "GB",
      excludeDomains: ["pinterest.com"],
      interval: 1,
      metadata: { case: "1" },
      publishedAfter: "2026-01-01",
    });

    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: { location: "GB" },
      input: "What colorway?",
      metadata: { case: "1" },
      previous_interaction_id: "trun_0_int",
      processor: "base",
      source_policy: {
        after_date: "2026-01-01",
        exclude_domains: ["pinterest.com"],
      },
      task_spec: { output_schema: { type: "text" } },
    });
    expect(result).toMatchObject({
      continuationId: "trun_1_int",
      id: "trun_1",
      meta: { requestId: "trun_1", warnings: ["source policy narrowed"] },
      output: "Blue",
      sources: [{ title: "Portmore", url }],
      status: "completed",
    });
    expect(result.fields).toMatchObject([
      { field: "output", reasoning: "Listed on the page" },
    ]);
  });

  it("sends a structured schema and accepts any processor name", async () => {
    const { web, calls } = connect(
      { body: run("queued") },
      { body: run("completed") },
      {
        body: {
          output: { basis: [], content: { sku: "X" }, type: "json" },
          run: run("completed"),
        },
      }
    );

    const result = await web.research("SKU?", {
      interval: 1,
      processor: "pro-fast",
      schema,
    });

    expect(nth(calls, 0).body).toMatchObject({
      processor: "pro-fast",
      task_spec: { output_schema: { json_schema: schema, type: "json" } },
    });
    expect(result.output).toMatchObject({ sku: "X" });
  });

  it("keeps checking while the run is going", async () => {
    const { web, calls } = connect(
      { body: run("queued") },
      { body: run("queued") },
      { body: run("running") },
      { body: run("completed") },
      {
        body: {
          output: { basis: [], content: "Blue", type: "text" },
          run: run("completed"),
        },
      }
    );

    const result = await web.research<string>("What colorway?", {
      interval: 1,
    });

    expect(result.output).toBe("Blue");
    expect(calls.map((call) => call.method)).toStrictEqual([
      "POST",
      "GET",
      "GET",
      "GET",
      "GET",
    ]);
  });

  it("raises JobFailed, not NotFound, for a failed run", async () => {
    const { web } = connect(
      { body: run("queued") },
      { body: run("running") },
      {
        body: run("failed", {
          error: { message: "out of credit", ref_id: "e1" },
        }),
      }
    );

    const attempt = web.research("q", { interval: 1 });

    await expect(attempt).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "trun_1",
      provider: "parallel",
    });
    await expect(
      connect(
        { body: run("queued") },
        { body: run("failed", { error: { message: "boom", ref_id: "e" } }) }
      ).web.research("q", { interval: 1 })
    ).rejects.toMatchObject({ message: expect.stringContaining("boom") });
  });

  it("raises JobFailed when the result call returns 404 for a run that failed", async () => {
    const { web } = connect(
      { body: run("queued") },
      { body: run("completed") },
      { body: { error: { message: "Run failed or not found" } }, status: 404 },
      { body: run("failed", { error: { message: "crashed", ref_id: "e" } }) }
    );

    await expect(web.research("q", { interval: 1 })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "trun_1",
      message: expect.stringContaining("crashed"),
    });
  });

  it("raises JobFailed for a run that needs an action instead of waiting", async () => {
    const { web, calls } = connect(
      { body: run("queued") },
      { body: run("action_required") }
    );

    await expect(web.research("q", { interval: 1 })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "trun_1",
      message: expect.stringContaining("action_required"),
    });
    expect(calls).toHaveLength(2);
  });

  it("raises JobFailed for a cancelled run", async () => {
    const { web } = connect(
      { body: run("queued") },
      { body: run("cancelled") }
    );

    await expect(web.research("q", { interval: 1 })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "trun_1",
      message: expect.stringContaining("cancelled"),
    });
  });

  it("raises JobFailed when a completed run has no content", async () => {
    const { web } = connect(
      { body: run("queued") },
      { body: run("completed") },
      { body: { output: { basis: [], type: "text" }, run: run("completed") } }
    );

    await expect(web.research("q", { interval: 1 })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "trun_1",
    });
  });

  it.each([run("paused"), { run_id: "trun_1" }])(
    "fails at once on a missing or undocumented run status: %j",
    async (reply) => {
      const { web, calls } = connect({ body: run("queued") }, { body: reply });

      await expect(web.research("q", { interval: 1 })).rejects.toMatchObject({
        cause: reply,
        code: "ProviderError",
        jobId: "trun_1",
      });
      expect(calls).toHaveLength(2);
    }
  );

  it("resumes a run without creating another", async () => {
    const { web, calls } = connect(
      { body: run("completed") },
      {
        body: {
          output: { basis: [], content: "Blue", type: "text" },
          run: run("completed"),
        },
      }
    );

    const result = await web.research<string>("What colorway?", {
      interval: 1,
      resume: "trun_1",
    });

    expect(calls.map((call) => call.method)).toStrictEqual(["GET", "GET"]);
    expect(result.id).toBe("trun_1");
  });

  it("carries the job id on an error raised while waiting", async () => {
    const { web } = connect(
      { body: run("queued") },
      { body: { error: "server broke" }, status: 500 }
    );

    await expect(web.research("q", { interval: 1 })).rejects.toMatchObject({
      jobId: "trun_1",
      retryable: false,
    });
  });
});
