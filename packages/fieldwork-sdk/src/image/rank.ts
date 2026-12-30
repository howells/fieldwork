// Grouping and ranking, on the server only: candidates from one element, or
// sharing a URL, become one image, and images are ordered by area (pixels,
// or on a rendered page the box shown) weighted by the ranking rules in
// rules.ts.

import type { ImageCandidate, ImageSource } from "./collect.js";
import { resolveOriginal } from "./resolve.js";
import { judge } from "./rules.js";
import { shownCandidate } from "./shown.js";

/** Where the page names an image: a candidate's source, or "lcp" when a render found it was the page's largest contentful paint. */
export type BestImageSource = ImageSource | "lcp";

/**
 * Natural sizes by URL, measured in the rendered page, and null for a URL
 * the browser tried and could not load; absent when the page was not
 * rendered.
 */
export type Measured = ReadonlyMap<
  string,
  { width: number; height: number } | null
>;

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
  /** Where the page names the image, in the order first found, then "lcp" when it was the rendered page's largest contentful paint. */
  sources: BestImageSource[];
  /**
   * How good the image is; higher is better. Its pixel area, or on a rendered
   * page the box it is shown at, weighted by the ranking rules.
   */
  score: number;
}

/** The URL that names an image whatever its size or scheme: its original's, over https. */
const imageKey = (url: string) =>
  resolveOriginal(url).url.replace(/^http:/u, "https:");

/** Candidates in groups: one per element, merged where two elements name the same image. */
const group = (candidates: ImageCandidate[]): ImageCandidate[][] => {
  const parent = new Map<number, number>();

  // A loop, not recursion: a page can chain more images than the stack holds.
  const find = (element: number): number => {
    let root = element;

    for (
      let up = parent.get(root);
      up !== undefined && up !== root;
      up = parent.get(root)
    ) {
      root = up;
    }

    for (let at = element; at !== root;) {
      const next = parent.get(at) ?? root;
      parent.set(at, root);
      at = next;
    }

    return root;
  };

  const byUrl = new Map<string, number>();

  for (const { element, url } of candidates) {
    const key = imageKey(url);
    const earlier = byUrl.get(key);

    if (earlier === undefined) {
      byUrl.set(key, element);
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
    const existing = groups.get(root);

    if (existing === undefined) {
      groups.set(root, [candidate]);
    } else {
      existing.push(candidate);
    }
  }

  return [...groups.values()];
};

interface Size {
  width?: number;
  height?: number;
}

const areaOf = (size: Size) => (size.width ?? 0) * (size.height ?? 0);

/** The width and height that are known. */
const sized = (size: Size) => ({
  ...(size.width !== undefined && { width: size.width }),
  ...(size.height !== undefined && { height: size.height }),
});

/**
 * Where an image is after a render: at the CDN original when it loaded at
 * least as large as the page's own URL, else at the page's own URL, since a
 * pattern URL that did not load, or loaded smaller (a CDN's placeholder),
 * is not the original. Null when a verified original was not tried;
 * "failed" when the browser could not load the image at any of its URLs.
 */
const renderedPlace = (
  shown: ImageCandidate,
  original: ReturnType<typeof resolveOriginal>,
  measured: Measured
) => {
  const loaded = measured.get(original.url);
  const own = measured.get(shown.url);

  if (loaded === null && (original.verified || own === null)) {
    return "failed";
  }

  if (
    loaded !== undefined &&
    loaded !== null &&
    areaOf(loaded) >= areaOf(own ?? shown)
  ) {
    return { measured: true, url: original.url, verified: true, ...loaded };
  }

  if (loaded === undefined && original.verified) {
    return null;
  }

  return {
    measured: own !== undefined && own !== null,
    url: shown.url,
    verified: true,
    ...sized(own ?? shown),
  };
};

/** The size to report on the cheap path: the CDN original's embedded size, else the candidate's declared size. */
const cheapSize = (
  original: ReturnType<typeof resolveOriginal>,
  shown: ImageCandidate
): Size => {
  if (original.width !== undefined && original.height !== undefined) {
    return original;
  }

  return shown.width === undefined || shown.height === undefined
    ? original
    : shown;
};

/**
 * The URL an image is returned at and its size: measured, else the CDN
 * original's embedded size when the CDN's URL names it, else declared. See
 * `renderedPlace` for a rendered page.
 */
const placeOf = (shown: ImageCandidate, measured: Measured | undefined) => {
  const original = resolveOriginal(shown.url);

  const rendered =
    measured === undefined ? null : renderedPlace(shown, original, measured);

  if (rendered !== null) {
    return rendered;
  }

  return {
    measured: false,
    url: original.url,
    verified: original.verified,
    ...sized(cheapSize(original, shown)),
  };
};

/**
 * The best candidate in `candidates` that did not fail to load in the browser,
 * paired with its resolved place, or null when every candidate failed.
 */
const pickPlace = (
  candidates: ImageCandidate[],
  measured: Measured | undefined
) => {
  const remaining = [...candidates];

  while (remaining.length > 0) {
    const shown = shownCandidate(remaining);

    if (shown === undefined) {
      break;
    }

    const place = placeOf(shown, measured);

    if (place !== "failed") {
      return { place, shown };
    }

    remaining.splice(remaining.indexOf(shown), 1);
  }

  return null;
};

/**
 * One image per group, at the group's best candidate, or undefined when the
 * rules leave it out or the browser could not load any of its URLs.
 */
const toImage = (
  candidates: ImageCandidate[],
  measured: Measured | undefined
): BestImage | undefined => {
  if (candidates.length === 0) {
    throw new Error("an image group has no candidates");
  }

  const picked = pickPlace(candidates, measured);

  if (picked === null) {
    return undefined;
  }

  const { place, shown } = picked;

  const score = judge(
    candidates,
    {
      ...shown,
      height: place.height,
      width: place.width,
    },
    measured !== undefined
  );

  if (score === undefined) {
    return undefined;
  }

  return {
    ...place,
    score,
    sources: [
      ...new Set(candidates.map((candidate) => candidate.source)),
      ...(candidates.some(
        (candidate) =>
          candidate.context?.chrome !== true &&
          candidate.context?.layout?.lcp === true
      )
        ? (["lcp"] as const)
        : []),
    ],
    variants: [
      ...new Set(
        [shown, ...candidates].flatMap((candidate) =>
          candidate.url === place.url ? [] : [candidate.url]
        )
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
