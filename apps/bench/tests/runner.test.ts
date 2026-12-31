import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { FieldworkError } from "@howells/fieldwork-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseArguments } from "../src/arguments.ts";
import { assertBudget, estimatePlan } from "../src/budget.ts";
import { CASES } from "../src/cases.ts";
import { loadKeys } from "../src/environment.ts";
import { createExecutor, ExecutionFailureError } from "../src/executor.ts";
import type { ExecutionResult, Executor } from "../src/executor.ts";
import { readRecords, serializeRecord } from "../src/jsonl.ts";
import { createPlan, renderPlan } from "../src/plan.ts";
import { runCli } from "../src/run.ts";
import { executePlan, loadResume, prepareCapture } from "../src/runner.ts";
import { scoreCli } from "../src/score-cli.ts";
import type { PlanEntry } from "../src/types.ts";
import { record, requireCase, searchResult } from "./helpers.ts";

const directories: string[] = [];

const temporary = async (): Promise<string> => {
  const directory = await mkdtemp(path.join(tmpdir(), "fieldwork-runner-"));
  directories.push(directory);

  return directory;
};

const requireEntry = (
  entries: PlanEntry[],
  id: string,
  provider: string
): PlanEntry => {
  const entry = entries.find(
    (item) => item.testCase.id === id && item.provider === provider
  );

  if (entry === undefined) {
    throw new Error(`Missing plan entry ${id}/${provider}`);
  }

  return entry;
};

