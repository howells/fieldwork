import { describe, expect, it } from "vitest";

import { exa } from "../../src/adapters/exa.js";
import { Fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};
const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

type Reply = Parameters<typeof fakeFetch>[number];

const started = (id: string): Reply => ({ body: { id, status: "queued" } });

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);
  return {
    calls,
    web: new Fieldwork({ adapter: exa({ apiKey: "k", fetch, retries: 0 }) }),
  };
};

describe("exa research", () => {
  const grounded = {
    grounding: [
      {
        citations: [{ title: "Portmore", url }],
        confidence: "high",
        field: "structured.sku",
      },
    ],
    structured: { sku: "TLPRSRNAQU3X8" },
    text: "",
  };
  const costs = {
    costDollars: { total: 0.62 },
    usage: { agentComputeUnits: 3, emails: 0, phoneNumbers: 0, searches: 4 },
  };

  it("starts a run with every option and polls until it completes", async () => {
    const { web, calls } = client(
      { body: { id: "run_1", status: "queued" } },
      { body: { id: "run_1", status: "running" } },
      {
        body: {
          id: "run_1",
          output: grounded,
          status: "completed",
          stopReason: "schema_satisfied",
          ...costs,
        },
      }
    );
    const run = await web.research<{ sku: string }>("Portmore SKU", {
      continueFrom: "run_0",
      effort: "ultra",
      input: { data: [{ name: "Portmore" }], exclusion: [{ name: "Other" }] },
      interval: 1,
      maxCostDollars: 10,
      maxDurationSeconds: 600,
      schema,
      systemPrompt: "Be exact",
    });
    expect(nth(calls, 0).body).toStrictEqual({
      budget: { maxCostDollars: 10, maxDurationSeconds: 600 },
      effort: "ultra",
      input: { data: [{ name: "Portmore" }], exclusion: [{ name: "Other" }] },
      outputSchema: schema,
      previousRunId: "run_0",
      query: "Portmore SKU",
      systemPrompt: "Be exact",
    });
    expect(
      calls.map((call) => `${call.method} ${call.url.pathname}`)
    ).toStrictEqual([
      "POST /agent/runs",
      "GET /agent/runs/run_1",
      "GET /agent/runs/run_1",
    ]);
    expect(run).toMatchObject({
      continuationId: "run_1",
      fields: [
        {
          citations: [{ title: "Portmore", url }],
          confidence: "high",
          field: "structured.sku",
        },
      ],
      id: "run_1",
      meta: {
        usage: {
          costUsd: 0.62,
          units: {
            agentComputeUnits: 3,
            emails: 0,
            phoneNumbers: 0,
            searches: 4,
          },
        },
      },
      output: { sku: "TLPRSRNAQU3X8" },
      sources: [{ title: "Portmore", url }],
      status: "completed",
    });
    expect(run.stopReason).toBeUndefined();
  });

  it("returns report text when no schema was given", async () => {
    const { web } = client(started("run_2"), {
      body: {
        id: "run_2",
        output: { grounding: [], structured: null, text: "A report." },
        status: "completed",
        stopReason: "schema_satisfied",
      },
    });
    const run = await web.research<string>("Report", { interval: 1 });
    expect(run.output).toBe("A report.");
  });

  it.each([
    "budget_reached",
    "time_limit_reached",
    "stopped",
    "iteration_limit_reached",
  ])(
    "returns a completed run that stopped on %s as partial",
    async (stopReason) => {
      const { web } = client(started("run_3"), {
        body: {
          id: "run_3",
          output: grounded,
          status: "completed",
          stopReason,
          ...costs,
        },
      });
      const run = await web.research<{ sku: string }>("Portmore SKU", {
        interval: 1,
        schema,
      });
      expect(run).toMatchObject({
        continuationId: "run_3",
        output: { sku: "TLPRSRNAQU3X8" },
        status: "partial",
        stopReason,
      });
    }
  );

  it("returns a failed run that still has output as partial, without a continuation", async () => {
    const { web } = client(started("run_4"), {
      body: {
        error: {
          code: "TIMEOUT",
          message: "ran too long",
          type: "SERVER_ERROR",
        },
        id: "run_4",
        output: { grounding: [], structured: null, text: "Half a report." },
        status: "failed",
        stopReason: "error",
      },
    });
    const run = await web.research<string>("Report", { interval: 1 });
    expect(run).toMatchObject({
      output: "Half a report.",
      status: "partial",
      stopReason: "error",
    });
    expect(run.continuationId).toBeUndefined();
  });

  it("throws JobFailed with the job id when a run ends with no output", async () => {
    const { web } = client(started("run_5"), {
      body: {
        error: {
          code: "INVALID_OUTPUT_SCHEMA",
          message: "bad schema",
          type: "INVALID_REQUEST",
        },
        id: "run_5",
        output: { grounding: [], structured: null, text: "" },
        status: "failed",
        stopReason: "error",
      },
    });
    await expect(
      web.research("Portmore SKU", { interval: 1, schema })
    ).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "run_5",
      message: expect.stringContaining("INVALID_OUTPUT_SCHEMA"),
    });

    const cancelled = client(started("run_6"), {
      body: {
        id: "run_6",
        output: { grounding: [], structured: null, text: "" },
        status: "cancelled",
        stopReason: "cancelled",
      },
    });
    await expect(
      cancelled.web.research("Report", { interval: 1 })
    ).rejects.toMatchObject({ code: "JobFailed", jobId: "run_6" });
  });

  it("throws JobFailed with the job id when a completed run has no output", async () => {
    const empty = {
      id: "run_9",
      output: { grounding: [], structured: null, text: "" },
      status: "completed",
    };
    const { web } = client(started("run_9"), { body: empty });
    await expect(web.research("Report", { interval: 1 })).rejects.toMatchObject(
      {
        cause: empty,
        code: "JobFailed",
        jobId: "run_9",
        message: expect.stringContaining("run_9"),
      }
    );
  });

  it.each([{ id: "run_10", status: "paused" }, { id: "run_10" }])(
    "fails at once, with the job id, on a missing or undocumented status: %j",
    async (body) => {
      const { web, calls } = client(started("run_10"), { body });
      await expect(
        web.research("Report", { interval: 1 })
      ).rejects.toMatchObject({
        cause: body,
        code: "ProviderError",
        jobId: "run_10",
      });
      expect(calls).toHaveLength(2);
    }
  );

  it("resumes a run by id without starting another", async () => {
    const { web, calls } = client({
      body: {
        id: "run_7",
        output: grounded,
        request: { outputSchema: schema },
        status: "completed",
        stopReason: "schema_satisfied",
      },
    });
    const run = await web.research<{ sku: string }>("ignored", {
      interval: 1,
      resume: "run_7",
    });
    expect(
      calls.map((call) => `${call.method} ${call.url.pathname}`)
    ).toStrictEqual(["GET /agent/runs/run_7"]);
    expect(run.output).toStrictEqual({ sku: "TLPRSRNAQU3X8" });
  });

  it("carries the job id when waiting times out", async () => {
    const { web } = client({ body: { id: "run_8", status: "running" } });
    await expect(
      web.research("Report", { interval: 50, resume: "run_8", timeout: 10 })
    ).rejects.toMatchObject({ code: "Timeout", jobId: "run_8" });
  });

  it("refuses a budget the effort does not take", async () => {
    const { web, calls } = client();
    await expect(
      web.research("Report", { effort: "low", maxCostDollars: 5 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.research("Report", { maxDurationSeconds: 600 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.research("Report", { effort: "auto", maxDurationSeconds: 600 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});
