import { blocksOf, includesText, resultText } from "./score-text.ts";
import type { BenchResult } from "./types.ts";

const HTML_ROW = /<tr\b[^>]*>(?<row>[\s\S]*?)<\/tr>/giu;
const HTML_CELL = /<t[dh]\b[^>]*>(?<cell>[\s\S]*?)<\/t[dh]>/giu;
const HTML_TAG = /<[^>]*>/gu;

const markdownRows = (text: string): string[][] =>
  text
    .split("\n")
    .filter((line) => line.includes("|"))
    .map((line) =>
      line
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean)
    )
    .filter((cells) => cells.length >= 2);

const htmlRows = (text: string): string[][] =>
  [...text.matchAll(HTML_ROW)].map((row) =>
    [...(row[1] ?? "").matchAll(HTML_CELL)].map((cell) =>
      (cell[1] ?? "").replaceAll(HTML_TAG, " ")
    )
  );

const containsPair = (
  cells: readonly string[],
  pair: readonly [string, string]
): boolean =>
  cells.some(
    (cell, index) =>
      includesText(cell, pair[0]) &&
      cells.some(
        (other, otherIndex) =>
          otherIndex !== index && includesText(other, pair[1])
      )
  );

/** Pair only cells in one actual table row, never two words in a paragraph. */
export const tableRowPair = (
  result: BenchResult | undefined,
  pair: readonly [string, string]
): boolean => {
  const texts = [resultText(result)];

  for (const block of blocksOf(result)) {
    texts.push(block.text);
    const rows = new Map<number, string[]>();

    for (const cell of block.cells ?? []) {
      const row = rows.get(cell.row) ?? [];
      row.push(cell.text);
      rows.set(cell.row, row);
    }

    if ([...rows.values()].some((cells) => containsPair(cells, pair))) {
      return true;
    }
  }

  return texts.some((text) =>
    [...markdownRows(text), ...htmlRows(text)].some((cells) =>
      containsPair(cells, pair)
    )
  );
};
