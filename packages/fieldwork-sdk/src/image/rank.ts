// Grouping and ranking, on the server only: candidates from one element, or
// sharing a URL, become one image, and images are ordered by pixel area
// weighted by the ranking rules in rules.ts.

import type { ImageCandidate, ImageSource } from "./collect.js";
import { resolveOriginal } from "./resolve.js";
import { judge } from "./rules.js";

/** One image on the page, at its largest known URL. */
export interface BestImage {
  /** The image's largest known URL: its original, when a CDN pattern names one. */
  url: string;
  /**
   * Whether the page showed `url`: false when a CDN pattern built it, so it
   * may not load. The page's own URL is then first in `variants`.
   */
  verified: boolean;
  /** The image's other URLs, such as the page's own, smaller srcset entries and lazy-loading placeholders. */
  variants: string[];
  /** Width in pixels, when the page declares it or the CDN's URL names the original's. */
  width?: number;
  /** Height in pixels, when the page declares it or the CDN's URL names the original's. */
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
  const [shown] = candidates.toSorted(better);
  if (shown === undefined) {
    throw new Error("an image group has no candidates");
  }
  const original = resolveOriginal(shown.url);
  // The page's declared size, or else the size the CDN's URL names.
  const top =
    shown.width === undefined || shown.height === undefined
      ? { ...shown, height: original.height, width: original.width }
      : shown;
  const score = judge(candidates, top);
  if (score === undefined) {
    return undefined;
  }
  return {
    measured: false,
    score,
    sources: [...new Set(candidates.map((candidate) => candidate.source))],
    url: original.url,
    variants: [
      ...new Set(
        [shown, ...candidates]
          .map((candidate) => candidate.url)
          .filter((url) => url !== original.url)
      ),
    ],
    verified: original.verified,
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
