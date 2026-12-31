import { randomUUID } from "node:crypto";

import { gatewayFromEnvironment } from "@howells/fieldwork-mcp";
import type { GatewayCall } from "@howells/fieldwork-mcp";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";

import { metricsReport } from "../lib/metrics-report.ts";
import type { CallRecord } from "../lib/metrics-store.ts";
import { callSummary, readCalls, saveCall } from "../lib/metrics-store.ts";

const day = 86_400_000;
const metricsKey = "an-independent-key-just-for-this-test";

const environment = {
  EXA_API_KEY: "private-provider-key",
  FIELDWORK_API_KEY: "an-independent-agent-key-just-for-this-test",
  FIELDWORK_METRICS_KEY: metricsKey,
  KV_REST_API_READ_ONLY_TOKEN: "private-read",
  KV_REST_API_TOKEN: "private-write",
  KV_REST_API_URL: "https://metrics.example.test",
};

const call = (
  startedAt: number,
  fields: Partial<CallRecord> = {}
): CallRecord => ({
  agentId: "caller",
  durationMs: 10,
  metrics: {
    requestedUrls: 1,
    requestFingerprint: "x".repeat(43),
    resumed: false,
    returnedPages: 1,
    urlIds: ["u".repeat(43)],
  },
  outcome: "success",
  provider: "exa",
  requestId: randomUUID(),
  startedAt,
  tool: "read_page",
  transport: "mcp",
  ...fields,
});

