// The ranking rules, after prior art (Postlight's parser, newspaper): which
// images are left out, and how an image's area is weighted. Read from HTML,
// the area is the image's pixel area; on a rendered page, it is the box the
// page shows the image at, less the further it runs below the first viewport, since
// a large original shown as a thumbnail or far down is rarely the page's own
// image. Each rule is here because it changes a top pick in the labelled
// corpus (tests/image/corpus.test.ts) for the better; rules that changed
// none, such as URL words for logos and icons, were left out. The one
// exception is leaving out SVGs, which the spec asks for and which costs
// the corpus nothing.

import { greatest } from "../util.js";
import type { ImageCandidate } from "./collect.js";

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

/** How far an image's bottom edge runs below the first viewport, in CSS pixels, when its weight halves. */
const DEPTH = 500;

/**
 * The box area, in CSS pixels, assumed on a rendered page for an image the
 * page names but does not show, such as a sharing image: a small content image.
 */
const UNSHOWN_BOX = 100_000;

/** The pathname of `url`, or empty when `url` cannot parse. */
const pathnameOf = (url: string) => URL.parse(url)?.pathname ?? "";

/**
 * The area of the largest non-chrome box the page shows the image at, weighted
 * by how far its bottom edge runs below the first viewport, so a tall image
 * that only starts in the first viewport gives way to the one shown whole
 * there; `UNSHOWN_BOX` when no content element of it is laid out (or it is
 * also named in metadata), such as a sharing image. Undefined when its content
 * elements are laid out, every box is empty, and no metadata names it: the
 * page holds the image without showing it, as with a tracking pixel or a
 * hidden slide.
 */
const shownArea = (candidates: ImageCandidate[], content: ImageCandidate[]) => {
  const boxes = content.flatMap(({ context }) =>
    context?.layout === undefined ? [] : [context.layout]
  );

  if (boxes.length === 0) {
    return UNSHOWN_BOX;
  }

  const best = greatest(
    boxes.map(
      (layout) =>
        (layout.width * layout.height) /
        (1 + Math.max(0, layout.top + layout.height - FOLD) / DEPTH)
    )
  );

  if (best > 0) {
    return best;
  }

  return candidates.some((candidate) => candidate.context === undefined)
    ? UNSHOWN_BOX
    : undefined;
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

/** How much a figure and alt text raise an image, across its non-chrome placements. */
const contentWeight = (content: ImageCandidate[]) => {
  const figure = content.some(
    (candidate) => candidate.context?.figure === true
  );

  const alt = content.some(
    (candidate) =>
      candidate.context !== undefined && candidate.context.alt !== ""
  );

  return (figure ? 1.5 : 1) * (alt ? 1.2 : 1);
};

/**
 * How much naming the image for sharing raises it: most when the page also
 * shows it, as a product page does its main photograph, since a larger
 * image beside it is then a recommendation or a later view. A sharing image
 * that looks like a site-wide card is held below any content image.
 */
const sharingWeight = (candidates: ImageCandidate[], top: ImageCandidate) => {
  if (!candidates.some((candidate) => SHARING.has(candidate.source))) {
    return 1;
  }

  if (SITE_CARD.test(pathnameOf(top.url))) {
    return 0.01;
  }

  return candidates.some(
    (candidate) =>
      !SHARING.has(candidate.source) && candidate.source !== "json-ld"
  )
    ? 4
    : 1.5;
};

/**
 * The score of an image, from its candidates and `top`, the largest of them:
 * its area, weighted by the rules. `rendered` says whether the page was
 * rendered, and so whether its boxes rank it. Undefined when the image is
 * left out: every DOM placement sits in the site's header, nav, footer or
 * pop-up dialog, it is an SVG, its known size is too small for content (which
 * leaves out 1×1 tracking pixels and spacers), or a rendered page holds it
 * without showing it.
 */
export const judge = (
  candidates: ImageCandidate[],
  top: ImageCandidate,
  rendered: boolean
): number | undefined => {
  const dom = candidates.filter((candidate) => candidate.context !== undefined);
  const content = dom.filter((candidate) => candidate.context?.chrome !== true);

  if (
    (dom.length > 0 && content.length === 0) ||
    SVG_PATH.test(pathnameOf(top.url)) ||
    (top.width ?? MIN_SIDE) < MIN_SIDE ||
    (top.height ?? MIN_SIDE) < MIN_SIDE
  ) {
    return undefined;
  }

  const area = rendered
    ? shownArea(candidates, content)
    : areaOf(candidates, top);

  if (area === undefined) {
    return undefined;
  }

  const lcp = content.some(
    (candidate) => candidate.context?.layout?.lcp === true
  );

  return (
    area *
    contentWeight(content) *
    sharingWeight(candidates, top) *
    (lcp ? LCP_WEIGHT : 1)
  );
};
