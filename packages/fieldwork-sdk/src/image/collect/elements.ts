// The collector's element sources: img, picture, noscript fallbacks and
// inline backgrounds. Each runs on the server and inside a page script; see
// markup.ts for what they may refer to.

import type {
  CandidateSink,
  CollectDocument,
  CollectElement,
  ImageContext,
  ImageSource,
} from "../collect.js";
import {
  isInside,
  lazyAttributes,
  nodeList,
  parseSrcset,
  pixels,
} from "./markup.js";

/** Where `node` sits, read from its ancestors from `from` up, with `alt` from the image itself. */
export const contextOf = (
  node: CollectElement,
  from: CollectElement | null
): ImageContext => {
  // The site's header, navigation and footer, and its pop-ups (newsletter
  // and promotion dialogs), unless they sit in the page's main content.
  const chromeTags = new Set(["header", "nav", "footer", "dialog"]);

  const chromeRoles = new Set([
    "banner",
    "navigation",
    "contentinfo",
    "dialog",
    "alertdialog",
  ]);

  const context: ImageContext = {
    alt: (node.getAttribute("alt") ?? "").trim(),
    chrome: false,
    figure: false,
  };

  for (let parent = from; parent !== null; parent = parent.parentNode) {
    const tag = parent.nodeName.toLowerCase();
    context.figure ||= tag === "figure";

    if (tag === "main" || tag === "article") {
      // Any chrome tag seen so far sits inside the page's content, such as an
      // article's own header or a lightbox dialog inside main.
      context.chrome = false;
    } else if (
      chromeTags.has(tag) ||
      (tag !== "#document" &&
        chromeRoles.has(parent.getAttribute("role") ?? ""))
    ) {
      context.chrome = true;
    }
  }

  return context;
};

/** The size an element declares, from its width and height attributes. */
interface Declared {
  width: number | undefined;
  height: number | undefined;
}

/** Adds each srcset entry, sized from its descriptor and the element's declared aspect ratio. */
export const addSrcset = (
  sink: CandidateSink,
  srcset: string | null,
  source: ImageSource,
  element: number,
  { height, width }: Declared,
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

    if (descriptor.unit?.toLowerCase() === "w" && value > 0) {
      entryWidth = value;
    } else if (
      descriptor.unit !== undefined &&
      value > 0 &&
      width !== undefined
    ) {
      entryWidth = Math.round(width * value);
    } else if (entry.descriptor === "") {
      entryWidth = width;
    }

    const entryHeight =
      entryWidth !== undefined && width !== undefined && height !== undefined
        ? Math.round((entryWidth * height) / width)
        : undefined;

    sink.add(entry.url, source, element, entryWidth, entryHeight, context);
  }
};

/** An img's src, srcset and lazy attributes, all as one element. */
export const addImg = (
  sink: CandidateSink,
  img: CollectElement,
  element: number,
  context: ImageContext,
  noscript: boolean
) => {
  const declared = {
    height: pixels(img.getAttribute("height")),
    width: pixels(img.getAttribute("width")),
  };

  sink.add(
    img.getAttribute("src"),
    noscript ? "noscript" : "img",
    element,
    declared.width,
    declared.height,
    context
  );
  addSrcset(
    sink,
    img.getAttribute("srcset"),
    noscript ? "noscript" : "srcset",
    element,
    declared,
    context
  );
  const lazy = noscript ? "noscript" : "data-attribute";
  const attributes = lazyAttributes();

  for (const name of attributes.src) {
    sink.add(
      img.getAttribute(name),
      lazy,
      element,
      declared.width,
      declared.height,
      context
    );
  }

  for (const name of attributes.srcset) {
    addSrcset(sink, img.getAttribute(name), lazy, element, declared, context);
  }
};

/**
 * img elements, with a picture's sources as the same element. An img inside
 * noscript is read with the noscript fallbacks, because a browser exposes
 * noscript content as text and domino as elements.
 */
export const collectImgs = (document: CollectDocument, sink: CandidateSink) => {
  const pictures = new Map<
    CollectElement,
    { context: ImageContext; declared: Declared; element: number }
  >();

  for (const img of nodeList(document.querySelectorAll("img"))) {
    if (isInside(img, "noscript")) {
      continue;
    }

    const element = sink.next();
    const context = sink.placed(img, img.parentNode);
    const picture = img.parentNode;

    if (picture !== null && picture.nodeName.toLowerCase() === "picture") {
      pictures.set(picture, {
        context,
        declared: {
          height: pixels(img.getAttribute("height")),
          width: pixels(img.getAttribute("width")),
        },
        element,
      });
    }

    addImg(sink, img, element, context, false);
  }

  for (const [picture, { context, declared: fallback, element }] of pictures) {
    for (const source of nodeList(picture.querySelectorAll("source"))) {
      const declared = {
        height: pixels(source.getAttribute("height")) ?? fallback.height,
        width: pixels(source.getAttribute("width")) ?? fallback.width,
      };

      for (const name of ["srcset", ...lazyAttributes().srcset]) {
        addSrcset(
          sink,
          source.getAttribute(name),
          "picture",
          element,
          declared,
          context
        );
      }
    }
  }
};

/**
 * noscript fallbacks: the same markup in a browser (text) and on domino
 * (elements), parsed again in an inert document so nothing loads.
 */
export const collectNoscript = (
  document: CollectDocument,
  sink: CandidateSink
) => {
  for (const noscript of nodeList(document.querySelectorAll("noscript"))) {
    const inert = document.implementation.createHTMLDocument("");

    if (inert.body === null) {
      continue;
    }

    inert.body.innerHTML = noscript.innerHTML;

    for (const img of nodeList(inert.body.querySelectorAll("img"))) {
      addImg(sink, img, sink.next(), contextOf(img, noscript.parentNode), true);
    }
  }
};

/** Inline background images. */
export const collectBackgrounds = (
  document: CollectDocument,
  sink: CandidateSink
) => {
  for (const styled of nodeList(document.querySelectorAll("[style]"))) {
    const style = styled.getAttribute("style") ?? "";

    for (const declaration of style.matchAll(
      /background(?:-image)?\s*:(?<value>[^;]*)/giu
    )) {
      const value = declaration.groups?.value ?? "";

      for (const match of value.matchAll(
        /url\(\s*(?<quote>['"]?)(?<url>.*?)\k<quote>\s*\)/giu
      )) {
        sink.add(
          match.groups?.url,
          "css-background",
          sink.next(),
          undefined,
          undefined,
          sink.placed(styled, styled)
        );
      }
    }
  }
};
