import type { Box } from "@howells/fieldwork-sdk";

import { blocksOf, includesText } from "./score-text.ts";
import type { BenchResult, NormalizedBox } from "./types.ts";

const valid = (box: NormalizedBox): boolean =>
  box.every(Number.isFinite) &&
  box[0] >= 0 &&
  box[1] >= 0 &&
  box[2] > 0 &&
  box[3] > 0 &&
  box[0] + box[2] <= 1.000001 &&
  box[1] + box[3] <= 1.000001;

export const boxIoU = (first: NormalizedBox, second: NormalizedBox): number => {
  if (!valid(first) || !valid(second)) {
    return 0;
  }

  const width = Math.max(
    0,
    Math.min(first[0] + first[2], second[0] + second[2]) -
      Math.max(first[0], second[0])
  );

  const height = Math.max(
    0,
    Math.min(first[1] + first[3], second[1] + second[3]) -
      Math.max(first[1], second[1])
  );

  const intersection = width * height;

  return (
    intersection / (first[2] * first[3] + second[2] * second[3] - intersection)
  );
};

interface PlacedText {
  text: string;
  box: Box;
}

export const bestBoxIoU = (
  result: BenchResult | undefined,
  page: number,
  expected: NormalizedBox,
  text?: string
): number => {
  const candidates: PlacedText[] = [];

  for (const block of blocksOf(result).filter((entry) => entry.page === page)) {
    if (block.box !== undefined) {
      candidates.push({ box: block.box, text: block.text });
    }

    candidates.push(...(block.words ?? []), ...(block.lines ?? []));

    for (const cell of block.cells ?? []) {
      if (cell.box !== undefined) {
        candidates.push({ box: cell.box, text: cell.text });
      }

      for (const box of cell.boxes ?? []) {
        candidates.push({ box, text: cell.text });
      }

      candidates.push(...(cell.lines ?? []));
    }
  }

  let best = 0;

  for (const candidate of candidates) {
    if (text !== undefined && !includesText(candidate.text, text)) {
      continue;
    }

    const { left, top, width, height } = candidate.box;
    best = Math.max(best, boxIoU(expected, [left, top, width, height]));
  }

  return best;
};