describe("hosted call metrics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps one allowlisted record with a fixed expiry and no private text", async () => {
    const entries: GatewayCall[] = [];
    const commands: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (target, init) => {
      if (target === environment.KV_REST_API_URL) {
        commands.push(z.parse(z.string(), init?.body));

        return Response.json({ result: "OK" });
      }

      return Response.json({
        costDollars: { total: 0.005 },
        results: [
          {
            text: "private page text",
            title: "private title",
            url: "https://private.example",
          },
        ],
      });
    });

    const handle = gatewayFromEnvironment(environment, (entry) => {
      entries.push(entry);
    });

    const response = await handle(
      new Request("https://fieldwork.test/api/v1/tools/search_web", {
        body: JSON.stringify({ query: "private query" }),
        headers: {
          authorization: `Bearer ${environment.FIELDWORK_API_KEY}`,
          "content-type": "application/json",
        },
        method: "POST",
      })
    );

    const [entry] = entries;

    if (entry?.metrics?.queryId === undefined) {
      throw new Error("Expected one fingerprinted gateway entry");
    }

    entry.jobId = "private job";
    entry.errorDetail = "private error";
    entry.usage = {
      ...entry.usage,
      units: { "private label": 1, browser_ms: 128, pages: 2 },
    };
    await saveCall(entry, environment);
    const [command] = commands;

    const [verb, key, record, expiry, at] = z.parse(
      z.tuple([z.string(), z.string(), z.string(), z.string(), z.number()]),
      JSON.parse(command ?? "null")
    );

    expect(response.status).toBe(200);
    expect(JSON.stringify(callSummary(entry))).not.toMatch(
      /private|metrics|queryId|urlIds/u
    );
    expect(commands.join("")).not.toMatch(
      /private|example|an-independent|api_key/iu
    );
    expect([commands.length, verb, key, expiry, at]).toStrictEqual([
      1,
      "SET",
      `fieldwork:call:${entry.requestId}`,
      "PXAT",
      entry.startedAt + entry.durationMs + 30 * day,
    ]);
    expect(JSON.parse(record)).toMatchObject({
      metrics: { queryId: entry.metrics.queryId, returnedResults: 1 },
      usage: { costUsd: 0.005, units: { browser_ms: 128, pages: 2 } },
    });
  });

  it("reports pages left empty by the shared budget separately from empty source pages", async () => {
    const urls = ["a", "b", "c", "d"].map((id) => `https://private.test/${id}`);
    const entries: GatewayCall[] = [];
    const records: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (target, init) => {
      if (target !== environment.KV_REST_API_URL) {
        return Response.json({
          results: urls.map((url, i) => ({
            text: i === 3 ? "" : "private page ".repeat(100),
            url,
          })),
        });
      }

      const command = z.parse(z.string(), init?.body);
      const [verb, , value] = z.parse(z.array(z.json()), JSON.parse(command));

      if (verb === "SET") {
        records.push(z.parse(z.string(), value));

        return Response.json({ result: "OK" });
      }

      return Response.json({
        result: verb === "SCAN" ? ["0", ["key"]] : records,
      });
    });

    const handle = gatewayFromEnvironment(environment, (entry) => {
      entries.push(entry);
    });

    const response = await handle(
      new Request("https://fieldwork.test/api/v1/tools/read_pages", {
        body: JSON.stringify({ maxCharacters: 2, provider: "exa", urls }),
        headers: {
          authorization: `Bearer ${environment.FIELDWORK_API_KEY}`,
          "content-type": "application/json",
        },
        method: "POST",
      })
    );

    await expect(response.json()).resolves.toMatchObject({
      result: {
        truncated: [
          { path: "pages[0].markdown", shown: 1 },
          { path: "pages[1].markdown", shown: 1 },
          { path: "pages[2].markdown", shown: 0 },
        ],
      },
    });

    const [entry] = entries;

    if (entry === undefined) {
      throw new Error("Expected a batch read");
    }

    await saveCall(entry, environment);

    expect(records).toHaveLength(1);
    expect(records[0]).not.toMatch(/private|markdown|cut:|pages\[/u);
    expect(metricsReport(await readCalls(environment))).toMatchObject([
      {
        comparable: 0,
        cut: 1,
        empty: 1,
        emptyPages: 2,
        emptyPagesAfterCut: 1,
        returnedPages: 4,
      },
    ]);
  });

  it("uses a read-only token, skips expiry and deduplicates SCAN results", async () => {
    const record = call(1000);
    const stored = JSON.stringify(record);

    const responses = [
      ["7", ["one", "expired"]],
      [stored, null],
      ["8", []],
      ["0", ["one"]],
      [stored],
    ];

    const commands: string[] = [];
    const tokens = new Set<string | null>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      tokens.add(new Headers(init?.headers).get("authorization"));
      commands.push(z.parse(z.string(), init?.body));

      return Response.json({ result: responses.shift() });
    });

    await expect(readCalls(environment)).resolves.toStrictEqual([record]);
    expect(tokens).toStrictEqual(new Set(["Bearer private-read"]));
    expect(
      commands.map((raw) => z.parse(z.array(z.json()), JSON.parse(raw))[0])
    ).toStrictEqual(["SCAN", "MGET", "SCAN", "SCAN", "MGET"]);
    expect(commands[2]).toContain('"7"');
  });

  it("reports missing credentials and rejected commands without exposing the store error", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ error: "a private command" }, { status: 401 })
    );

    await expect(readCalls({})).rejects.toThrow("credentials");
    await expect(readCalls(environment)).rejects.toThrow(
      /^Metrics store returned HTTP 401$/u
    );
  });

  it("repeat counts use a fixed window after completion and exclude incomplete or fresh calls", () => {
    const baseline = call(100);

    const flags = [
      { maxAge: 0 },
      { maxAge: 60 },
      { resumed: true },
      { partial: true },
      { badStatusPages: 1 },
      { failedPages: 1 },
      { returnedPages: 0 },
      { emptyPages: 1 },
    ];

    const rows = [
      baseline,
      call(105),
      call(111),
      call(day + 109),
      call(day + 110),
      ...flags.map((flag) =>
        call(300, { metrics: { ...baseline.metrics, ...flag } })
      ),
      call(400, { errorCode: "Timeout", outcome: "error" }),
    ];

    const [report] = metricsReport(rows.toReversed());

    expect(report).toMatchObject({
      comparable: 5,
      repeats: 2,
      fresh: 1,
      errorCodes: { Timeout: 1 },
      batchesWithFailures: 1,
    });
    expect(report?.reportedUsd).toBeUndefined();
  });

  it("only counts an exact follow-up after completion, by the same agent, inside 30 minutes", () => {
    const search = call(0, {
      metrics: {
        queryId: "q".repeat(43),
        requestedUrls: 0,
        resultUrlIds: ["u".repeat(43)],
        resumed: false,
        returnedResults: 1,
        urlIds: [],
      },
      tool: "search_web",
      usage: { costUsd: 0 },
    });

    const near = call(11);

    const unrelated = [
      call(5),
      call(20, { agentId: "someone-else" }),
      call(21, { metrics: { ...near.metrics, urlIds: ["other"] } }),
      call(22, { metrics: { ...near.metrics, resumed: true } }),
      call(30 * 60_000 + 11),
    ];

    const [none] = metricsReport([search, ...unrelated]);

    const retry = {
      ...search,
      startedAt: 25,
      provider: "brave",
      requestId: randomUUID(),
    };

    const report = metricsReport([near, retry, search, ...unrelated]);

    expect(none?.search?.followedByRead).toBe(0);
    expect(report[0]).toMatchObject({
      search: { followedByRead: 1, followedByProviderChange: 1 },
      reportedUsd: 0,
      callsReportingUsd: 1,
    });
    expect(JSON.stringify(report)).not.toMatch(
      /qqqq|uuuu|someone-else|requestId/u
    );
  });
});
