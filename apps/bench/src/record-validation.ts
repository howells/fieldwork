import type {
  Box,
  DocumentBlock,
  DocumentPage,
  JsonObject,
  LineBox,
  Meta,
  SearchResult,
  TableCell,
} from "@howells/fieldwork-sdk";

import { PROVIDERS } from "./providers.ts";
import type { BenchRecord, BenchResult } from "./types.ts";

// These predicates are the JSONL boundary. JSON.parse has already guaranteed
// JSON values; validate every field that the deterministic scorer consumes.
const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === "string";

const optionalText = (value: unknown): value is string | undefined =>
  value === undefined || isText(value);

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const optionalNumber = (value: unknown): value is number | undefined =>
  value === undefined || finite(value);

const isBox = (value: unknown): value is Box =>
  isObject(value) &&
  finite(value.left) &&
  finite(value.top) &&
  finite(value.width) &&
  finite(value.height);

const optionalBox = (value: unknown): value is Box | undefined =>
  value === undefined || isBox(value);

const isLine = (value: unknown): value is LineBox =>
  isObject(value) && isText(value.text) && isBox(value.box);

const isCell = (value: unknown): value is TableCell => {
  if (!isObject(value)) {
    return false;
  }

  return (
    finite(value.row) &&
    finite(value.column) &&
    isText(value.text) &&
    optionalBox(value.box) &&
    (value.boxes === undefined ||
      (Array.isArray(value.boxes) && value.boxes.every(isBox))) &&
    (value.lines === undefined ||
      (Array.isArray(value.lines) && value.lines.every(isLine)))
  );
};

const isBlock = (value: unknown): value is DocumentBlock => {
  if (!isObject(value)) {
    return false;
  }

  return (
    finite(value.page) &&
    isText(value.type) &&
    isText(value.text) &&
    optionalBox(value.box) &&
    (value.lines === undefined ||
      (Array.isArray(value.lines) && value.lines.every(isLine))) &&
    (value.words === undefined ||
      (Array.isArray(value.words) && value.words.every(isLine))) &&
    (value.cells === undefined ||
      (Array.isArray(value.cells) && value.cells.every(isCell)))
  );
};

const isSearchResult = (value: unknown): value is SearchResult =>
  isObject(value) &&
  isText(value.url) &&
  optionalText(value.title) &&
  optionalText(value.snippet) &&
  optionalText(value.content) &&
  optionalText(value.publishedAt);

const isDocumentPage = (value: unknown): value is DocumentPage =>
  isObject(value) && finite(value.pageNumber) && isText(value.markdown);

const isMeta = (value: unknown): value is Meta => {
  if (!isObject(value)) {
    return false;
  }

  return (
    value.usage === undefined ||
    (isObject(value.usage) && optionalNumber(value.usage.costUsd))
  );
};

const isDocumentResult = (value: JsonObject): boolean =>
  optionalText(value.markdown) &&
  optionalText(value.html) &&
  optionalText(value.rawHtml) &&
  (isText(value.url) || isText(value.markdown)) &&
  optionalNumber(value.statusCode) &&
  (value.pages === undefined ||
    (Array.isArray(value.pages) && value.pages.every(isDocumentPage))) &&
  (value.blocks === undefined ||
    (Array.isArray(value.blocks) && value.blocks.every(isBlock)));

const isResult = (value: unknown): value is BenchResult => {
  if (!isObject(value) || !Object.hasOwn(value, "raw")) {
    return false;
  }

  if (value.meta !== undefined && !isMeta(value.meta)) {
    return false;
  }

  if ("results" in value) {
    return Array.isArray(value.results) && value.results.every(isSearchResult);
  }

  return isDocumentResult(value);
};

const isIdentity = (
  value: unknown
): value is JsonObject &
  Pick<
    BenchRecord,
    "caseId" | "archetype" | "suite" | "provider" | "status" | "startedAt"
  > => {
  if (!isObject(value)) {
    return false;
  }

  return (
    isText(value.caseId) &&
    isText(value.archetype) &&
    isText(value.startedAt) &&
    (value.suite === "search" ||
      value.suite === "read" ||
      value.suite === "parse") &&
    PROVIDERS.some((provider) => provider === value.provider) &&
    ["ok", "error", "blocked", "unsupported", "missing-key"].some(
      (status) => status === value.status
    )
  );
};

export const isBenchRecord = (value: unknown): value is BenchRecord => {
  if (!isObject(value) || !isIdentity(value)) {
    return false;
  }

  return (
    finite(value.latencyMs) &&
    finite(value.polls) &&
    finite(value.estimatedCostUsd) &&
    optionalNumber(value.reportedCostUsd) &&
    optionalText(value.reason) &&
    optionalText(value.errorCode) &&
    optionalText(value.jobId) &&
    (value.result === undefined || isResult(value.result)) &&
    (value.status !== "ok" || value.result !== undefined)
  );
};