describe("benchmark runner", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(
      directories.splice(0).map(async (directory) => {
        await rm(directory, { force: true, recursive: true });
      })
    );
  });

  describe("offline planning and budget guard", () => {
    it("estimates the exact all-provider matrix including the two-page PDF and unsupported filters", () => {
      const options = parseArguments(["--dry-run", "--", "--suite", "all"]);
      const plan = createPlan(options);
      const estimate = estimatePlan(plan);

      expect(plan).toHaveLength(338);
      expect(estimate).toMatchObject({
        maxEstimatedUsd: 4.15,
        skipped: 14,
        totalCalls: 324,
      });
      expect(
        estimate.providers.find((entry) => entry.provider === "firecrawl")
      ).toMatchObject({
        calls: 45,
        maxEstimatedUsd: 0.695,
        parse: 6,
        read: 20,
        search: 19,
        skipped: 1,
      });
      expect([
        requireEntry(plan, "s-flt-05", "exa").status,
        requireEntry(plan, "s-flt-01", "browserbase").status,
        requireEntry(plan, "s-flt-05", "tavily").status,
      ]).toStrictEqual(["unsupported", "unsupported", "ready"]);
      expect(renderPlan(plan)).toMatch(
        /4\.150000[\s\S]+Unsupported filters: includeDomains/u
      );
    });

    it("plans Kitesurf only for the 20 read cases", () => {
      const plan = createPlan(
        parseArguments([
          "--dry-run",
          "--suite",
          "all",
          "--providers",
          "kitesurf",
        ])
      );

      expect(plan).toHaveLength(20);
      expect(estimatePlan(plan)).toMatchObject({
        totalCalls: 20,
        maxEstimatedUsd: 0,
        skipped: 0,
      });
    });

    it.each([
      { allow: false, budget: 5 },
      { allow: true, budget: 6 },
    ])(
      "accepts sufficient explicitly chosen budget: $budget",
      ({ budget, allow }) => {
        const estimate = estimatePlan(createPlan(parseArguments([])));

        expect(() => {
          assertBudget(estimate, budget, allow);
        }).not.toThrow();
      }
    );

    it.each([
      { allow: false, budget: 3, message: "Refusing live run" },
      { allow: false, budget: 6, message: "--allow-over-cap" },
      { allow: true, budget: 0, message: "positive" },
      { allow: false, budget: Number.NaN, message: "finite" },
      { allow: true, budget: 1, message: "Refusing live run" },
    ])(
      "refuses insufficient or invalid budget: $budget",
      ({ budget, allow, message }) => {
        const estimate = estimatePlan(createPlan(parseArguments([])));

        expect(() => {
          assertBudget(estimate, budget, allow);
        }).toThrow(message);
      }
    );

    it("refuses an over-budget plan before creating a capture or invoking any executor", async () => {
      const out = path.join(await temporary(), "held.jsonl");
      const plan = createPlan(parseArguments([]));

      await expect(prepareCapture(plan, out, 0.01, false)).rejects.toThrow(
        "Refusing live run"
      );
      await expect(readFile(out)).rejects.toMatchObject({ code: "ENOENT" });
      expect(fetch).not.toHaveBeenCalled();
    });

    it("validates CLI values and limits cases predictably", () => {
      for (const args of [
        ["--suite", "bad"],
        ["--providers", "unknown"],
        ["--limit", "1.5"],
        ["--limit", "0"],
        ["--budget-usd", "NaN"],
        ["--oops"],
      ]) {
        expect(() => parseArguments(args)).toThrow(/./u);
      }

      const plan = createPlan(
        parseArguments([
          "--suite",
          "search",
          "--providers",
          "exa,tavily",
          "--limit",
          "2",
        ])
      );

      expect(plan).toHaveLength(4);
      expect(estimatePlan(plan).maxEstimatedUsd).toBe(0.052);
    });

    it("dry-runs through the real CLI entry point without calling fetch or exposing credential contents", async () => {
      const output = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      await runCli(["--dry-run", "--suite", "all"]);

      expect(fetch).not.toHaveBeenCalled();
      expect(output).toHaveBeenCalledWith(expect.stringContaining("324"));
      expect(output).toHaveBeenCalledWith(expect.stringContaining("4.150000"));
    });
  });

  describe("incremental capture and resume", () => {
    it("writes each completed provider immediately, then deduplicates every resumed pair", async () => {
      const out = path.join(await temporary(), "capture.jsonl");

      const options = parseArguments([
        "--providers",
        "exa,firecrawl",
        "--suite",
        "search",
        "--limit",
        "2",
      ]);

      const plan = createPlan(options);
      await prepareCapture(plan, out, 3, false);
      const held = Promise.withResolvers<ExecutionResult>();

      const execute: Executor = vi.fn<Executor>(async (entry) => {
        if (
          entry.testCase.id === "s-nav-01" &&
          entry.provider === "firecrawl"
        ) {
          return await held.promise;
        }

        return { polls: 0, result: searchResult() };
      });

      const running = executePlan(plan, execute, out);
      await vi.waitFor(async () => {
        await expect(readRecords(out)).resolves.toHaveLength(1);
      });

      expect(execute).toHaveBeenCalledTimes(2);

      held.resolve({ polls: 3, result: searchResult() });
      const records = await running;

      expect(records).toHaveLength(4);
      await expect(readRecords(out)).resolves.toHaveLength(4);
    });

    it("deduplicates every resumed pair without executing it again", async () => {
      const out = path.join(await temporary(), "resumed.jsonl");

      const options = parseArguments([
        "--providers",
        "exa,firecrawl",
        "--suite",
        "search",
        "--limit",
        "2",
      ]);

      const plan = createPlan(options);

      const previous = plan.map((entry) =>
        record(entry.testCase, entry.provider)
      );

      await writeFile(
        out,
        previous.map((entry) => serializeRecord(entry)).join("")
      );
      const captured = await loadResume(out);
      const resumed = createPlan(options, captured);

      expect(resumed.every((entry) => entry.status === "resumed")).toBe(true);
      expect(estimatePlan(resumed).totalCalls).toBe(0);

      const unused = vi.fn<Executor>();
      await prepareCapture(resumed, out, 3, false, captured, out);

      await expect(
        executePlan(resumed, unused, out, captured)
      ).resolves.toHaveLength(4);
      expect(unused).not.toHaveBeenCalled();
      await expect(readRecords(out)).resolves.toHaveLength(4);
    });

    it("records unsupported filters and missing keys without executing a request", async () => {
      const out = path.join(await temporary(), "skips.jsonl");

      const options = parseArguments([
        "--suite",
        "search",
        "--providers",
        "browserbase",
      ]);

      const plan = createPlan(options, [], new Set());
      const execute = vi.fn<Executor>();
      await prepareCapture(plan, out, 3, false);
      const records = await executePlan(plan, execute, out);

      expect(execute).not.toHaveBeenCalled();
      expect(
        records.filter((entry) => entry.status === "unsupported")
      ).toHaveLength(5);
      expect(
        records.filter((entry) => entry.status === "missing-key")
      ).toHaveLength(15);
      expect(records.every((entry) => entry.estimatedCostUsd === 0)).toBe(true);
      expect(estimatePlan(createPlan(options, records)).totalCalls).toBe(0);
    });

    it("captures normalized errors, paid failures, job IDs and polls without leaking an echoed key", async () => {
      const directory = await temporary();
      const out = path.join(directory, "error.jsonl");

      const plan = createPlan(
        parseArguments(["--providers", "exa", "--limit", "1"])
      );

      const secret = "fake-key-only-for-this-test";

      const execute: Executor = async () => {
        throw new ExecutionFailureError(
          new FieldworkError("ProviderError", `Do not save ${secret}`, {
            jobId: "job-42",
            meta: { usage: { costUsd: 0.003 } },
            status: 403,
          }),
          2
        );
      };

      await prepareCapture(plan, out, 3, false);
      const records = await executePlan(plan, execute, out, [], [secret]);

      expect(records[0]).toMatchObject({
        errorCode: "ProviderError",
        jobId: "job-42",
        polls: 2,
        reportedCostUsd: 0.003,
        status: "blocked",
      });
      await expect(readFile(out, "utf-8")).resolves.not.toContain(secret);

      const fixture = record(requireCase(CASES, "s-nav-01"), "exa", {
        result: {
          ...searchResult(),
          raw: { echo: secret, encoded: encodeURIComponent(secret) },
        },
      });

      expect(serializeRecord(fixture, [secret])).not.toContain(secret);
      expect(serializeRecord(fixture, [secret])).toContain("[REDACTED]");
    });

    it("resumes a valid final line without a newline and preserves previous data in a new output", async () => {
      const directory = await temporary();
      const resume = path.join(directory, "old.jsonl");
      const previous = [record(requireCase(CASES, "s-nav-01"))];
      await writeFile(
        resume,
        serializeRecord(
          previous[0] ?? record(requireCase(CASES, "s-nav-01"))
        ).trimEnd()
      );

      const plan = createPlan(
        parseArguments(["--providers", "exa", "--limit", "2"]),
        previous
      );

      await prepareCapture(plan, resume, 3, false, previous, resume);
      await executePlan(
        plan,
        async () => ({ polls: 0, result: searchResult() }),
        resume,
        previous
      );

      await expect(readRecords(resume)).resolves.toHaveLength(2);

      const copy = path.join(directory, "copy.jsonl");
      await prepareCapture(plan, copy, 3, false, previous, resume);

      await expect(readRecords(copy)).resolves.toHaveLength(1);
      await expect(prepareCapture(plan, copy, 3, false)).rejects.toMatchObject({
        code: "EEXIST",
      });
    });

    it("rejects corrupt, malformed and duplicate captures before resuming", async () => {
      const file = path.join(await temporary(), "bad.jsonl");
      await writeFile(file, "{unfinished");

      await expect(loadResume(file)).rejects.toThrow("Invalid JSONL at line 1");
      await expect(loadResume(file)).rejects.toMatchObject({
        cause: expect.any(SyntaxError),
        message: "Invalid JSONL at line 1",
      });

      await writeFile(file, '{"caseId":"only-id"}\n');

      await expect(loadResume(file)).rejects.toThrow(
        "Invalid benchmark record"
      );

      const json = serializeRecord(record(requireCase(CASES, "s-nav-01")));
      await writeFile(file, json + json);

      await expect(loadResume(file)).rejects.toThrow("Duplicate");
    });

    it("scores saved JSONL to Markdown and JSON with no provider calls", async () => {
      const directory = await temporary();
      const input = path.join(directory, "input.jsonl");
      const prefix = path.join(directory, "score");
      await writeFile(
        input,
        serializeRecord(record(requireCase(CASES, "s-nav-01")))
      );
      const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      await scoreCli([input, "--out", prefix, "--json"]);

      await expect(readFile(`${prefix}.md`, "utf-8")).resolves.toContain(
        "100.0%"
      );
      await expect(readFile(`${prefix}.json`, "utf-8")).resolves.toContain(
        '"assertionsPassed": 1'
      );
      expect(stdout).toHaveBeenCalledWith(
        expect.stringContaining("zero LLM judge tokens")
      );
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe("SDK executor and credential loading with fake transports only", () => {
    it("loads only key names from a temporary .env.local and accepts a missing file", async () => {
      const directory = await temporary();

      await expect(loadKeys(directory)).resolves.toStrictEqual(new Map());

      await writeFile(
        path.join(directory, ".env.local"),
        'EXA_API_KEY="fake-exa"\nLLAMA_CLOUD_API_KEY=fake-llama\nUNKNOWN=ignored\n'
      );

      await expect(loadKeys(directory)).resolves.toStrictEqual(
        new Map([
          ["exa", "fake-exa"],
          ["llamaparse", "fake-llama"],
        ])
      );
      expect(fetch).not.toHaveBeenCalled();
    });

    it("sends limit 5 and supported filters through the real SDK with retries disabled", async () => {
      const transport = vi.fn<typeof fetch>(async () =>
        Response.json({ results: [{ title: "Kew", url: "https://kew.org" }] })
      );

      const plan = createPlan(
        parseArguments(["--suite", "search", "--providers", "exa"])
      );

      const execute = createExecutor(new Map([["exa", "fake-exa"]]), transport);
      await execute(requireEntry(plan, "s-flt-01", "exa"));

      expect(transport).toHaveBeenCalledOnce();
      expect(transport.mock.calls[0]?.[1]?.body).toContain('"numResults":5');
      expect(transport.mock.calls[0]?.[1]?.body).toContain("includeDomains");
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});
