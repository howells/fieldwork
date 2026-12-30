import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { assertBudget, estimatePlan } from "./budget.ts";
import { capture } from "./capture.ts";
import type { Executor } from "./executor.ts";
import { appendRecord, readRecords, serializeRecord } from "./jsonl.ts";
import { scoreRecords } from "./scorer.ts";
import type { BenchRecord, PlanEntry } from "./types.ts";

/** Providers run concurrently per case; case groups and JSONL appends are
 * serialized. Each completed provider is persisted without waiting for peers.
 */
export const executePlan = async (
  plan: readonly PlanEntry[],
  execute: Executor,
  out: string,
  previous: readonly BenchRecord[] = [],
  secrets: readonly string[] = []
): Promise<BenchRecord[]> => {
  const records = [...previous];
  let writes = Promise.resolve();

  const append = async (preceding: Promise<void>, record: BenchRecord) => {
    await preceding;
    await appendRecord(out, record, secrets);
    records.push(record);
  };

  const runEntry = async (entry: PlanEntry) => {
    const record = await capture(entry, execute);
    const write = append(writes, record);
    writes = write;
    await write;
  };

  const caseIds = [...new Set(plan.map((entry) => entry.testCase.id))];

  const runCase = async (index: number): Promise<void> => {
    const caseId = caseIds[index];

    if (caseId === undefined) {
      return;
    }

    const entries = plan.filter(
      (entry) => entry.testCase.id === caseId && entry.status !== "resumed"
    );

    const results = await Promise.allSettled(entries.map(runEntry));
    const failed = results.find((result) => result.status === "rejected");

    if (failed !== undefined) {
      throw new Error("Unable to persist benchmark capture", {
        cause: failed.reason,
      });
    }

    await runCase(index + 1);
  };

  await runCase(0);

  return records;
};

export const loadResume = async (filePath?: string): Promise<BenchRecord[]> => {
  if (filePath === undefined) {
    return [];
  }

  const records = await readRecords(filePath);
  // Refuse duplicates and unknown/mismatched cases before any call.
  scoreRecords(records);

  return records;
};

export const prepareCapture = async (
  plan: readonly PlanEntry[],
  out: string,
  budgetUsd: number,
  allowOverCap: boolean,
  previous: readonly BenchRecord[] = [],
  resume?: string,
  secrets: readonly string[] = []
): Promise<void> => {
  assertBudget(estimatePlan(plan), budgetUsd, allowOverCap);
  await mkdir(path.dirname(out), { recursive: true });

  if (resume !== undefined && path.resolve(out) === path.resolve(resume)) {
    const text = await readFile(resume, "utf-8");

    if (text.length > 0 && !text.endsWith("\n")) {
      await writeFile(out, "\n", { flag: "a" });
    }

    return;
  }

  await writeFile(
    out,
    previous.map((record) => serializeRecord(record, secrets)).join(""),
    { flag: "wx" }
  );
};
