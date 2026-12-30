// Readers of markup the collector's sources share. Like the collector, they
// run on the server and inside a page script, so each refers to nothing but
// standard globals and the other functions `collectImagesSource` injects
// with it (see collect.ts).

import type { CollectElement } from "../collect.js";

/** The nodes as an array. */
export const nodeList = (nodes: ArrayLike<CollectElement>): CollectElement[] =>
  // oxlint-disable-next-line unicorn/prefer-spread -- domino's NodeList is not iterable, so it cannot be spread
  Array.from(nodes);

/** A positive pixel count written as "640" or "640px", or undefined. */
export const pixels = (
  value: string | null | undefined
): number | undefined => {
  const match = /^\s*(?<count>\d+(?:\.\d+)?)\s*(?:px)?\s*$/iu.exec(value ?? "");
  const count = Number(match?.groups?.count ?? Number.NaN);

  return count > 0 ? count : undefined;
};

/** srcset entries as written: a URL is a run of non-space; a trailing comma ends it with no descriptor. */
export const parseSrcset = (srcset: string) => {
  const entries: { url: string; descriptor: string }[] = [];
  let index = 0;

  while (index < srcset.length) {
    while (index < srcset.length && /[\s,]/u.test(srcset.charAt(index))) {
      index += 1;
    }

    let url = "";

    while (index < srcset.length && !/\s/u.test(srcset.charAt(index))) {
      url += srcset.charAt(index);
      index += 1;
    }

    if (url === "") {
      break;
    }

    let descriptor = "";

    if (url.endsWith(",")) {
      url = url.replace(/,+$/u, "");
    } else {
      while (index < srcset.length && srcset.charAt(index) !== ",") {
        descriptor += srcset.charAt(index);
        index += 1;
      }
    }

    entries.push({ descriptor: descriptor.trim(), url });
  }

  return entries;
};

/** Whether `node` has an ancestor with the tag name `tag`, lowercase. */
export const isInside = (node: CollectElement, tag: string) => {
  let parent = node.parentNode;

  while (parent !== null) {
    if (parent.nodeName.toLowerCase() === tag) {
      return true;
    }

    parent = parent.parentNode;
  }

  return false;
};

/** The attributes lazy-loading scripts keep an image's real URL in: as a src, and as a srcset. */
export const lazyAttributes = () => ({
  src: [
    "data-src",
    "data-lazy-src",
    "data-original",
    "data-lazy",
    "data-hi-res-src",
    "data-full-src",
    "data-large-src",
    "data-zoom-src",
    "data-zoom-image",
    "data-large_image",
  ],
  srcset: ["data-srcset", "data-lazy-srcset"],
});
