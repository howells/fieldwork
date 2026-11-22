import { describe, expect, it } from "vitest";

import { parallel } from "../../src/adapters/parallel.js";
import { Fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const connect = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);
  return {
    calls,
    web: new Fieldwork({
      adapter: parallel({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const findall = (status: string, reason?: string, matched = 1) => ({
  findall_id: "findall_1",
  generator: "base",
  status: {
    is_active: status === "queued" || status === "running",
    metrics: {
      generated_candidates_count: 4,
      matched_candidates_count: matched,
    },
    status,
    termination_reason: reason ?? null,
  },
});

describe("parallel discover", () => {
  const candidates = [
    {
      basis: [
        {
          citations: [
            { title: "About", url: "https://heathceramics.com/about" },
          ],
          confidence: "high",
          field: "made_in_usa",
          reasoning: "Factory in Sausalito",
        },
      ],
      candidate_id: "c1",
      description: "Tile maker",
      match_status: "matched",
      name: "Heath Ceramics",
      output: {
        ceo_name: { type: "enrichment", value: "Cory Thomsen" },
        made_in_usa: {
          is_matched: true,
          type: "match_condition",
          value: "yes",
        },
      },
      url: "https://heathceramics.com",
    },
    {
      candidate_id: "c2",
      match_status: "unmatched",
      name: "Imports Ltd",
      output: {
        made_in_usa: {
          is_matched: false,
          type: "match_condition",
          value: "no",
        },
      },
      url: "https://imports.test",
    },
    {
      candidate_id: "c3",
      match_status: "discarded",
      name: "Duplicate",
      url: "https://dup.test",
    },
  ];
  const conditions = [
    { description: "The tile is made in the USA.", name: "made_in_usa" },
  ];

  it("creates the run, adds the enrichment and waits", async () => {
    const { web, calls } = connect(
      { body: findall("queued") },
      {
        body: {
          entity_type: "companies",
          match_conditions: [],
          objective: "x",
        },
      },
      { body: findall("running") },
      { body: findall("completed", "match_limit_met") },
      {
        body: {
          candidates,
          run: findall("completed", "match_limit_met"),
        },
      }
    );
    const discovery = await web.discover<{ ceo_name: string }>(
      "US tile makers",
      {
        conditions,
        entityType: "companies",
        exclude: [{ name: "Acme", url: "https://acme.test" }],
        generator: "core",
        interval: 1,
        limit: 20,
        metadata: { case: "1" },
        processor: "base",
        schema: {
          properties: { ceo_name: { type: "string" } },
          type: "object",
        },
      }
    );
    expect(
      calls.map((call) => `${call.method} ${call.url.pathname}`)
    ).toStrictEqual([
      "POST /v1beta/findall/runs",
      "POST /v1beta/findall/runs/findall_1/enrich",
      "GET /v1beta/findall/runs/findall_1",
      "GET /v1beta/findall/runs/findall_1",
      "GET /v1beta/findall/runs/findall_1/result",
    ]);
    expect([nth(calls, 0).body, nth(calls, 1).body]).toStrictEqual([
      {
        entity_type: "companies",
        exclude_list: [{ name: "Acme", url: "https://acme.test" }],
        generator: "core",
        match_conditions: conditions,
        match_limit: 20,
        metadata: { case: "1" },
        objective: "US tile makers",
      },
      {
        output_schema: {
          json_schema: {
            properties: { ceo_name: { type: "string" } },
            type: "object",
          },
          type: "json",
        },
        processor: "base",
      },
    ]);
    expect(discovery).toMatchObject({
      id: "findall_1",
      meta: {
        requestId: "findall_1",
        usage: { units: { generated_candidates: 4, matched_candidates: 1 } },
      },
      status: "completed",
    });
    expect(discovery).not.toHaveProperty("stopReason");
    expect(discovery.entities).toStrictEqual([
      {
        citations: [{ title: "About", url: "https://heathceramics.com/about" }],
        data: { ceo_name: "Cory Thomsen" },
        description: "Tile maker",
        fields: [
          {
            citations: [
              { title: "About", url: "https://heathceramics.com/about" },
            ],
            confidence: "high",
            field: "made_in_usa",
            reasoning: "Factory in Sausalito",
          },
        ],
        matched: true,
        name: "Heath Ceramics",
        url: "https://heathceramics.com",
      },
      { matched: false, name: "Imports Ltd", url: "https://imports.test" },
    ]);
  });

  it("sends the defaults and skips the enrichment without a schema", async () => {
    const { web, calls } = connect(
      { body: findall("queued") },
      { body: findall("completed", "candidates_exhausted", 0) },
      {
        body: {
          candidates: [],
          run: findall("completed", "candidates_exhausted", 0),
        },
      }
    );
    const discovery = await web.discover("US tile makers", {
      conditions,
      entityType: "companies",
      interval: 1,
    });
    expect(nth(calls, 0).body).toMatchObject({
      generator: "base",
      match_limit: 10,
    });
    expect(calls.map((call) => call.method)).toStrictEqual([
      "POST",
      "GET",
      "GET",
    ]);
    expect(discovery.entities).toStrictEqual([]);
    expect(discovery.status).toBe("completed");
  });

  it("returns a partial discovery when the run stopped early with matches", async () => {
    const { web } = connect(
      { body: findall("queued") },
      { body: findall("completed", "low_match_rate") },
      {
        body: { candidates, run: findall("completed", "low_match_rate") },
      }
    );
    const discovery = await web.discover("US tile makers", {
      conditions,
      entityType: "companies",
      interval: 1,
    });
    expect(discovery.status).toBe("partial");
    expect(discovery.stopReason).toBe("low_match_rate");
    expect(discovery.meta?.warnings).toStrictEqual([
      "the run stopped before it finished: low_match_rate",
    ]);
    expect(discovery.entities).toHaveLength(2);
  });

  it("returns a partial discovery for a run that timed out with matches", async () => {
    const { web } = connect(
      { body: findall("queued") },
      { body: findall("failed", "timeout") },
      { body: { candidates, run: findall("failed", "timeout") } }
    );
    const discovery = await web.discover("x", {
      conditions,
      entityType: "companies",
      interval: 1,
    });
    expect(discovery).toMatchObject({
      status: "partial",
      stopReason: "timeout",
    });
  });

  it("raises JobFailed when the run ended without a match", async () => {
    const { web } = connect(
      { body: findall("queued") },
      { body: findall("failed", "error_occurred", 0) },
      { body: { candidates: [], run: findall("failed", "error_occurred", 0) } }
    );
    await expect(
      web.discover("x", { conditions, entityType: "companies", interval: 1 })
    ).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "findall_1",
      message: expect.stringContaining("error_occurred"),
    });
  });

  it("raises JobFailed for a run that needs an action", async () => {
    const { web } = connect(
      { body: findall("queued") },
      { body: findall("action_required") }
    );
    await expect(
      web.discover("x", { conditions, entityType: "companies", interval: 1 })
    ).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "findall_1",
      message: expect.stringContaining("action_required"),
    });
  });

  it.each([findall("paused"), { findall_id: "findall_1" }])(
    "fails at once on a missing or undocumented run status: %j",
    async (reply) => {
      const { web, calls } = connect(
        { body: findall("queued") },
        { body: reply }
      );
      await expect(
        web.discover("x", { conditions, entityType: "companies", interval: 1 })
      ).rejects.toMatchObject({
        cause: reply,
        code: "ProviderError",
        jobId: "findall_1",
      });
      expect(calls).toHaveLength(2);
    }
  );

  it("carries the job id when the enrichment is rejected", async () => {
    const { web } = connect(
      { body: findall("queued") },
      { body: { error: { message: "bad schema" } }, status: 422 }
    );
    await expect(
      web.discover("x", {
        conditions,
        entityType: "companies",
        schema: { type: "array" },
      })
    ).rejects.toMatchObject({ code: "InvalidRequest", jobId: "findall_1" });
  });

  it("resumes a run without creating another", async () => {
    const { web, calls } = connect(
      { body: findall("completed", "match_limit_met") },
      { body: { candidates, run: findall("completed", "match_limit_met") } }
    );
    const discovery = await web.discover("x", {
      conditions,
      entityType: "companies",
      interval: 1,
      resume: "findall_1",
    });
    expect(calls.map((call) => call.method)).toStrictEqual(["GET", "GET"]);
    expect(discovery.id).toBe("findall_1");
  });
});

describe("parallel decide", () => {
  it("maps the question types to Parallel's and sends the context as state", async () => {
    const { web, calls } = connect({
      body: {
        answers: {
          durability: { probabilities: { "0": 1 }, type: "score" },
          finish: { choice: "matte", type: "choice" },
          outdoor: { noul: 0.9, type: "noul" },
        },
        citations: [],
        decision_id: "decisions_1",
        mode: "fast",
        usage: { input_tokens: 100, output_tokens: 0 },
      },
    });
    await web.decide(
      { product: "Portmore tile" },
      {
        durability: {
          question: "How durable is it?",
          scale: { "1": "Fragile", "2": "Fair", "3": "Tough" },
          type: "score",
        },
        finish: {
          choices: ["glossy", "matte"],
          question: "What is the finish?",
          type: "choice",
        },
        outdoor: { question: "Is it rated for outdoor use?", type: "yesno" },
      },
      { country: "GB", includeExcerpts: false }
    );
    expect(nth(calls, 0).url.pathname).toBe("/v1/decisions");
    expect(nth(calls, 0).body).toStrictEqual({
      advanced_settings: { include_excerpts: false, location: "GB" },
      questions: {
        durability: {
          criteria: ["Fragile", "Fair", "Tough"],
          instructions: "How durable is it?",
          type: "score",
        },
        finish: {
          criteria: { glossy: "glossy", matte: "matte" },
          instructions: "What is the finish?",
          type: "choice",
        },
        outdoor: { instructions: "Is it rated for outdoor use?", type: "noul" },
      },
      state: { product: "Portmore tile" },
    });
  });

  it("normalizes answers, refusals, shared citations and meta", async () => {
    const { web } = connect({
      body: {
        answers: {
          durability: {
            legend: { "0": "Fragile", "1": "Fair", "2": "Tough" },
            probabilities: { "0": 0.1, "1": 0.2, "2": 0.7 },
            score: 1.6,
            type: "score",
          },
          finish: {
            choice: "matte",
            confidence: 0.7,
            probabilities: { glossy: 0.2, matte: 0.8 },
            type: "choice",
          },
          outdoor: { noul: 0.9, type: "noul" },
          warranty: { type: "refusal" },
        },
        citations: [
          { excerpts: ["Rated for exterior use"], title: "Portmore", url },
          { excerpts: [], url: "https://b.test" },
        ],
        decision_id: "decisions_1",
        mode: "fast",
        usage: { input_tokens: 100, output_tokens: 0 },
      },
    });
    const decisions = await web.decide(
      {},
      {
        durability: {
          question: "Durable?",
          scale: { "1": "Fragile", "2": "Fair", "3": "Tough" },
          type: "score",
        },
        finish: {
          choices: ["glossy", "matte"],
          question: "Finish?",
          type: "choice",
        },
        outdoor: { question: "Outdoor?", type: "yesno" },
        warranty: { question: "Warranted?", type: "yesno" },
      }
    );
    expect(decisions.answers).toStrictEqual({
      durability: {
        choice: "3",
        probabilities: { "1": 0.1, "2": 0.2, "3": 0.7 },
      },
      finish: {
        choice: "matte",
        confidence: 0.7,
        probabilities: { glossy: 0.2, matte: 0.8 },
      },
      outdoor: { probability: 0.9 },
      warranty: { refusal: "Parallel declined to answer this question" },
    });
    expect(decisions.citations).toStrictEqual([
      { excerpts: ["Rated for exterior use"], title: "Portmore", url },
      { url: "https://b.test" },
    ]);
    expect(decisions.meta).toStrictEqual({
      requestId: "decisions_1",
      usage: { units: { input_tokens: 100 } },
    });
  });

  it("fails naming every question left unanswered or answered without its value", async () => {
    const body = {
      answers: {
        durability: { legend: {}, probabilities: {}, type: "score" },
        finish: { confidence: 0.4, probabilities: {}, type: "choice" },
        outdoor: { type: "noul" },
        warranty: { type: "refusal" },
      },
      citations: [],
      decision_id: "decisions_2",
    };
    const { web } = connect({ body });
    await expect(
      web.decide(
        {},
        {
          durability: {
            question: "Durable?",
            scale: { "1": "Fragile", "2": "Tough" },
            type: "score",
          },
          finish: {
            choices: ["glossy", "matte"],
            question: "Finish?",
            type: "choice",
          },
          outdoor: { question: "Outdoor?", type: "yesno" },
          rating: { question: "Rated?", type: "yesno" },
          warranty: { question: "Warranted?", type: "yesno" },
        }
      )
    ).rejects.toMatchObject({
      cause: body,
      code: "ProviderError",
      message:
        "parallel returned no complete answer for durability, finish, outdoor, rating",
      provider: "parallel",
    });
  });

  it("refuses questions Parallel cannot take, before sending", async () => {
    const { web, calls } = connect();
    await expect(
      web.decide({}, { "bad name": { question: "?", type: "yesno" } })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(web.decide({}, {})).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      web.decide(
        {},
        { a: { choices: ["only"], question: "?", type: "choice" } }
      )
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.decide(
        {},
        { a: { question: "?", scale: { "1": "only" }, type: "score" } }
      )
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});
