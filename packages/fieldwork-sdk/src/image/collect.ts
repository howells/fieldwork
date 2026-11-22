// The collector: every image a document names, as candidates. It runs on the
// server against domino's document and, serialised with `toString()`, inside
// a provider's browser, so it must stay one self-contained function: no
// imports and no reference to anything outside its body but standard globals
// (`URL`, `JSON`). Types are erased, so the interfaces below are free.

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
  querySelector: (selectors: string) => CollectElement | null;
  querySelectorAll: (selectors: string) => ArrayLike<CollectElement>;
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
 * Self-contained so it can be serialised into a page script; see the file
 * comment. Its helpers live inside it for the same reason.
 */
export const collectImages = (
  document: CollectDocument,
  baseUrl: string,
  probe?: (element: CollectElement) => ImageLayout
): ImageCandidate[] => {
  const LAZY_SRC = [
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
  ];
  const LAZY_SRCSET = ["data-srcset", "data-lazy-srcset"];

  const candidates: ImageCandidate[] = [];
  let elements = 0;

  /** The nodes as an array. domino's NodeList is not iterable, so it cannot be spread. */
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- the collector is self-contained
  const list = (nodes: ArrayLike<CollectElement>): CollectElement[] =>
    // oxlint-disable-next-line unicorn/prefer-spread -- domino's NodeList is not iterable
    Array.from(nodes);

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

  /** A positive pixel count written as "640" or "640px", or undefined. */
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- the collector is self-contained
  const pixels = (value: string | null | undefined): number | undefined => {
    const match = /^\s*(?<count>\d+(?:\.\d+)?)\s*(?:px)?\s*$/iu.exec(
      value ?? ""
    );
    const count = Number(match?.groups?.count ?? Number.NaN);
    return count > 0 ? count : undefined;
  };

  const add = (
    value: string | null | undefined,
    source: ImageSource,
    element: number,
    width?: number,
    height?: number,
    context?: ImageContext
  ) => {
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
  };

  /** srcset entries as written: a URL is a run of non-space; a trailing comma ends it with no descriptor. */
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- the collector is self-contained
  const parseSrcset = (srcset: string) => {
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

  /** Adds each srcset entry, sized from its descriptor and the element's declared aspect ratio. */
  const addSrcset = (
    srcset: string | null,
    source: ImageSource,
    element: number,
    width: number | undefined,
    height: number | undefined,
    context: ImageContext
  ) => {
    if (srcset === null) {
      return;
    }
    for (const entry of parseSrcset(srcset)) {
      const descriptor =
        /^(?<value>\d+(?:\.\d+)?)(?<unit>[wx])$/iu.exec(entry.descriptor)
          ?.groups ?? {};
      const value = Number(descriptor.value);
      let entryWidth: number | undefined;
      if (descriptor.unit?.toLowerCase() === "w") {
        entryWidth = value;
      } else if (descriptor.unit !== undefined && width !== undefined) {
        entryWidth = width * value;
      } else if (entry.descriptor === "") {
        entryWidth = width;
      }
      const entryHeight =
        entryWidth !== undefined && width !== undefined && height !== undefined
          ? Math.round((entryWidth * height) / width)
          : undefined;
      add(entry.url, source, element, entryWidth, entryHeight, context);
    }
  };

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- the collector is self-contained
  const inside = (node: CollectElement, tag: string) => {
    let parent = node.parentNode;
    while (parent !== null) {
      if (parent.nodeName.toLowerCase() === tag) {
        return true;
      }
      parent = parent.parentNode;
    }
    return false;
  };

  const CHROME_TAGS = new Set(["header", "nav", "footer"]);
  const CHROME_ROLES = new Set(["banner", "navigation", "contentinfo"]);
  /** Where `node` sits, read from its ancestors from `from` up, with `alt` from the image itself. */
  const contextOf = (
    node: CollectElement,
    from: CollectElement | null
  ): ImageContext => {
    const context: ImageContext = {
      alt: (node.getAttribute("alt") ?? "").trim(),
      chrome: false,
      figure: false,
    };
    let content = false;
    for (let parent = from; parent !== null; parent = parent.parentNode) {
      const tag = parent.nodeName.toLowerCase();
      content ||= tag === "main" || tag === "article";
      context.figure ||= tag === "figure";
      context.chrome ||=
        CHROME_TAGS.has(tag) ||
        (tag !== "#document" &&
          CHROME_ROLES.has(parent.getAttribute("role") ?? ""));
    }
    context.chrome &&= !content;
    return context;
  };

  /** Where a live element sits, laid out when the page was rendered. */
  const placed = (node: CollectElement, from: CollectElement | null) => {
    const context = contextOf(node, from);
    if (probe !== undefined) {
      context.layout = probe(node);
    }
    return context;
  };

  /** An img's src, srcset and lazy attributes, all as one element. */
  const addImg = (
    img: CollectElement,
    element: number,
    context: ImageContext,
    noscript: boolean
  ) => {
    const width = pixels(img.getAttribute("width"));
    const height = pixels(img.getAttribute("height"));
    add(
      img.getAttribute("src"),
      noscript ? "noscript" : "img",
      element,
      width,
      height,
      context
    );
    addSrcset(
      img.getAttribute("srcset"),
      noscript ? "noscript" : "srcset",
      element,
      width,
      height,
      context
    );
    const lazy = noscript ? "noscript" : "data-attribute";
    for (const name of LAZY_SRC) {
      add(img.getAttribute(name), lazy, element, width, height, context);
    }
    for (const name of LAZY_SRCSET) {
      addSrcset(img.getAttribute(name), lazy, element, width, height, context);
    }
  };

  // og:image and twitter:image, with og:image's width and height, which
  // belong to the og:image before them.
  const og: {
    url: string;
    element: number;
    width?: number;
    height?: number;
  }[] = [];
  for (const meta of list(document.querySelectorAll("meta"))) {
    const key = (
      meta.getAttribute("property") ??
      meta.getAttribute("name") ??
      ""
    ).toLowerCase();
    const content = meta.getAttribute("content");
    if (
      key === "og:image" ||
      key === "og:image:url" ||
      key === "og:image:secure_url"
    ) {
      const url = absolute(content);
      if (url !== undefined && og.at(-1)?.url !== url) {
        elements += 1;
        og.push({ element: elements, url });
      }
    } else if (key === "og:image:width" || key === "og:image:height") {
      const last = og.at(-1);
      if (last !== undefined) {
        last[key === "og:image:width" ? "width" : "height"] = pixels(content);
      }
    } else if (key === "twitter:image" || key === "twitter:image:src") {
      elements += 1;
      add(content, "twitter:image", elements);
    }
  }
  for (const entry of og) {
    add(entry.url, "og:image", entry.element, entry.width, entry.height);
  }

  // JSON-LD: every `image` and `thumbnailUrl`, as a URL, a list or an
  // ImageObject, anywhere in the graph. There is no schema library in a page
  // script, so the parsed JSON is narrowed by hand.
  /* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters -- the collector runs in the page without a parser */
  const jsonPixels = (value: unknown) =>
    typeof value === "number" || typeof value === "string"
      ? pixels(String(value))
      : undefined;
  const visitImage = (value: unknown) => {
    if (typeof value === "string") {
      elements += 1;
      add(value, "json-ld", elements);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        visitImage(item);
      }
    } else if (typeof value === "object" && value !== null) {
      const fields = new Map<string, unknown>(Object.entries(value));
      const url = fields.get("contentUrl") ?? fields.get("url");
      if (typeof url === "string") {
        elements += 1;
        add(
          url,
          "json-ld",
          elements,
          jsonPixels(fields.get("width")),
          jsonPixels(fields.get("height"))
        );
      }
    }
  };
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item);
      }
    } else if (typeof value === "object" && value !== null) {
      for (const [key, child] of Object.entries(value)) {
        if (key === "image" || key === "thumbnailUrl") {
          visitImage(child);
        } else {
          walk(child);
        }
      }
    }
  };
  /* oxlint-enable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters */
  for (const script of list(
    document.querySelectorAll('script[type="application/ld+json"]')
  )) {
    try {
      const parsed: unknown = JSON.parse(script.textContent ?? "");
      walk(parsed);
    } catch {
      // A malformed JSON-LD block names no images.
    }
  }

  // img elements, with a picture's sources as the same element. An img
  // inside noscript is read with the noscript fallbacks below, because a
  // browser exposes noscript content as text and domino as elements.
  const pictures = new Map<
    CollectElement,
    { context: ImageContext; element: number }
  >();
  for (const img of list(document.querySelectorAll("img"))) {
    if (inside(img, "noscript")) {
      continue;
    }
    elements += 1;
    const context = placed(img, img.parentNode);
    const picture = img.parentNode;
    if (picture !== null && picture.nodeName.toLowerCase() === "picture") {
      pictures.set(picture, { context, element: elements });
    }
    addImg(img, elements, context, false);
  }
  for (const [picture, { context, element }] of pictures) {
    for (const source of list(picture.querySelectorAll("source"))) {
      const width = pixels(source.getAttribute("width"));
      const height = pixels(source.getAttribute("height"));
      for (const name of ["srcset", ...LAZY_SRCSET]) {
        addSrcset(
          source.getAttribute(name),
          "picture",
          element,
          width,
          height,
          context
        );
      }
    }
  }

  // noscript fallbacks: the same markup in a browser (text) and on domino
  // (elements), parsed again in an inert document so nothing loads.
  for (const noscript of list(document.querySelectorAll("noscript"))) {
    const inert = document.implementation.createHTMLDocument("");
    if (inert.body === null) {
      continue;
    }
    inert.body.innerHTML = noscript.innerHTML;
    for (const img of list(inert.body.querySelectorAll("img"))) {
      elements += 1;
      addImg(img, elements, contextOf(img, noscript.parentNode), true);
    }
  }

  // Inline background images.
  for (const styled of list(document.querySelectorAll("[style]"))) {
    const style = styled.getAttribute("style") ?? "";
    for (const match of style.matchAll(
      /background(?:-image)?\s*:[^;]*?url\(\s*(?<quote>['"]?)(?<url>.*?)\k<quote>\s*\)/giu
    )) {
      elements += 1;
      add(
        match.groups?.url,
        "css-background",
        elements,
        undefined,
        undefined,
        placed(styled, styled)
      );
    }
  }

  return candidates;
};
