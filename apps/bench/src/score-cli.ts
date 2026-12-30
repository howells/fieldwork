import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { readRecords } from "./jsonl.ts";
import { renderMarkdown } from "./report.ts";
import { scoreRecords } from "./scorer.ts";

export const scoreCli = async (args: string[]): Promise<void> => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: args.filter((argument) => argument !== "--"),
    options: {
      json: { default: false, type: "boolean" },
      out: { type: "string" },
    },
    strict: true,
  });

  const [path] = positionals;

  if (path === undefined || positionals.length !== 1) {
    throw new Error(
      "Usage: bench:score <capture.jsonl> [--out <prefix>] [--json]"
    );
  }

  const { cases, ...aggregates } = scoreRecords(await readRecords(path));

  const summary = {
    ...aggregates,
    cases: cases.map(({ record, ...score }) => ({
      caseId: record.caseId,
      provider: record.provider,
      ...score,
    })),
  };

  const markdown = renderMarkdown({ ...aggregates, cases });
  const json = `${JSON.stringify(summary, null, 2)}\n`;

  if (values.out !== undefined) {
    await writeFile(`${values.out}.json`, json);
    await writeFile(`${values.out}.md`, markdown);
  }

  process.stdout.write(values.json ? json : markdown);
};

if (import.meta.main) {
  try {
    await scoreCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : "Scoring failed"}\n`
    );
    process.exitCode = 1;
  }
}
