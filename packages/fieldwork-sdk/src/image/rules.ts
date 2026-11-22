// The ranking rules, after prior art (Postlight's parser, newspaper): which
// images are left out, and how an image's area is weighted. Read from HTML,
// the area is the image's pixel area; on a rendered page, it is the box the
// page shows the image at, less the further below the first viewport, since
// a large original shown as a thumbnail or far down is rarely the page's own
// image. Each rule is here because it changes a top pick in the labelled
// corpus (tests/image/corpus.test.ts) for the better; rules that changed
// none, such as URL words for logos and icons, were left out. The one
// exception is leaving out SVGs, which the spec asks for and which costs
// the corpus nothing.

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

/** A URL path to an SVG: drawn decoration (icons, logos, patterns), not a photograph. */
const SVG_PATH = /\.svgz?$/iu;

/** How much being the page's largest contentful paint raises an image. */
const LCP_WEIGHT = 2;

/** The bottom of a rendered page's first viewport, in CSS pixels from the top. */
const FOLD = 800;

/** How far below the first viewport, in CSS pixels, an image's weight halves. */
const DEPTH = 500;

/**
 * The box area, in CSS pixels, assumed on a rendered page for an image the
 * page names but does not show, such as a sharing image: a small content image.
 */
const UNSHOWN_BOX = 100_000;

/**
 * The area of the largest box the page shows the image at, weighted by how
 * far below the first viewport it sits; `UNSHOWN_BOX` when no element of it
 * is shown.
 */
const shownArea = (candidates: ImageCandidate[]) => {
  let best = 0;
  for (const { context } of candidates) {
    const layout = context?.layout;
    if (layout !== undefined) {
      const below = Math.max(0, layout.top - FOLD);
      best = Math.max(
        best,
        (layout.width * layout.height) / (1 + below / DEPTH)
      );
    }
  }
  return best === 0 ? UNSHOWN_BOX : best;
};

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
 * its area, weighted by the rules. `rendered` says whether the page was
 * rendered, and so whether its boxes rank it. Undefined when the image is
 * left out: it sits in the site's header, nav or footer, it is an SVG, or
 * its known size is too small for content (which leaves out 1×1 tracking
 * pixels and spacers).
 */
export const judge = (
  candidates: ImageCandidate[],
  top: ImageCandidate,
  rendered: boolean
): number | undefined => {
  const context = candidates.find(
    (candidate) => candidate.context !== undefined
  )?.context;
  if (
    context?.chrome === true ||
    SVG_PATH.test(new URL(top.url).pathname) ||
    (top.width ?? MIN_SIDE) < MIN_SIDE ||
    (top.height ?? MIN_SIDE) < MIN_SIDE
  ) {
    return undefined;
  }
  return (
    (rendered ? shownArea(candidates) : areaOf(candidates, top)) *
    contentWeight(context) *
    sharingWeight(candidates, top) *
    (context?.layout?.lcp === true ? LCP_WEIGHT : 1)
  );
};
