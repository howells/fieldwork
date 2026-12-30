import type { DocumentBlock, SearchResult } from "@howells/fieldwork-sdk";

import type { BenchResult } from "./types.ts";

const DIACRITICS = /\p{M}/gu;
const WHITE_SPACE = /\s+/gu;

const BOT_WALL =
  /verify (?:that )?you(?:'re| are) (?:a )?human|checking (?:your )?browser|just a moment(?:\.\.\.)?|attention required[!\s:]*cloudflare|enable javascript and cookies to continue|access denied|automated (?:access|requests)|unusual traffic|captcha|cf-chl-|perimeterx|px-captcha|robot check/iu;

const HTML_TAG = /<[^>]*>/gu;
const MARKDOWN_DECORATION = /[*_`~]/gu;

const HEADING =
  /(?:^|\n)\s{0,3}#{1,6}\s+\S|(?:^|\n)[^\n]+\n[=-]{3,}(?:\n|$)|<h[1-6](?:\s[^>]*)?>/iu;

export const normalizeText = (text: string): string =>
  text
    .normalize("NFKD")
    .replaceAll(DIACRITICS, "")
    .replaceAll(MARKDOWN_DECORATION, "")
    .replaceAll(WHITE_SPACE, " ")
    .trim()
    .toLowerCase();

export const includesText = (text: string, target: string): boolean =>
  normalizeText(text).includes(normalizeText(target));

export const searchResults = (
  result: BenchResult | undefined
): SearchResult[] =>
  result !== undefined && "results" in result ? result.results.slice(0, 5) : [];

export const blocksOf = (result: BenchResult | undefined): DocumentBlock[] =>
  result !== undefined && "blocks" in result ? (result.blocks ?? []) : [];

/** Score visible normalized content only. `raw` is preserved on disk, never graded. */
export const resultText = (result: BenchResult | undefined): string => {
  if (result === undefined) {
    return "";
  }

  if ("results" in result) {
    return searchResults(result)
      .map((item) =>
        [item.title, item.snippet, item.content]
          .filter((text) => text !== undefined)
          .join("\n")
      )
      .join("\n");
  }

  return (
    result.markdown ??
    ("html" in result ? (result.html ?? result.rawHtml ?? "") : "")
  );
};

/** Also inspect secondary normalized outputs so a hidden token leaking into a
 * block, cell or page cannot pass merely because the top-level Markdown omits it.
 */
export const allNormalizedText = (result: BenchResult | undefined): string => {
  if (result === undefined) {
    return "";
  }

  const pages =
    "pages" in result ? (result.pages?.map((page) => page.markdown) ?? []) : [];

  const blocks = blocksOf(result).flatMap((block) => [
    block.text,
    ...(block.lines?.map((line) => line.text) ?? []),
    ...(block.words?.map((word) => word.text) ?? []),
    ...(block.cells?.flatMap((cell) => [
      cell.text,
      ...(cell.lines?.map((line) => line.text) ?? []),
    ]) ?? []),
  ]);

  return [resultText(result), ...pages, ...blocks].join("\n");
};

export const hasBotWall = (result: BenchResult | undefined): boolean => {
  if (
    result !== undefined &&
    "statusCode" in result &&
    [401, 403, 429, 503].includes(result.statusCode ?? 0)
  ) {
    return true;
  }

  return BOT_WALL.test(resultText(result));
};

export const hasHeadings = (text: string): boolean => HEADING.test(text);

export const wordCount = (text: string): number =>
  normalizeText(text.replaceAll(HTML_TAG, " ")).split(" ").filter(Boolean)
    .length;

export const hostname = (url: string): string | undefined => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return undefined;
  }
};

export const matchesHost = (
  actual: string | undefined,
  expected: string
): boolean =>
  actual !== undefined &&
  (actual === expected || actual.endsWith(`.${expected}`));
