// Grouping and ranking, on the server only: candidates from one element, or
// sharing a URL, become one image, and images are ordered by pixel area
// weighted by the ranking rules in rules.ts.

import type { ImageCandidate, ImageSource } from "./collect.js";
import { resolveOriginal } from "./resolve.js";
import { judge } from "./rules.js";
import { shownCandidate } from "./shown.js";

/** Natural sizes by URL, measured in the rendered page; absent when the page was not rendered. */
export type Measured = ReadonlyMap<string, { width: number; height: number }>;

/** One image on the page, at its largest known URL. */
export interface BestImage {
  /** The image's largest known URL: its original, when a CDN pattern names one. */
  url: string;
  /**
   * Whether the page showed `url` or it loaded: false when a CDN pattern
   * built it, so it may not load. The page's own URL is then first in
   * `variants`. Always true when the page was rendered: a pattern URL that
   * did not load there gives way to the page's own.
   */
  verified: boolean;
  /** The image's other URLs, such as the page's own, smaller srcset entries and lazy-loading placeholders. */
  variants: string[];
  /** Width in pixels, when the page declares it or the CDN's URL names the original's. */
  width?: number;
  /** Height in pixels, when the page declares it or the CDN's URL names the original's. */
  height?: number;
  /**
   * Whether `width` and `height` were measured from loaded pixels; false when
   * they are declared in markup or named by the CDN's URL.
   */
  measured: boolean;
  /** Where the page names the image, in the order first found. */
  sources: ImageSource[];
  /** How good the image is; higher is better. Its pixel area, weighted by the ranking rules. */
  score: number;
}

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

/**
 * The URL an image is returned at and its size: measured, else declared,
 * else named by the CDN's URL. After a render, a pattern URL that did not
 * load gives way to the page's own.
 */
const placeOf = (shown: ImageCandidate, measured: Measured | undefined) => {
  const original = resolveOriginal(shown.url);
  const loaded = measured?.get(original.url);
  if (loaded !== undefined) {
    return { measured: true, url: original.url, verified: true, ...loaded };
  }
  if (measured !== undefined && !original.verified) {
    const size = measured.get(shown.url) ?? shown;
    return {
      measured: measured.has(shown.url),
      url: shown.url,
      verified: true,
      ...(size.width !== undefined && { width: size.width }),
      ...(size.height !== undefined && { height: size.height }),
    };
  }
  const size =
    shown.width === undefined || shown.height === undefined ? original : shown;
  return {
    measured: false,
    url: original.url,
    verified: original.verified,
    ...(size.width !== undefined && { width: size.width }),
    ...(size.height !== undefined && { height: size.height }),
  };
};

/** One image per group, at the group's best candidate, or undefined when the rules leave it out. */
const toImage = (
  candidates: ImageCandidate[],
  measured: Measured | undefined
): BestImage | undefined => {
  const shown = shownCandidate(candidates);
  if (shown === undefined) {
    throw new Error("an image group has no candidates");
  }
  const place = placeOf(shown, measured);
  const score = judge(candidates, {
    ...shown,
    height: place.height,
    width: place.width,
  });
  if (score === undefined) {
    return undefined;
  }
  return {
    ...place,
    score,
    sources: [...new Set(candidates.map((candidate) => candidate.source))],
    variants: [
      ...new Set(
        [shown, ...candidates]
          .map((candidate) => candidate.url)
          .filter((url) => url !== place.url)
      ),
    ],
  };
};

/**
 * The candidates as images, best first. Images with equal scores keep
 * document order. `measured` holds the sizes the render script measured.
 */
export const rankImages = (
  candidates: ImageCandidate[],
  measured?: Measured
): BestImage[] =>
  group(candidates)
    .map((images) => toImage(images, measured))
    .filter((image) => image !== undefined)
    .toSorted((a, b) => b.score - a.score);
