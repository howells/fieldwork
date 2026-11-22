// The collector's metadata sources: the sharing images (og:image and
// twitter:image) and JSON-LD. Each runs on the server and inside a page
// script; see markup.ts for what they may refer to.

import type { CandidateSink, CollectDocument } from "../collect.js";
import { nodeList, pixels } from "./markup.js";

/**
 * og:image and twitter:image, with og:image's width and height, which
 * belong to the og:image before them.
 */
export const collectSharing = (
  document: CollectDocument,
  sink: CandidateSink
) => {
  const og: {
    url: string;
    element: number;
    width?: number;
    height?: number;
  }[] = [];
  for (const meta of nodeList(document.querySelectorAll("meta"))) {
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
      const url = sink.absolute(content);
      if (url !== undefined && og.at(-1)?.url !== url) {
        og.push({ element: sink.next(), url });
      }
    } else if (key === "og:image:width" || key === "og:image:height") {
      const last = og.at(-1);
      if (last !== undefined) {
        last[key === "og:image:width" ? "width" : "height"] = pixels(content);
      }
    } else if (key === "twitter:image" || key === "twitter:image:src") {
      sink.add(content, "twitter:image", sink.next());
    }
  }
  for (const entry of og) {
    sink.add(entry.url, "og:image", entry.element, entry.width, entry.height);
  }
};

/** A JSON-LD width or height, written as a number or a string, in pixels. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- parsed JSON is unknown until narrowed, and a page script has no schema library
export const jsonPixels = (value: unknown) =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- narrowing parsed JSON by hand, as above
  typeof value === "number" || typeof value === "string"
    ? pixels(String(value))
    : undefined;

/**
 * Every `image` and `thumbnailUrl` in the page's JSON-LD, as a URL, a list or
 * an ImageObject, anywhere in the graph. There is no schema library in a page
 * script, so the parsed JSON is narrowed by hand.
 */
export const collectJsonLd = (
  document: CollectDocument,
  sink: CandidateSink
) => {
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- parsed JSON is unknown until narrowed
  const visitImage = (value: unknown) => {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- narrowing parsed JSON by hand
    if (typeof value === "string") {
      sink.add(value, "json-ld", sink.next());
    } else if (Array.isArray(value)) {
      for (const item of value) {
        visitImage(item);
      }
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- narrowing parsed JSON by hand
    } else if (typeof value === "object" && value !== null) {
      const fields = new Map<string, unknown>(Object.entries(value));
      const url = fields.get("contentUrl") ?? fields.get("url");
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- narrowing parsed JSON by hand
      if (typeof url === "string") {
        sink.add(
          url,
          "json-ld",
          sink.next(),
          jsonPixels(fields.get("width")),
          jsonPixels(fields.get("height"))
        );
      }
    }
  };
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- parsed JSON is unknown until narrowed
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item);
      }
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- narrowing parsed JSON by hand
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
  for (const script of nodeList(
    document.querySelectorAll('script[type="application/ld+json"]')
  )) {
    try {
      const parsed: unknown = JSON.parse(script.textContent ?? "");
      walk(parsed);
    } catch {
      // A malformed JSON-LD block names no images.
    }
  }
};
