// Grouping and ranking, on the server only: candidates from one element, or
// sharing a URL, become one image, and images are ordered by pixel area
// weighted by the ranking rules in rules.ts.

import type { ImageCandidate, ImageSource } from "./collect.js";
import { judge } from "./rules.js";

/** One image on the page, at its largest known URL. */
export interface BestImage {
  /** The image's largest known URL. */
  url: string;
  /** The image's other URLs, such as smaller srcset entries and lazy-loading placeholders. */
  variants: string[];
  /** Width in pixels, when the page declares it. */
  width?: number;
  /** Height in pixels, when the page declares it. */
  height?: number;
  /** Whether `width` and `height` were measured from loaded pixels; false when they are only declared in markup. */
  measured: boolean;
  /** Where the page names the image, in the order first found. */
  sources: ImageSource[];
  /** How good the image is; higher is better. Its pixel area, weighted by the ranking rules. */
  score: number;
}

/**
 * Which URL stands for an image when no size tells them apart: a lazy or
 * responsive URL over the plain src, which is often a placeholder.
 */
const PREFERENCE: readonly ImageSource[] = [
  "data-attribute",
  "srcset",
  "picture",
  "noscript",
  "img",
  "json-ld",
  "og:image",
  "twitter:image",
  "css-background",
];

const area = (candidate: { width?: number; height?: number }) =>
  candidate.width === undefined || candidate.height === undefined
    ? 0
    : candidate.width * candidate.height;

/** The candidate that stands for its group: the largest, then the preferred source. */
const better = (a: ImageCandidate, b: ImageCandidate) =>
  area(b) - area(a) ||
  (b.width ?? 0) - (a.width ?? 0) ||
  PREFERENCE.indexOf(a.source) - PREFERENCE.indexOf(b.source);

/** Candidates in groups: one per element, merged where two elements name the same URL. */
const group = (candidates: ImageCandidate[]): ImageCandidate[][] => {
  const parent = new Map<number, number>();
  const find = (element: number): number => {
    const up = parent.get(element) ?? element;
    if (up === element) {
      return element;
    }
    const root = find(up);
    parent.set(element, root);
    return root;
  };
  const byUrl = new Map<string, number>();
  for (const { element, url } of candidates) {
    const earlier = byUrl.get(url);
    if (earlier === undefined) {
      byUrl.set(url, element);
    } else {
      const [a, b] = [find(earlier), find(element)];
      if (a !== b) {
        parent.set(Math.max(a, b), Math.min(a, b));
      }
    }
  }
  const groups = new Map<number, ImageCandidate[]>();
  for (const candidate of candidates) {
    const root = find(candidate.element);
    groups.set(root, [...(groups.get(root) ?? []), candidate]);
  }
  return [...groups.values()];
};

/** One image per group, at the group's best candidate, or undefined when the rules leave it out. */
const toImage = (candidates: ImageCandidate[]): BestImage | undefined => {
  const [top] = candidates.toSorted(better);
  if (top === undefined) {
    throw new Error("an image group has no candidates");
  }
  const score = judge(candidates, top);
  if (score === undefined) {
    return undefined;
  }
  return {
    measured: false,
    score,
    sources: [...new Set(candidates.map((candidate) => candidate.source))],
    url: top.url,
    variants: [
      ...new Set(
        candidates
          .map((candidate) => candidate.url)
          .filter((url) => url !== top.url)
      ),
    ],
    ...(top.width !== undefined && { width: top.width }),
    ...(top.height !== undefined && { height: top.height }),
  };
};

/** The candidates as images, best first. Images with equal scores keep document order. */
export const rankImages = (candidates: ImageCandidate[]): BestImage[] =>
  group(candidates)
    .map(toImage)
    .filter((image) => image !== undefined)
    .toSorted((a, b) => b.score - a.score);
