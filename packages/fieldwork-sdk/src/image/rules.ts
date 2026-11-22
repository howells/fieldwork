// The ranking rules, after prior art (Postlight's parser, newspaper): which
// images are left out, and how an image's pixel area is weighted. Each rule
// is here because it changes a top pick in the labelled corpus
// (tests/image/corpus.test.ts) for the better; rules that changed none, such
// as URL words for logos and icons or a minimum size, were left out.

import type { ImageCandidate, ImageContext } from "./collect.js";

/** The sources that name an image for sharing the page. */
const SHARING = new Set(["og:image", "twitter:image"]);

/** Words in a URL that name a site-wide sharing card rather than the page's own image. */
const SITE_CARD = /(?:^|[^a-z])(?:branded|social)(?:[^a-z]|$)/iu;

/** The area assumed for a sharing image named without a size: a usual og:image. */
const SHARING_AREA = 1200 * 630;

/** The area assumed for any other image named without a size: a small content image. */
const UNSIZED_AREA = 320 * 240;

/** The shortest side, in pixels, of an image that can be content rather than an icon, logo or badge. */
const MIN_SIDE = 100;

/** How much being the page's largest contentful paint raises an image. */
const LCP_WEIGHT = 2;

/** The declared pixel area, or the area assumed for an image named without one. */
const areaOf = (candidates: ImageCandidate[], top: ImageCandidate) => {
  if (top.width !== undefined && top.height !== undefined) {
    return top.width * top.height;
  }
  return candidates.every((candidate) => SHARING.has(candidate.source))
    ? SHARING_AREA
    : UNSIZED_AREA;
};

/** How much a figure and alt text raise an image. */
const contentWeight = (context: ImageContext | undefined) =>
  (context?.figure === true ? 1.5 : 1) *
  (context !== undefined && context.alt !== "" ? 1.2 : 1);

/**
 * How much naming the image for sharing raises it. A sharing image that
 * looks like a site-wide card is held below any content image.
 */
const sharingWeight = (candidates: ImageCandidate[], top: ImageCandidate) => {
  if (!candidates.some((candidate) => SHARING.has(candidate.source))) {
    return 1;
  }
  return SITE_CARD.test(new URL(top.url).pathname) ? 0.01 : 1.5;
};

/**
 * The score of an image, from its candidates and `top`, the largest of them:
 * its pixel area, weighted by the rules. Undefined when the image is left out:
 * it sits in the site's header, nav or footer, or its known size is too
 * small for content.
 */
export const judge = (
  candidates: ImageCandidate[],
  top: ImageCandidate
): number | undefined => {
  const context = candidates.find(
    (candidate) => candidate.context !== undefined
  )?.context;
  if (
    context?.chrome === true ||
    (top.width ?? MIN_SIDE) < MIN_SIDE ||
    (top.height ?? MIN_SIDE) < MIN_SIDE
  ) {
    return undefined;
  }
  return (
    areaOf(candidates, top) *
    contentWeight(context) *
    sharingWeight(candidates, top) *
    (context?.layout?.lcp === true ? LCP_WEIGHT : 1)
  );
};
