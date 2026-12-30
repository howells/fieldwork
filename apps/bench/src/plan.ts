import { estimateCall, estimatePlan } from "./budget.ts";
import { CASES } from "./cases.ts";
import { SUITE_PROVIDERS, unsupportedFilters } from "./providers.ts";
import type { BenchRecord, PlanEntry, Provider, RunOptions } from "./types.ts";

export const recordKey = (caseId: string, provider: Provider): string =>
  `${caseId}/${provider}`;

export const createPlan = (
  options: RunOptions,
  previous: readonly BenchRecord[] = [],
  available?: ReadonlySet<Provider>
): PlanEntry[] => {
  const seen = new Set(
    previous.map((record) => recordKey(record.caseId, record.provider))
  );

  const selected = CASES.filter(
    (testCase) => options.suite === "all" || testCase.suite === options.suite
  );

  const cases =
    options.limit === undefined ? selected : selected.slice(0, options.limit);

  return cases.flatMap((testCase) =>
    SUITE_PROVIDERS[testCase.suite]
      .filter(
        (provider) =>
          options.providers === undefined ||
          options.providers.includes(provider)
      )
      .map((provider): PlanEntry => {
        const base = {
          estimatedCostUsd: estimateCall(
            testCase.suite,
            provider,
            testCase.suite === "parse" ? testCase.pages : 1
          ),
          provider,
          testCase,
        };

        if (seen.has(recordKey(testCase.id, provider))) {
          return {
            ...base,
            reason: "Pair already in resume JSONL",
            status: "resumed",
          };
        }

        const missing =
          testCase.suite === "search"
            ? unsupportedFilters(provider, testCase.options)
            : [];

        if (missing.length > 0) {
          return {
            ...base,
            reason: `Unsupported filters: ${missing.join(", ")}`,
            status: "unsupported",
          };
        }

        if (available !== undefined && !available.has(provider)) {
          return { ...base, reason: "No API key", status: "missing-key" };
        }

        return { ...base, status: "ready" };
      })
  );
};

export const renderPlan = (plan: readonly PlanEntry[]): string => {
  const estimate = estimatePlan(plan);

  const lines = [
    "# Fieldwork benchmark plan",
    "",
    "| Provider | Search | Read | Parse | Calls | Skipped | Estimated max USD |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...estimate.providers.map(
      (row) =>
        `| ${row.provider} | ${row.search} | ${row.read} | ${row.parse} | ${row.calls} | ${row.skipped} | ${row.maxEstimatedUsd.toFixed(6)} |`
    ),
    `| **Total** | ${estimate.providers.reduce((sum, row) => sum + row.search, 0)} | ${estimate.providers.reduce((sum, row) => sum + row.read, 0)} | ${estimate.providers.reduce((sum, row) => sum + row.parse, 0)} | **${estimate.totalCalls}** | **${estimate.skipped}** | **${estimate.maxEstimatedUsd.toFixed(6)}** |`,
    "",
    "Planning reserves: 2026-12-10; parse charged by fixture page count. Capability calls, not HTTP requests.",
    "Search scoring window: first 5. SerpApi Google has no count option; DataForSEO uses depth 10 (SERP elements).",
    "Dry runs assume every key is present; no credentials are read. --limit selects the first N cases across the selected suites.",
    "",
    "| Case | Provider | Status | Estimated USD | Reason |",
    "| --- | --- | --- | ---: | --- |",
    ...plan.map(
      (entry) =>
        `| ${entry.testCase.id} | ${entry.provider} | ${entry.status} | ${(entry.status === "ready" ? entry.estimatedCostUsd : 0).toFixed(6)} | ${entry.reason ?? ""} |`
    ),
  ];

  return `${lines.join("\n")}\n`;
};
