import { FieldworkError } from "@howells/fieldwork-sdk";

import { ExecutionFailureError } from "./executor.ts";
import type { Executor } from "./executor.ts";
import { hasBotWall } from "./score-text.ts";
import type { BenchRecord, PlanEntry } from "./types.ts";

const failedRecord = (base: BenchRecord, cause: unknown): BenchRecord => {
  const error = cause instanceof ExecutionFailureError ? cause.cause : cause;
  const polls = cause instanceof ExecutionFailureError ? cause.polls : 0;

  if (error instanceof FieldworkError) {
    return {
      ...base,
      errorCode: error.code,
      jobId: error.jobId,
      polls,
      reason: `Fieldwork ${error.code}`,
      reportedCostUsd: error.meta?.usage?.costUsd,
      status: error.status === 403 ? "blocked" : "error",
    };
  }

  // Provider error messages may contain URLs with credentials. Capture only
  // normalized codes and job IDs; never serialize arbitrary error objects.
  return {
    ...base,
    polls,
    reason: "Executor failed; no provider error code supplied",
    status: "error",
  };
};

export const capture = async (
  entry: PlanEntry,
  execute: Executor
): Promise<BenchRecord> => {
  const start = performance.now();

  const base: BenchRecord = {
    archetype: entry.testCase.archetype,
    caseId: entry.testCase.id,
    estimatedCostUsd: entry.status === "ready" ? entry.estimatedCostUsd : 0,
    latencyMs: 0,
    polls: 0,
    provider: entry.provider,
    startedAt: new Date().toISOString(),
    status: "ok",
    suite: entry.testCase.suite,
  };

  if (entry.status === "resumed") {
    throw new Error("Resumed pairs must not execute");
  }

  if (entry.status !== "ready") {
    return { ...base, reason: entry.reason, status: entry.status };
  }

  let record: BenchRecord;

  try {
    const { result, polls } = await execute(entry);
    record = {
      ...base,
      polls,
      reportedCostUsd: result.meta?.usage?.costUsd,
      result,
      status: hasBotWall(result) ? "blocked" : "ok",
    };
  } catch (error) {
    record = failedRecord(base, error);
  }

  return { ...record, latencyMs: performance.now() - start };
};
