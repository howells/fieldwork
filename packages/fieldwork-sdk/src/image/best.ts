// `bestImages`: a page's images, best first, from HTML the provider read or a
// render in the provider's browser. Nothing here fetches; the page comes
// through the router's `read` and `act`.

import { createDocument } from "@mixmark-io/domino";

import { FieldworkError, invalidRequest } from "../errors.js";
import type { ActResult, Meta, Page } from "../types.js";
import { collectImages } from "./collect.js";
import { rankImages } from "./rank.js";
import type { BestImage } from "./rank.js";
import { parseRendered, RENDER_TIMEOUT, renderScript } from "./render.js";
import type { RenderedPage } from "./render.js";

/** The call settings each read and render gets. */
interface Call {
  signal?: AbortSignal;
  retries?: number;
}

/**
 * What `bestImages` needs from a Fieldwork instance: a `read` that returns the
 * page's HTML as `rawHtml` when asked for `format: "raw"`, and an `act` that
 * runs a Playwright script and returns its value (Kernel). An instance
 * without both does not compile.
 */
export interface ImageRouter {
  read: (url: string, options: { format: "raw" } & Call) => Promise<Page>;
  act: (
    code: string,
    options: { timeout: number } & Call
  ) => Promise<ActResult>;
  providerFor: (capability: "read" | "act") => string | undefined;
}

/**
 * `R` when its read takes a `format`, else `never`. The call settings in the
 * read's options would otherwise let through a read that has no `format`
 * and so cannot return raw HTML, such as Firecrawl's.
 */
export type RawReader<R extends ImageRouter> =
  "format" extends keyof NonNullable<Parameters<R["read"]>[1]> ? R : never;

/** Options for `bestImages`. */
export interface BestImagesOptions {
  /** The most images to return. Defaults to every image found. */
  limit?: number;
  /**
   * Whether to render the page in a browser, through `act`, which finds
   * images JavaScript loads and measures real sizes. "never" only reads the
   * HTML; "always" renders without reading; "auto", the default, reads first
   * and renders only when the read leaves no image, a top pick with no
   * size, or a top pick that barely leads the next.
   */
  render?: "never" | "always" | "auto";
  /** Cancels the read and the render. */
  signal?: AbortSignal;
  /** How many times the read and the render repeat a request that can succeed on repeat; see `CallOptions`. */
  retries?: number;
}

