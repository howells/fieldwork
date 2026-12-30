import type { DocumentBlock } from "@howells/fieldwork-sdk";
import { describe, expect, it } from "vitest";

import { evaluateAssertion } from "../src/assertions.ts";
import { CASES } from "../src/cases.ts";
import { renderMarkdown } from "../src/report.ts";
import { bestBoxIoU, boxIoU } from "../src/score-boxes.ts";
import { tableRowPair } from "../src/score-tables.ts";
import { hasBotWall } from "../src/score-text.ts";
import { percentile, scoreRecords } from "../src/scorer.ts";
import type { Assertion, BenchCase, NormalizedBox } from "../src/types.ts";
import {
  pageResult,
  parseResult,
  record,
  requireCase,
  searchResult,
} from "./helpers.ts";
import { scenarios } from "./scenarios.ts";

describe("assertion primitives", () => {
  it.each(scenarios)("$name", ({ assertion, result, expected }) => {
    expect(evaluateAssertion(assertion, result).passed).toBe(expected);
  });

  it.each([
    "Verify you are human",
    "Checking your browser",
    "Just a moment...",
    "Access Denied",
    "Please complete the CAPTCHA",
    "Enable JavaScript and cookies to continue",
    "unusual traffic from your network",
  ])("detects bot wall: %s", (text) => {
    expect(hasBotWall(pageResult(text))).toBe(true);
    expect(
      evaluateAssertion({ type: "noBotWall" }, pageResult(text)).passed
    ).toBe(false);
  });

  it("checks blocked response status and ignores unscored sixth search results", () => {
    expect(hasBotWall({ ...pageResult("Forbidden"), statusCode: 403 })).toBe(
      true
    );

    const result = searchResult();

    const results = [
      ...result.results,
      ...result.results,
      { title: "sixth", url: "https://reddit.com" },
    ];

    expect(
      evaluateAssertion(
        { hosts: ["reddit.com"], type: "noHostsIn" },
        { ...result, results }
      ).passed
    ).toBe(true);
  });

  it("groups structured cells by block and row, rather than page-wide co-occurrence", () => {
    const block: DocumentBlock = {
      cells: [
        { column: 0, row: 0, text: "St. Moritz" },
        { column: 1, row: 0, text: "11:58" },
        { column: 0, row: 1, text: "Zermatt" },
        { column: 1, row: 1, text: "14:14" },
      ],
      page: 1,
      text: "table",
      type: "table",
    };

    const result = { ...parseResult("table"), blocks: [block] };

    expect(tableRowPair(result, ["St. Moritz", "11:58"])).toBe(true);
    expect(tableRowPair(result, ["St. Moritz", "14:14"])).toBe(false);
    expect(
      evaluateAssertion(
        { texts: ["Zermatt", "14:14"], type: "tableRowPair" },
        result
      ).passed
    ).toBe(true);
  });

  it("checks secondary normalized hidden-text outputs while leaving raw payloads ungraded", () => {
    const assertion: Assertion = {
      text: "HIDDEN_LAYER_TOKEN_42",
      type: "hiddenTextExcluded",
    };

    const clean = {
      ...parseResult("Visible facts"),
      raw: { metadata: "HIDDEN_LAYER_TOKEN_42" },
    };

    expect(evaluateAssertion(assertion, clean).passed).toBe(true);
    expect(
      evaluateAssertion(assertion, {
        ...clean,
        pages: [{ markdown: "HIDDEN_LAYER_TOKEN_42", pageNumber: 2 }],
      }).passed
    ).toBe(false);
    expect(
      evaluateAssertion(assertion, {
        ...clean,
        blocks: [{ page: 2, text: "HIDDEN_LAYER_TOKEN_42", type: "paragraph" }],
      }).passed
    ).toBe(false);
    expect(
      evaluateAssertion(assertion, {
        ...clean,
        blocks: [
          {
            cells: [{ column: 0, row: 0, text: "HIDDEN_LAYER_TOKEN_42" }],
            page: 1,
            text: "table",
            type: "table",
          },
        ],
      }).passed
    ).toBe(false);
  });
});

