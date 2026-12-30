import type {
  Page,
  ParsedDocument,
  SearchResponse,
} from "@howells/fieldwork-sdk";

import type { BenchCase, BenchRecord, Provider } from "../src/types.ts";

export const pageResult = (markdown: string): Page => ({
  markdown,
  raw: {},
  url: "https://example.com/story",
});

export const parseResult = (markdown: string): ParsedDocument => ({
  markdown,
  raw: {},
});

export const searchResult = (): SearchResponse => ({
  raw: {},
  results: [
    {
      publishedAt: "2026-01-02",
      snippet: "Dogger Fisher",
      title: "Kew Gardens",
      url: "https://www.kew.org/visit",
    },
    {
      publishedAt: "2026-01-03",
      title: "Visiting hours",
      url: "https://news.kew.org/gardens",
    },
    {
      publishedAt: "2026-01-04",
      title: "Tickets",
      url: "https://kew.org/tickets",
    },
  ],
});

export const requireCase = (
  cases: readonly BenchCase[],
  id: string
): BenchCase => {
  const testCase = cases.find((entry) => entry.id === id);

  if (testCase === undefined) {
    throw new Error(`Missing test case ${id}`);
  }

  return testCase;
};

export const record = (
  testCase: BenchCase,
  provider: Provider = "exa",
  changes: Partial<BenchRecord> = {}
): BenchRecord => ({
  archetype: testCase.archetype,
  caseId: testCase.id,
  estimatedCostUsd: 0.01,
  latencyMs: 100,
  polls: 0,
  provider,
  result: searchResult(),
  startedAt: "2026-12-10T00:00:00.000Z",
  status: "ok",
  suite: testCase.suite,
  ...changes,
});
