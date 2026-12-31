import { writeFile } from "node:fs/promises";
import path from "node:path";

import { parseArguments } from "./arguments.ts";
import { assertBudget, estimatePlan } from "./budget.ts";
import { loadKeys } from "./environment.ts";
import { createExecutor } from "./executor.ts";
import { PACKAGE_ROOT } from "./paths.ts";
import { createPlan, renderPlan } from "./plan.ts";
import { renderMarkdown } from "./report.ts";
import { executePlan, loadResume, prepareCapture } from "./runner.ts";
import { scoreRecords } from "./scorer.ts";

export const runCli = async (args: string[]): Promise<void> => {
  const options = parseArguments(args);
  const previous = await loadResume(options.resume);

  if (options.dryRun) {
    process.stdout.write(renderPlan(createPlan(options, previous)));

    return;
  }

  const keys = await loadKeys();
  const plan = createPlan(options, previous, new Set(keys.keys()));
  const estimate = estimatePlan(plan);
  assertBudget(estimate, options.budgetUsd, options.allowOverCap);

  const out = path.resolve(
    options.out ??
      options.resume ??
      path.join(
        PACKAGE_ROOT,
        "runs",
        `${new Date().toISOString().replaceAll(":", "-")}.jsonl`
      )
  );

  const secrets = [
    ...keys.values(),
    ...(keys.get("kitesurf")?.split(":") ?? []),
  ];

  await prepareCapture(
    plan,
    out,
    options.budgetUsd,
    options.allowOverCap,
    previous,
    options.resume,
    secrets
  );

  const records = await executePlan(
    plan,
    createExecutor(keys),
    out,
    previous,
    secrets
  );

  const summary = scoreRecords(records);
  const markdown = renderMarkdown(summary);
  // The detailed case records are already in the JSONL, with any echoed key
  // redacted. The summary file contains aggregates and assertion outcomes only.
  const { cases, ...aggregates } = summary;

  const outcomes = cases.map(({ record, ...score }) => ({
    caseId: record.caseId,
    provider: record.provider,
    ...score,
  }));

  await writeFile(
    `${out}.summary.json`,
    `${JSON.stringify({ ...aggregates, cases: outcomes }, null, 2)}\n`
  );
  await writeFile(`${out}.md`, markdown);
  process.stdout.write(markdown);
  process.stdout.write(`\nCaptured ${records.length} records in ${out}\n`);
};

if (import.meta.main) {
  try {
    await runCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : "Benchmark failed"}\n`
    );
    process.exitCode = 1;
  }
}
