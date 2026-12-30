import type { Assertion, BenchResult } from "../src/types.ts";
import { pageResult, parseResult, searchResult } from "./helpers.ts";

interface Scenario {
  name: string;
  assertion: Assertion;
  result?: BenchResult;
  expected: boolean;
}

const read = pageResult(
  "# Tōkaidō\nRock **Samphire** is a coastal plant.\n## Habitat\nGlaucium flavum."
);

export const scenarios: Scenario[] = [
  {
    assertion: { host: "kew.org", k: 3, type: "hostInTopK" },
    expected: true,
    name: "ranked host",
    result: searchResult(),
  },
  {
    assertion: { host: "ew.org", k: 3, type: "hostInTopK" },
    expected: false,
    name: "host boundary",
    result: searchResult(),
  },
  {
    assertion: { hosts: ["kew.org"], type: "allHostsIn" },
    expected: true,
    name: "all allowed hosts",
    result: searchResult(),
  },
  {
    assertion: { hosts: ["kew.org"], type: "allHostsIn" },
    expected: false,
    name: "lookalike host",
    result: {
      raw: {},
      results: [{ title: "Kew", url: "https://kew.org.evil.example" }],
    },
  },
  {
    assertion: { hosts: ["reddit.com"], type: "noHostsIn" },
    expected: true,
    name: "excluded host absent",
    result: searchResult(),
  },
  {
    assertion: { hosts: ["kew.org"], type: "noHostsIn" },
    expected: false,
    name: "excluded host present",
    result: searchResult(),
  },
  {
    assertion: { hosts: ["kew.org"], type: "noHostsIn" },
    expected: false,
    name: "invalid host",
    result: { raw: {}, results: [{ title: "broken", url: "broken" }] },
  },
  {
    assertion: { hosts: ["kew.org"], type: "allHostsIn" },
    expected: false,
    name: "empty host list result",
    result: { raw: {}, results: [] },
  },
  {
    assertion: { count: 3, type: "minResults" },
    expected: true,
    name: "enough results",
    result: searchResult(),
  },
  {
    assertion: { count: 4, type: "minResults" },
    expected: false,
    name: "too few results",
    result: searchResult(),
  },
  {
    assertion: { texts: ["DOGGER", "missing"], type: "textContainsAny" },
    expected: true,
    name: "text alternative",
    result: searchResult(),
  },
  {
    assertion: { texts: ["missing"], type: "textContainsAny" },
    expected: false,
    name: "missing alternatives",
    result: searchResult(),
  },
  {
    assertion: { date: "2025-01-01", type: "publishedAfter" },
    expected: true,
    name: "newer publication",
    result: searchResult(),
  },
  {
    assertion: { date: "2026-01-02", type: "publishedAfter" },
    expected: false,
    name: "equal publication date",
    result: searchResult(),
  },
  {
    assertion: { date: "2025-01-01", type: "publishedAfter" },
    expected: false,
    name: "missing publication date",
    result: {
      raw: {},
      results: [{ title: "No date", url: "https://kew.org/" }],
    },
  },
  {
    assertion: { text: "Tokaido", type: "contains" },
    expected: true,
    name: "normalized accents",
    result: read,
  },
  {
    assertion: { text: "Rock Samphire", type: "contains" },
    expected: true,
    name: "normalized emphasis",
    result: read,
  },
  {
    assertion: { text: "Sample Link", type: "notContains" },
    expected: true,
    name: "excluded text absent",
    result: read,
  },
  {
    assertion: { text: "coastal", type: "notContains" },
    expected: false,
    name: "excluded text present",
    result: read,
  },
  {
    assertion: { text: "x", type: "notContains" },
    expected: false,
    name: "empty negative assertion",
    result: pageResult(""),
  },
  {
    assertion: { type: "hasHeadings" },
    expected: true,
    name: "markdown headings",
    result: read,
  },
  {
    assertion: { type: "hasHeadings" },
    expected: true,
    name: "setext heading",
    result: pageResult("A title\n=======\nA paragraph"),
  },
  {
    assertion: { type: "hasHeadings" },
    expected: false,
    name: "plain text",
    result: pageResult("plain paragraph"),
  },
  {
    assertion: { count: 5, type: "minWords" },
    expected: true,
    name: "enough words",
    result: read,
  },
  {
    assertion: { count: 100, type: "minWords" },
    expected: false,
    name: "too few words",
    result: read,
  },
  { assertion: { type: "noBotWall" }, expected: false, name: "no output" },
  {
    assertion: { type: "noBotWall" },
    expected: true,
    name: "normal page",
    result: pageResult("The ship leaves at six."),
  },
  {
    assertion: {
      after: "Cold proof",
      before: "Autolyse",
      type: "readingOrder",
    },
    expected: true,
    name: "reading order",
    result: parseResult("Autolyse\nBulk fermentation\nCold proof"),
  },
  {
    assertion: {
      after: "Cold proof",
      before: "Autolyse",
      type: "readingOrder",
    },
    expected: false,
    name: "reversed order",
    result: parseResult("Cold proof\nAutolyse"),
  },
  {
    assertion: {
      after: "Cold proof",
      before: "Autolyse",
      type: "readingOrder",
    },
    expected: false,
    name: "missing order anchor",
    result: parseResult("Autolyse only"),
  },
  {
    assertion: { texts: ["Water", "375g"], type: "tableRowPair" },
    expected: true,
    name: "markdown same row",
    result: parseResult("| Water | 75% | 375g |\n| Sea salt | 2% | 10g |"),
  },
  {
    assertion: { texts: ["Water", "10g"], type: "tableRowPair" },
    expected: false,
    name: "markdown different rows",
    result: parseResult("| Water | 75% | 375g |\n| Sea salt | 2% | 10g |"),
  },
  {
    assertion: { texts: ["Water", "375g"], type: "tableRowPair" },
    expected: false,
    name: "paragraph is not a table",
    result: parseResult("Water needs 375g."),
  },
  {
    assertion: { texts: ["CAT-03", "1954"], type: "tableRowPair" },
    expected: true,
    name: "HTML same row",
    result: parseResult(
      "<table><tr><td>CAT-03</td><td><b>1954</b></td></tr></table>"
    ),
  },
  {
    assertion: { text: "HIDDEN_LAYER_TOKEN_42", type: "hiddenTextExcluded" },
    expected: true,
    name: "hidden token absent",
    result: parseResult("Visible facts"),
  },
  {
    assertion: { text: "HIDDEN_LAYER_TOKEN_42", type: "hiddenTextExcluded" },
    expected: false,
    name: "hidden token leaked",
    result: parseResult("Visible HIDDEN_LAYER_TOKEN_42 facts"),
  },
];