/** What `bestImages` returns. An empty `images` means the page has no images, never that it could not be read. */
export interface BestImages {
  /** The page's images, best first. */
  images: BestImage[];
  /** Whether the page was rendered in a browser. */
  rendered: boolean;
  /**
   * The usage of every call made, added up, with their warnings. `requestId`
   * is set only when one call ran; each call's own is in `raw`.
   */
  meta?: Meta;
  /** The provider's response to each call made: the read, the render's `act`, or both. */
  raw: { read?: unknown; act?: unknown };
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

/** How far the top pick must lead the next for "auto" to trust the read. */
const CLEAR_LEAD = 1.2;

/** Whether the read's ranking is one "auto" trusts: a sized top pick that clearly leads. */
const trusted = (images: BestImage[]) => {
  const [top, next] = images;
  return (
    top?.width !== undefined &&
    top.height !== undefined &&
    (next === undefined || top.score >= next.score * CLEAR_LEAD)
  );
};

const sum = (a: number | undefined, b: number | undefined) =>
  a === undefined ? b : (b ?? 0) + a;

/** The calls' usage added up and their warnings together; the request id only when one call ran. */
const combined = (metas: (Meta | undefined)[]): Meta | undefined => {
  const present = metas.filter((meta) => meta !== undefined);
  const [only] = present;
  if (present.length < 2) {
    return only;
  }
  const units: Record<string, number> = {};
  let credits: number | undefined;
  let costUsd: number | undefined;
  for (const { usage } of present) {
    credits = sum(credits, usage?.credits);
    costUsd = sum(costUsd, usage?.costUsd);
    for (const [name, count] of Object.entries(usage?.units ?? {})) {
      units[name] = (units[name] ?? 0) + count;
    }
  }
  const warnings = present.flatMap((meta) => meta.warnings ?? []);
  return {
    usage: {
      ...(credits !== undefined && { credits }),
      ...(costUsd !== undefined && { costUsd }),
      ...(Object.keys(units).length > 0 && { units }),
    },
    ...(warnings.length > 0 && { warnings }),
  };
};

/** The cheap path: the page's HTML, read and ranked. */
const readImages = async (
  web: ImageRouter,
  provider: string,
  url: string,
  call: Call
) => {
  const page = await web.read(url, { format: "raw", ...call });
  const html = htmlOf(provider, url, page);
  return {
    images: rankImages(collectImages(createDocument(html), page.url)),
    page,
  };
};

/**
 * The render path: the page rendered by the provider's browser, its images
 * collected with their layout and the likeliest measured. Throws
 * `ProviderError`, with `meta` covering every call so far, when the script
 * fails, returns something else, or the page answers an error status.
 */
const renderImages = async (
  web: ImageRouter,
  url: string,
  before: Meta | undefined,
  call: Call
) => {
  const provider = web.providerFor("act");
  if (provider === undefined) {
    throw new FieldworkError(
      "Unsupported",
      "this Fieldwork does not offer act"
    );
  }
  const act = await web.act(renderScript(url), {
    ...call,
    timeout: RENDER_TIMEOUT,
  });
  const meta = combined([before, act.meta]);
  const fail = (message: string, cause: unknown) =>
    new FieldworkError("ProviderError", `${provider} ${message}`, {
      cause,
      provider,
      ...(meta && { meta }),
    });
  if (act.error !== undefined) {
    throw fail(`could not render ${url}: ${act.error}`, act.raw);
  }
  let rendered: RenderedPage;
  try {
    rendered = parseRendered(act);
  } catch (error) {
    throw fail(`rendered ${url} but the script returned something else`, error);
  }
  const { status } = rendered;
  if (status !== undefined && (status < 200 || status > 299)) {
    throw fail(`rendered ${url} but the page answered ${status}`, act.raw);
  }
  return {
    act,
    images: rankImages(rendered.candidates, rendered.measured),
    meta,
  };
};

/**
 * The best images on a page, largest first: `bestImages(web, url, { limit, render })`.
 * Reads the page through `web.read`, parses its HTML, gathers every image it
 * names (og:image, JSON-LD, img, srcset, picture, lazy attributes, noscript
 * and inline backgrounds), groups the URLs of one image into one entry, and
 * ranks them by pixel area. With `render`, the page is rendered through
 * `web.act` instead or as well, and ranked by the boxes it shows its images
 * at; see `BestImagesOptions`.
 *
 * Throws what the read or act throws, `Unsupported` when `web` cannot read
 * or act, `ProviderError` for an error status, an empty page or a failed
 * render (with the usage so far), and `InvalidRequest` for a `limit` that is
 * not a positive whole number.
 */
export const bestImages = async <R extends ImageRouter>(
  web: R & RawReader<R>,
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
  const render = options.render ?? "auto";
  const call: Call = { retries: options.retries, signal: options.signal };
  const read =
    render === "always"
      ? undefined
      : await readImages(web, provider, url, call);
  if (read !== undefined && (render === "never" || trusted(read.images))) {
    return {
      images: read.images.slice(0, options.limit),
      ...(read.page.meta && { meta: read.page.meta }),
      raw: { read: read.page.raw },
      rendered: false,
    };
  }
  const { act, images, meta } = await renderImages(
    web,
    url,
    read?.page.meta,
    call
  );
  return {
    images: images.slice(0, options.limit),
    ...(meta && { meta }),
    raw: {
      ...(read !== undefined && { read: read.page.raw }),
      act: act.raw,
    },
    rendered: true,
  };
};
