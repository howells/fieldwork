// Public snapshot of the 10 December 2026 balanced run and its search supplement.
// Only scored fields and short excerpts are included. Never ship the captures.
import cases from "../data/benchmark.json";
import { PROVIDERS } from "./capabilities";

export type BenchmarkCase = (typeof cases)[number];

export type Result = BenchmarkCase["results"][number];

export const caseById = (id: string) => {
  const item = cases.find((entry) => entry.id === id);

  if (!item) {
    throw new Error(`Missing benchmark case ${id}`);
  }

  return item;
};

export const label = (name: string) => {
  const provider = PROVIDERS.find((row) => row.name === name);

  if (!provider) {
    throw new Error(`Unknown benchmark provider ${name}`);
  }

  return provider.label;
};

export const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

export const dollars = (usd: number | null) =>
  usd === null ? "—" : `$${usd.toFixed(3)}`;

export const attempted = (row: Result) => row.ms !== null;
export const passed = (row: Result) => row.passed;

export const resultFor = (item: BenchmarkCase, name: string) => {
  const result = item.results.find((row) => row.provider === name);

  if (!result) {
    throw new Error(`Missing result for ${item.id} and ${name}`);
  }

  return result;
};

const summarize = (items: BenchmarkCase[], name: string) => {
  const rows = items.flatMap((item) => {
    const result = resultFor(item, name);

    return attempted(result) ? [result] : [];
  });

  const times = rows
    .flatMap((row) => (row.ms === null ? [] : [row.ms]))
    .toSorted((a, b) => a - b);

  // Same nearest-rank median as the frozen scorer, including failed calls.
  const median = times[Math.ceil(times.length / 2) - 1];
  const costs = rows.flatMap((row) => (row.usd === null ? [] : [row.usd]));
  const checks = rows.flatMap((row) => row.checks);

  const boxes = items.flatMap((item) =>
    item.boxCount ? resultFor(item, name).checks.slice(-item.boxCount) : []
  );

  return {
    blocks: rows.filter((row) => row.status === "blocked").length,
    boxCount: boxes.length,
    boxes: boxes.filter(Boolean).length,
    checks: checks.filter(Boolean).length,
    complete: rows.filter(passed).length,
    cost: costs.length ? costs.reduce((sum, value) => sum + value, 0) : null,
    count: checks.length,
    errors: rows.filter((row) => row.status === "error").length,
    median,
    name,
    reported: costs.length,
    total: rows.length,
  };
};

export const tasks = [
  {
    heading: "Shared queries",
    id: "search",
    note: "We checked the first five results for each query.",
    title: "Search",
  },
  {
    heading: "Web pages",
    id: "read",
    note: "One page linked to the wrong film, so we left it out of every score.",
    title: "Read",
  },
  {
    heading: "Test PDFs",
    id: "pdf",
    note: "Six test files with seven pages in total. The results apply only to these files.",
    title: "PDF",
  },
].map((task) => {
  const items = cases.filter((item) => item.task === task.id);
  const shared = items.filter((item) => !item.filtered && !item.excluded);
  const filtered = items.filter((item) => item.filtered);
  const providers = shared[0]?.results.map((row) => row.provider);

  if (!providers) {
    throw new Error(`No cases for ${task.id}`);
  }

  const scores = providers
    .map((name) => {
      const row = summarize(shared, name);

      if (row.median === undefined) {
        throw new Error(`No recorded timings for ${name} in ${task.id}`);
      }

      return { ...row, median: row.median };
    })
    .toSorted((a, b) => b.complete - a.complete || a.median - b.median);

  return {
    ...task,
    checks: shared.reduce((count, item) => count + item.checks.length, 0),
    filterScores: scores.map((row) => summarize(filtered, row.name)),
    filtered,
    items,
    scores,
    shared,
  };
});

export type Task = (typeof tasks)[number];
