import type { Metrics, ScoreSummary } from "./scorer.ts";

const percentage = (value: number) => `${value.toFixed(1)}%`;

const number = (value: number | null, digits = 0) =>
  value === null ? "n/a" : value.toFixed(digits);

const dollars = (value: number | null) => number(value, 6);

const metricRow = (row: Metrics): string =>
  [
    row.provider,
    `${row.assertionsPassed}/${row.assertionsTotal} (${percentage(row.assertionPassRate)})`,
    `${row.casesPassed}/${row.casesTotal} (${percentage(row.casePassRate)})`,
    row.skipped,
    `${percentage(row.errorRate)} / ${percentage(row.blockRate)} / ${percentage(row.errorBlockRate)}`,
    number(row.p50Ms),
    number(row.p95Ms),
    number(row.averagePolls, 2),
    dollars(row.estimatedCostUsd),
    `${dollars(row.reportedCostUsd)} (${row.reportedCostCases}/${row.casesTotal})`,
    dollars(row.costUsd),
    dollars(row.costPerPassingCaseUsd),
    row.pareto ? "yes" : "",
  ].join(" | ");

const HEADER =
  "Provider | Assertions | Cases | Skipped | Error / block / combined | p50 ms | p95 ms | Avg polls | Est. USD | Reported USD (coverage) | Cost USD | USD / pass | Pareto";

const DIVIDER =
  "--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---";

export const renderMarkdown = (summary: ScoreSummary): string => {
  const lines = [
    "# Fieldwork scorecard",
    "",
    summary.scoring,
    "",
    `| ${HEADER} |`,
    `| ${DIVIDER} |`,
    ...summary.providers.map((row) => `| ${metricRow(row)} |`),
    "",
    "Cost USD uses reported USD where supplied and the planning estimate otherwise, including failed attempts.",
    "Skipped pairs are excluded from pass-rate denominators. Missing dates fail the date assertion. Search scores use the first five results.",
    "Pareto: no other row has equal-or-higher assertion pass rate, equal-or-lower p50 and equal-or-lower total cost with one strict improvement.",
    "Provider coverage differs; compare the matching suite/archetype groups below before interpreting an overall frontier.",
    "",
    "## Suite and archetype",
    "",
    `| Suite | Archetype | ${HEADER} |`,
    `| --- | --- | ${DIVIDER} |`,
    ...summary.groups.map(
      (row) => `| ${row.suite} | ${row.archetype} | ${metricRow(row)} |`
    ),
    "",
    "## Failed assertions",
    "",
    "| Case | Provider | Assertion | Detail |",
    "| --- | --- | --- | --- |",
  ];

  for (const score of summary.cases) {
    if (score.record.status !== "ok") {
      lines.push(
        `| ${score.record.caseId} | ${score.record.provider} | ${score.record.status} | ${score.record.reason ?? score.record.errorCode ?? ""} |`
      );
    }

    for (const assertion of score.assertions.filter((entry) => !entry.passed)) {
      const detail = JSON.stringify(assertion.assertion).replaceAll("|", "\\|");
      lines.push(
        `| ${score.record.caseId} | ${score.record.provider} | ${assertion.assertion.type} | ${detail}${assertion.observed === undefined ? "" : `; observed ${assertion.observed.toFixed(4)}`} |`
      );
    }
  }

  lines.push(
    "",
    "Box assertions inspect matching-page block, cell, cell-fragment, line and word boxes. Missing boxes score zero; coarse Firecrawl blocks are not converted into cell boxes."
  );

  return `${lines.join("\n")}\n`;
};
