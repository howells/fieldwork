// The collector: every image a document names, as candidates. It runs on the
// server against domino's document and, as `collectImagesSource`, inside a
// provider's browser. So it and the sources it reads through (collect/) refer
// to nothing but standard globals (`URL`, `JSON`) and one another, and
// `collectImagesSource` defines them all in one closed scope. Types are
// erased, so the interfaces below are free.

import {
  addImg,
  addSrcset,
  collectBackgrounds,
  collectImgs,
  collectNoscript,
  contextOf,
} from "./collect/elements.js";
import {
  isInside,
  lazyAttributes,
  nodeList,
  parseSrcset,
  pixels,
} from "./collect/markup.js";
import {
  collectJsonLd,
  collectSharing,
  jsonPixels,
} from "./collect/metadata.js";

/** Where a candidate was found. */
export type ImageSource =
  | "og:image"
  | "twitter:image"
  | "json-ld"
  | "img"
  | "srcset"
  | "picture"
  | "data-attribute"
  | "noscript"
  | "css-background";

/** Where an image sits in the document: the signals ranking reads. */
export interface ImageContext {
  /** The img's alt text, trimmed; empty when it has none. */
  alt: string;
  /** Inside a figure element. */
  figure: boolean;
  /**
   * Inside the site's chrome: a header, nav or footer element, or their ARIA
   * roles, outside any main or article element, where a header is the
   * content's own.
   */
  chrome: boolean;
  /** Where a browser laid the element out; only when the page was rendered. */
  layout?: ImageLayout;
}

/** An element's place in a rendered page, from the render script's probe. */
export interface ImageLayout {
  /** The rendered box's width in CSS pixels. */
  width: number;
  /** The rendered box's height in CSS pixels. */
  height: number;
  /** The box's top, in CSS pixels from the top of the page. */
  top: number;
  /** Whether the element was the page's largest contentful paint before any scroll. */
  lcp: boolean;
}

/** One URL the document names for an image, before grouping. */
export interface ImageCandidate {
  /** Absolute http or https URL. */
  url: string;
  source: ImageSource;
  /** Declared width in pixels: an attribute, a srcset `w` descriptor or metadata. */
  width?: number;
  /** Declared height in pixels. */
  height?: number;
  /**
   * The element the candidate came from, numbered in document order.
   * Candidates sharing one (an img's src, srcset and lazy attributes, or a
   * picture's sources) are the same image.
   */
  element: number;
  /** Where the element sits; absent for metadata (og:image, twitter:image, JSON-LD). */
  context?: ImageContext;
}

/** The parts of a DOM element the collector reads; a browser's and domino's both have them. */
export interface CollectElement {
  readonly nodeName: string;
  readonly parentNode: CollectElement | null;
  readonly textContent: string | null;
  innerHTML: string;
  getAttribute: (name: string) => string | null;
  querySelectorAll: (selectors: string) => ArrayLike<CollectElement>;
}

/** The parts of a DOM document the collector reads. */
export interface CollectDocument {
  readonly body: CollectElement | null;
  readonly implementation: {
    createHTMLDocument: (title: string) => CollectDocument;
  };
  /** The first match: null in a browser and undefined on domino when none matches. */
  querySelector: (selectors: string) => CollectElement | null | undefined;
  querySelectorAll: (selectors: string) => ArrayLike<CollectElement>;
}

/** What each of the collector's sources writes its candidates through. */
export interface CandidateSink {
  /** Numbers the next element, in document order. */
  next: () => number;
  /** Resolves a URL against the page; undefined unless it is http or https. */
  absolute: (value: string | null | undefined) => string | undefined;
  /** Adds a candidate when `value` resolves to an http or https URL. */
  add: (
    value: string | null | undefined,
    source: ImageSource,
    element: number,
    width?: number,
    height?: number,
    context?: ImageContext
  ) => void;
  /** Where a live element sits, laid out when the page was rendered. */
  placed: (node: CollectElement, from: CollectElement | null) => ImageContext;
}

/**
 * Every image candidate in `document`, with URLs resolved against `baseUrl`
 * (or the document's `<base href>`). Reads og:image and twitter:image,
 * JSON-LD image fields, `img` (src, srcset and lazy-loading attributes),
 * `picture` sources, `noscript` fallbacks and inline background images.
 * Only http and https URLs are kept.
 *
 * `probe`, in a rendered page, lays out each img and background element.
 *
 * To run it in a page, use `collectImagesSource`, which brings the functions
 * it calls; see the file comment.
 */
export const collectImages = (
  document: CollectDocument,
  baseUrl: string,
  probe?: (element: CollectElement) => ImageLayout
): ImageCandidate[] => {
  const candidates: ImageCandidate[] = [];
  let elements = 0;

  let base = baseUrl;
  const baseHref = document.querySelector("base[href]")?.getAttribute("href");

  if (baseHref !== null && baseHref !== undefined) {
    try {
      base = new URL(baseHref, baseUrl).href;
    } catch {
      // An unparseable <base href> is ignored, as a browser ignores it.
    }
  }

  const absolute = (value: string | null | undefined): string | undefined => {
    const trimmed = value?.trim();

    if (trimmed === undefined || trimmed === "") {
      return undefined;
    }

    try {
      const url = new URL(trimmed, base);

      return url.protocol === "http:" || url.protocol === "https:"
        ? url.href
        : undefined;
    } catch {
      return undefined;
    }
  };

  const sink: CandidateSink = {
    absolute,
    add: (value, source, element, width, height, context) => {
      const url = absolute(value);

      if (url === undefined) {
        return;
      }

      candidates.push({
        element,
        source,
        url,
        ...(width !== undefined && { width }),
        ...(height !== undefined && { height }),
        ...(context !== undefined && { context }),
      });
    },
    next: () => {
      elements += 1;

      return elements;
    },
    placed: (node, from) => {
      const context = contextOf(node, from);

      if (probe !== undefined) {
        context.layout = probe(node);
      }

      return context;
    },
  };

  collectSharing(document, sink);
  collectJsonLd(document, sink);
  collectImgs(document, sink);
  collectNoscript(document, sink);
  collectBackgrounds(document, sink);

  return candidates;
};

/**
 * `collectImages` as the source of an expression, for a page script: it
 * evaluates to the collector, with every function it calls defined beside it
 * in a closed scope, so it runs with nothing in scope but standard globals.
 * Each is defined under the name the build gave it, which is the name the
 * others call it by.
 */
export const collectImagesSource = `(() => {
${[
  nodeList,
  pixels,
  parseSrcset,
  isInside,
  lazyAttributes,
  jsonPixels,
  collectSharing,
  collectJsonLd,
  contextOf,
  addSrcset,
  addImg,
  collectImgs,
  collectNoscript,
  collectBackgrounds,
]
  .map((helper) => `const ${helper.name} = ${helper.toString()};`)
  .join("\n")}
return ${collectImages.toString()};
})()`;
