import type {
  Page,
  ParsedDocument,
  SearchResponse,
} from "@howells/fieldwork-sdk";

export type Suite = "search" | "read" | "parse";

export type Provider =
  | "exa"
  | "firecrawl"
  | "tavily"
  | "parallel"
  | "perplexity"
  | "brave"
  | "serpapi"
  | "dataforseo"
  | "browserbase"
  | "kernel"
  | "kitesurf"
  | "llamaparse"
  | "reducto";

export type NormalizedBox = readonly [
  left: number,
  top: number,
  width: number,
  height: number,
];

export type Assertion =
  | { type: "hostInTopK"; host: string; k: number }
  | { type: "allHostsIn"; hosts: readonly string[] }
  | { type: "noHostsIn"; hosts: readonly string[] }
  | { type: "publishedAfter"; date: string }
  | { type: "minResults" | "minWords"; count: number }
  | { type: "textContainsAny"; texts: readonly string[] }
  | { type: "contains" | "notContains" | "hiddenTextExcluded"; text: string }
  | { type: "hasHeadings" | "noBotWall" }
  | { type: "readingOrder"; before: string; after: string }
  | { type: "tableRowPair"; texts: readonly [string, string] }
  | {
      type: "boxIoU";
      page: number;
      box: NormalizedBox;
      text?: string;
      minimum: number;
    };

export interface SearchFilters {
  includeDomains?: string[];
  excludeDomains?: string[];
  publishedAfter?: string;
  country?: string;
  language?: string;
}

interface CaseBase {
  id: string;
  archetype: string;
  assertions: readonly Assertion[];
}

export interface SearchCase extends CaseBase {
  suite: "search";
  query: string;
  limit: 5;
  options: SearchFilters;
}

export interface ReadCase extends CaseBase {
  suite: "read";
  url: string;
}

export interface ParseCase extends CaseBase {
  suite: "parse";
  file: string;
  pages: number;
}

export type BenchCase = SearchCase | ReadCase | ParseCase;

export type BenchResult = SearchResponse | Page | ParsedDocument;

export type RecordStatus =
  | "ok"
  | "error"
  | "blocked"
  | "unsupported"
  | "missing-key";

export interface BenchRecord {
  caseId: string;
  suite: Suite;
  archetype: string;
  provider: Provider;
  status: RecordStatus;
  startedAt: string;
  latencyMs: number;
  polls: number;
  estimatedCostUsd: number;
  reportedCostUsd?: number;
  result?: BenchResult;
  reason?: string;
  errorCode?: string;
  jobId?: string;
}

export interface PlanEntry {
  testCase: BenchCase;
  provider: Provider;
  status: "ready" | "unsupported" | "missing-key" | "resumed";
  reason?: string;
  estimatedCostUsd: number;
}

export interface RunOptions {
  suite: Suite | "all";
  providers?: Provider[];
  limit?: number;
  budgetUsd: number;
  allowOverCap: boolean;
  dryRun: boolean;
  resume?: string;
  out?: string;
}