describe("normalized geometry", () => {
  const box: NormalizedBox = [0.5, 0.2, 0.1, 0.04];
  const placed = { height: 0.04, left: 0.5, top: 0.2, width: 0.1 };

  it("computes exact intersection over union", () => {
    expect(boxIoU(box, box)).toBe(1);
    expect(boxIoU([0, 0, 0.5, 0.5], [0.25, 0, 0.5, 0.5])).toBeCloseTo(1 / 3);
  });

  const invalid: NormalizedBox[] = [
    [0, 0, 0.1, 0.1],
    [0.2, 0.5, 0.04, 0.1],
    [0, 0, -1, 0],
    [0, Number.NaN, 1, 1],
  ];

  it.each(invalid.map((other) => ({ other })))(
    "refuses disjoint, invalid and portrait-swapped boxes: $other",
    ({ other }) => {
      expect(boxIoU(box, other)).toBe(0);
    }
  );

  it.each(["block", "word", "line", "cell", "fragment", "cell-line"])(
    "finds the best matching %s box on its page",
    (kind) => {
      const block: DocumentBlock = {
        page: 2,
        text: "CAT-03 1954",
        type: "table",
      };

      if (kind === "block") {
        block.box = placed;
      }

      if (kind === "word") {
        block.words = [{ box: placed, text: "1954" }];
      }

      if (kind === "line") {
        block.lines = [{ box: placed, text: "1954" }];
      }

      if (kind === "cell") {
        block.cells = [{ box: placed, column: 0, row: 0, text: "1954" }];
      }

      if (kind === "fragment") {
        block.cells = [{ boxes: [placed], column: 0, row: 0, text: "1954" }];
      }

      if (kind === "cell-line") {
        block.cells = [
          {
            column: 0,
            lines: [{ box: placed, text: "1954" }],
            row: 0,
            text: "1954",
          },
        ];
      }

      const result = { ...parseResult("CAT-03 1954"), blocks: [block] };

      expect(bestBoxIoU(result, 2, box, "1954")).toBe(1);
      expect(bestBoxIoU(result, 1, box, "1954")).toBe(0);
      expect(bestBoxIoU(result, 2, box, "missing")).toBe(0);
      expect(
        evaluateAssertion(
          { box, minimum: 0.45, page: 2, text: "1954", type: "boxIoU" },
          result
        ).passed
      ).toBe(true);
      expect(
        evaluateAssertion(
          { box, minimum: 0.45, page: 1, type: "boxIoU" },
          result
        ).passed
      ).toBe(false);
    }
  );
});

const simple: BenchCase = {
  archetype: "reference",
  assertions: [{ text: "fact", type: "contains" }],
  id: "simple",
  suite: "read",
  url: "https://example.com",
};

const summary = () =>
  scoreRecords(
    [
      record(simple, "exa", {
        estimatedCostUsd: 0.02,
        latencyMs: 100,
        polls: 2,
        reportedCostUsd: 0.01,
        result: pageResult("fact"),
      }),
      record(simple, "tavily", {
        estimatedCostUsd: 0.03,
        latencyMs: 200,
        result: pageResult("fact"),
      }),
      record(simple, "parallel", {
        estimatedCostUsd: 0.04,
        latencyMs: 50,
        result: pageResult("fact"),
      }),
      record(simple, "kernel", {
        latencyMs: 300,
        result: undefined,
        status: "error",
      }),
      record(simple, "browserbase", {
        latencyMs: 400,
        result: pageResult("Verify you are human"),
      }),
      record(simple, "firecrawl", {
        estimatedCostUsd: 0,
        result: undefined,
        status: "missing-key",
      }),
    ],
    [simple]
  );

describe("metrics and report", () => {
  it("marks non-dominated providers and computes latency, polls, passes and reported cost", () => {
    const scored = summary();

    expect(
      scored.providers.find((row) => row.provider === "exa")
    ).toMatchObject({
      assertionPassRate: 100,
      averagePolls: 2,
      casePassRate: 100,
      costPerPassingCaseUsd: 0.01,
      costUsd: 0.01,
      p50Ms: 100,
      p95Ms: 100,
      pareto: true,
      reportedCostUsd: 0.01,
    });
    expect(
      scored.providers.find((row) => row.provider === "tavily")?.pareto
    ).toBe(false);
    expect(
      scored.providers.find((row) => row.provider === "parallel")?.pareto
    ).toBe(true);
    expect(scored.groups).toHaveLength(6);
  });

  it("counts failed attempts and blocked pages while excluding skipped pairs", () => {
    const scored = summary();

    expect(
      scored.providers.find((row) => row.provider === "kernel")
    ).toMatchObject({
      assertionPassRate: 0,
      costPerPassingCaseUsd: null,
      errorBlockRate: 100,
      errorRate: 100,
    });
    expect(
      scored.providers.find((row) => row.provider === "browserbase")
    ).toMatchObject({ blockRate: 100, casesPassed: 0 });
    expect(
      scored.providers.find((row) => row.provider === "firecrawl")
    ).toMatchObject({
      assertionsTotal: 0,
      casesTotal: 0,
      p50Ms: null,
      pareto: false,
      skipped: 1,
    });
  });

  it("renders a Markdown scorecard with failure details", () => {
    const markdown = renderMarkdown(summary());

    expect(markdown).toContain("Fieldwork scorecard");
    expect(markdown).toContain("Suite and archetype");
    expect(markdown).toContain("USD / pass");
    expect(markdown).toContain("contains");
    expect(markdown).toContain("zero LLM");
  });

  it("uses nearest-rank percentiles", () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([100, 20, 70, 40], 0.5)).toBe(40);
    expect(percentile([100, 20, 70, 40], 0.95)).toBe(100);
  });

  it("rejects duplicates and unknown or mismatched case metadata", () => {
    const testCase = requireCase(CASES, "s-nav-01");

    expect(() => scoreRecords([record(testCase), record(testCase)])).toThrow(
      "Duplicate"
    );
    expect(() => scoreRecords([record(simple)])).toThrow("Unknown");
    expect(() =>
      scoreRecords([record(testCase, "exa", { suite: "read" })])
    ).toThrow("metadata mismatch");
  });
});
