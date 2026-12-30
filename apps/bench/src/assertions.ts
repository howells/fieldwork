import { bestBoxIoU } from "./score-boxes.ts";
import { tableRowPair } from "./score-tables.ts";
import {
  allNormalizedText,
  hasBotWall,
  hasHeadings,
  hostname,
  includesText,
  matchesHost,
  normalizeText,
  resultText,
  searchResults,
  wordCount,
} from "./score-text.ts";
import type { Assertion, BenchResult } from "./types.ts";

export interface AssertionScore {
  assertion: Assertion;
  passed: boolean;
  observed?: number;
}

const publishedAfter = (
  result: BenchResult | undefined,
  date: string
): boolean => {
  const results = searchResults(result);
  const cutoff = Date.parse(date);

  return (
    results.length > 0 &&
    Number.isFinite(cutoff) &&
    results.every(
      (entry) =>
        entry.publishedAt !== undefined &&
        Date.parse(entry.publishedAt) > cutoff
    )
  );
};

const readingOrder = (text: string, before: string, after: string): boolean => {
  const normalized = normalizeText(text);
  const first = normalized.indexOf(normalizeText(before));
  const second = normalized.indexOf(normalizeText(after));

  return first !== -1 && second !== -1 && first < second;
};

type ContentAssertion = Exclude<
  Assertion,
  { type: "hostInTopK" | "allHostsIn" | "noHostsIn" }
>;

const excludesText = (result: BenchResult, text: string): boolean => {
  const normalized = allNormalizedText(result);

  return normalized.trim().length > 0 && !includesText(normalized, text);
};

const readableWithoutBotWall = (result: BenchResult): boolean =>
  resultText(result).trim().length > 0 && !hasBotWall(result);

const evaluateContent = (
  assertion: ContentAssertion,
  result: BenchResult
): Omit<AssertionScore, "assertion"> => {
  const text = resultText(result);
  const results = searchResults(result);

  switch (assertion.type) {
    case "publishedAfter": {
      return { passed: publishedAfter(result, assertion.date) };
    }

    case "minResults": {
      return {
        observed: results.length,
        passed: results.length >= assertion.count,
      };
    }

    case "textContainsAny": {
      return {
        passed: assertion.texts.some((part) => includesText(text, part)),
      };
    }

    case "contains": {
      return { passed: includesText(text, assertion.text) };
    }

    case "notContains": {
      return { passed: excludesText(result, assertion.text) };
    }

    case "hiddenTextExcluded": {
      return { passed: excludesText(result, assertion.text) };
    }

    case "hasHeadings": {
      return { passed: hasHeadings(text) };
    }

    case "minWords": {
      return {
        observed: wordCount(text),
        passed: wordCount(text) >= assertion.count,
      };
    }

    case "noBotWall": {
      return { passed: readableWithoutBotWall(result) };
    }

    case "readingOrder": {
      return { passed: readingOrder(text, assertion.before, assertion.after) };
    }

    case "tableRowPair": {
      return { passed: tableRowPair(result, assertion.texts) };
    }

    case "boxIoU": {
      const observed = bestBoxIoU(
        result,
        assertion.page,
        assertion.box,
        assertion.text
      );

      return { observed, passed: observed >= assertion.minimum };
    }
  }

  throw new Error("Unknown content assertion");
};

const evaluatePresent = (
  assertion: Assertion,
  result: BenchResult
): Omit<AssertionScore, "assertion"> => {
  const results = searchResults(result);

  if (assertion.type === "hostInTopK") {
    return {
      passed: results
        .slice(0, assertion.k)
        .some((entry) => matchesHost(hostname(entry.url), assertion.host)),
    };
  }

  if (assertion.type === "allHostsIn") {
    return {
      passed:
        results.length > 0 &&
        results.every((entry) =>
          assertion.hosts.some((host) => matchesHost(hostname(entry.url), host))
        ),
    };
  }

  if (assertion.type === "noHostsIn") {
    return {
      passed:
        results.length > 0 &&
        results.every(
          (entry) =>
            hostname(entry.url) !== undefined &&
            !assertion.hosts.some((host) =>
              matchesHost(hostname(entry.url), host)
            )
        ),
    };
  }

  return evaluateContent(assertion, result);
};

export const evaluateAssertion = (
  assertion: Assertion,
  result: BenchResult | undefined
): AssertionScore => {
  if (result === undefined) {
    return { assertion, passed: false };
  }

  return { assertion, ...evaluatePresent(assertion, result) };
};
