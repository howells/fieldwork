import { evaluateAssertion } from "./assertions.ts";
import type { AssertionScore } from "./assertions.ts";
import { roundUsd } from "./budget.ts";
import { CASES } from "./cases.ts";
import { recordKey } from "./plan.ts";
import { hasBotWall } from "./score-text.ts";
import type { BenchCase, BenchRecord, Provider } from "./types.ts";

export interface CaseScore {
  record: BenchRecord;
  assertions: AssertionScore[];
  passed: boolean;
  blocked: boolean;
  skipped: boolean;
}

export interface Metrics {
  provider: Provider;
  suite?: string;
  archetype?: string;
  assertionsPassed: number;
  assertionsTotal: number;
  assertionPassRate: number;
  casesPassed: number;
  casesTotal: number;
  casePassRate: number;
  skipped: number;
  errors: number;
  blocked: number;
  errorRate: number;
  blockRate: number;
  errorBlockRate: number;
  p50Ms: number | null;
  p95Ms: number | null;
  averagePolls: number | null;
  estimatedCostUsd: number;
  reportedCostUsd: number;
  reportedCostCases: number;
  costUsd: number;
  costPerPassingCaseUsd: number | null;
  pareto: boolean;
}

export interface ScoreSummary {
  scoring: "Deterministic assertions; zero LLM judge tokens";
  providers: Metrics[];
  groups: Metrics[];
  cases: CaseScore[];
}

const percent = (passed: number, total: number): number =>
  total === 0 ? 0 : (passed / total) * 100;

/** Nearest-rank percentiles retain observed latency values. */
export const percentile = (
  values: readonly number[],
  fraction: number
): number | null => {
  if (values.length === 0) {
    return null;
  }

  const sorted = values.toSorted((a, b) => a - b);

  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? null;
};

const scoreCase = (
  record: BenchRecord,
  cases: readonly BenchCase[]
): CaseScore => {
  const testCase = cases.find((entry) => entry.id === record.caseId);

  if (testCase === undefined) {
    throw new Error(`Unknown benchmark case ${record.caseId}`);
  }

  if (
    record.suite !== testCase.suite ||
    record.archetype !== testCase.archetype
  ) {
    throw new Error(`Case metadata mismatch: ${record.caseId}`);
  }

  const skipped =
    record.status === "unsupported" || record.status === "missing-key";

  const assertions = skipped
    ? []
    : testCase.assertions.map((assertion) =>
        record.status === "ok"
          ? evaluateAssertion(assertion, record.result)
          : { assertion, passed: false }
      );

  const blocked =
    record.status === "blocked" ||
    (record.status === "ok" && hasBotWall(record.result));

  return {
    assertions,
    blocked,
    passed:
      record.status === "ok" &&
      !blocked &&
      assertions.length > 0 &&
      assertions.every((assertion) => assertion.passed),
    record,
    skipped,
  };
};

const metrics = (scores: CaseScore[], provider: Provider): Metrics => {
  const attempted = scores.filter((score) => !score.skipped);
  const assertions = attempted.flatMap((score) => score.assertions);

  const assertionsPassed = assertions.filter(
    (assertion) => assertion.passed
  ).length;

  const casesPassed = attempted.filter((score) => score.passed).length;

  const errors = attempted.filter(
    (score) => score.record.status === "error"
  ).length;

  const blocked = attempted.filter((score) => score.blocked).length;

  const estimatedCostUsd = roundUsd(
    attempted.reduce((sum, score) => sum + score.record.estimatedCostUsd, 0)
  );

  const reported = attempted.filter(
    (score) => score.record.reportedCostUsd !== undefined
  );

  const reportedCostUsd = roundUsd(
    reported.reduce(
      (sum, score) => sum + (score.record.reportedCostUsd ?? 0),
      0
    )
  );

  const costUsd = roundUsd(
    attempted.reduce(
      (sum, score) =>
        sum + (score.record.reportedCostUsd ?? score.record.estimatedCostUsd),
      0
    )
  );

  const latencies = attempted.map((score) => score.record.latencyMs);

  return {
    assertionPassRate: percent(assertionsPassed, assertions.length),
    assertionsPassed,
    assertionsTotal: assertions.length,
    averagePolls:
      attempted.length === 0
        ? null
        : attempted.reduce((sum, score) => sum + score.record.polls, 0) /
          attempted.length,
    blockRate: percent(blocked, attempted.length),
    blocked,
    casePassRate: percent(casesPassed, attempted.length),
    casesPassed,
    casesTotal: attempted.length,
    costPerPassingCaseUsd:
      casesPassed === 0 ? null : roundUsd(costUsd / casesPassed),
    costUsd,
    errorBlockRate: percent(
      attempted.filter(
        (score) => score.blocked || score.record.status === "error"
      ).length,
      attempted.length
    ),
    errorRate: percent(errors, attempted.length),
    errors,
    estimatedCostUsd,
    p50Ms: percentile(latencies, 0.5),
    p95Ms: percentile(latencies, 0.95),
    pareto: false,
    provider,
    reportedCostCases: reported.length,
    reportedCostUsd,
    skipped: scores.length - attempted.length,
  };
};

const dominates = (other: Metrics, current: Metrics): boolean => {
  if (other.p50Ms === null || current.p50Ms === null) {
    return false;
  }

  return (
    other.assertionPassRate >= current.assertionPassRate &&
    other.p50Ms <= current.p50Ms &&
    other.costUsd <= current.costUsd &&
    (other.assertionPassRate > current.assertionPassRate ||
      other.p50Ms < current.p50Ms ||
      other.costUsd < current.costUsd)
  );
};

export const markPareto = (rows: Metrics[]): void => {
  for (const row of rows) {
    row.pareto =
      row.casesTotal > 0 &&
      !rows.some((other) => other !== row && dominates(other, row));
  }
};

export const scoreRecords = (
  records: readonly BenchRecord[],
  cases: readonly BenchCase[] = CASES
): ScoreSummary => {
  const seen = new Set<string>();

  const scores = records.map((record) => {
    const key = recordKey(record.caseId, record.provider);

    if (seen.has(key)) {
      throw new Error(`Duplicate benchmark pair: ${key}`);
    }

    seen.add(key);

    return scoreCase(record, cases);
  });

  const providers = [...new Set(records.map((record) => record.provider))].map(
    (provider) =>
      metrics(
        scores.filter((score) => score.record.provider === provider),
        provider
      )
  );

  markPareto(providers);
  const groups: Metrics[] = [];

  for (const provider of providers) {
    const own = scores.filter(
      (score) => score.record.provider === provider.provider
    );

    const keys = new Set(
      own.map((score) => `${score.record.suite}/${score.record.archetype}`)
    );

    for (const key of keys) {
      const members = own.filter(
        (score) => `${score.record.suite}/${score.record.archetype}` === key
      );

      const record = members[0]?.record;

      if (record === undefined) {
        throw new Error(`Empty score group ${key}`);
      }

      groups.push({
        ...metrics(members, provider.provider),
        archetype: record.archetype,
        suite: record.suite,
      });
    }
  }

  for (const key of new Set(
    groups.map((group) => `${group.suite}/${group.archetype}`)
  )) {
    markPareto(
      groups.filter((group) => `${group.suite}/${group.archetype}` === key)
    );
  }

  return {
    cases: scores,
    groups,
    providers,
    scoring: "Deterministic assertions; zero LLM judge tokens",
  };
};
