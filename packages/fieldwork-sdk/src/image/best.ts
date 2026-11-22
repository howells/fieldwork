// `bestImages`: a page's images, best first, from HTML the provider read.
// Nothing here fetches; the page comes through the router's `read`.

import { createDocument } from "@mixmark-io/domino";

import { FieldworkError, invalidRequest } from "../errors.js";
import type { Meta, Page } from "../types.js";
import { collectImages } from "./collect.js";
import { rankImages } from "./rank.js";
import type { BestImage } from "./rank.js";

/**
 * What `bestImages` needs from a Fieldwork instance: a `read` that returns the
 * page's HTML as `rawHtml` when asked for `format: "raw"` (Kernel and
 * Browserbase). An instance without one does not compile.
 */
export interface ImageReader {
  read: (url: string, options: { format: "raw" }) => Promise<Page>;
  providerFor: (capability: "read") => string | undefined;
}

/** Options for `bestImages`. */
export interface BestImagesOptions {
  /** The most images to return. Defaults to every image found. */
  limit?: number;
  /** "never" reads the page's HTML without rendering it in a browser. Defaults to "never". */
  render?: "never";
}

/** What `bestImages` returns. An empty `images` means the page has no images, never that it could not be read. */
export interface BestImages {
  /** The page's images, best first. */
  images: BestImage[];
  /** Whether the page was rendered in a browser. */
  rendered: false;
  /** The read's usage. */
  meta?: Meta;
  /** The provider's response to the read. */
  raw: unknown;
}

/** Throws `InvalidRequest` unless `limit` is unset or a positive whole number. */
const checkLimit = (provider: string, limit: number | undefined) => {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    throw invalidRequest(
      provider,
      `needs limit as a positive whole number, got ${limit}`
    );
  }
};

/**
 * The page's HTML. Throws `ProviderError`, with the read's `meta`, when the
 * page answered with a status that is not 2xx or came back empty: an empty
 * list must mean the page has no images.
 */
const htmlOf = (provider: string, url: string, page: Page): string => {
  const { meta, statusCode } = page;
  if (statusCode !== undefined && (statusCode < 200 || statusCode > 299)) {
    throw new FieldworkError(
      "ProviderError",
      `${provider} read ${url} but the page answered ${statusCode}`,
      { cause: page.raw, meta, provider }
    );
  }
  const html = page.rawHtml?.trim() ?? "";
  if (html === "") {
    throw new FieldworkError(
      "ProviderError",
      `${provider} read ${url} but returned no HTML`,
      { cause: page.raw, meta, provider }
    );
  }
  return html;
};

/**
 * The best images on a page, largest first: `bestImages(web, url, { limit })`.
 * Reads the page through `web.read`, parses its HTML, gathers every image it
 * names (og:image, JSON-LD, img, srcset, picture, lazy attributes, noscript
 * and inline backgrounds), groups the URLs of one image into one entry, and
 * ranks them by declared pixel area.
 *
 * Throws what the read throws, `Unsupported` when `web` cannot read, `ProviderError` for an error status or an
 * empty page, and `InvalidRequest` for a `limit` that is not a positive
 * whole number.
 */
export const bestImages = async (
  web: ImageReader,
  url: string,
  options: BestImagesOptions = {}
): Promise<BestImages> => {
  const provider = web.providerFor("read");
  if (provider === undefined) {
    throw new FieldworkError(
      "Unsupported",
      "this Fieldwork does not offer read"
    );
  }
  checkLimit(provider, options.limit);
  const page = await web.read(url, { format: "raw" });
  const html = htmlOf(provider, url, page);
  const images = rankImages(collectImages(createDocument(html), page.url));
  return {
    images: images.slice(0, options.limit),
    ...(page.meta && { meta: page.meta }),
    raw: page.raw,
    rendered: false,
  };
};
