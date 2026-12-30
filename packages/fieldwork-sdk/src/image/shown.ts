// Which of an image's candidates stands for it. Ranking uses it on the
// server and the render script in the page, to choose the URLs it loads, so
// it is one self-contained function, serialised with `toString()`.

import type { ImageCandidate } from "./collect.js";

/**
 * The candidate that stands for an image: the largest declared, then the
 * widest, then a lazy or responsive URL over the plain src, which is often a
 * placeholder, then https over http. Undefined for no candidates.
 *
 * Self-contained so it can be serialised into a page script.
 */
export const shownCandidate = (
  candidates: readonly ImageCandidate[]
): ImageCandidate | undefined => {
  const PREFERENCE = [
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

  let shown: ImageCandidate | undefined;
  let best = { area: -1, preference: 0, secure: 0, width: 0 };

  for (const candidate of candidates) {
    const { height, source, width } = candidate;

    const rank = {
      area: width === undefined || height === undefined ? 0 : width * height,
      preference: PREFERENCE.indexOf(source),
      secure: candidate.url.startsWith("https:") ? 1 : 0,
      width: width ?? 0,
    };

    const wins =
      rank.area - best.area ||
      rank.width - best.width ||
      best.preference - rank.preference ||
      rank.secure - best.secure;

    if (shown === undefined || wins > 0) {
      shown = candidate;
      best = rank;
    }
  }

  return shown;
};
