// `bestImages`: a page's images, best first, from HTML the provider read or a
// render in the provider's browser. Nothing here fetches; the page comes
// through the router's `read` and `act`.

import { createDocument } from "@mixmark-io/domino";

import { FieldworkError, invalidRequest } from "../errors.js";
import type { ActResult, Meta, Page } from "../types.js";
import { checkCallSettings } from "../util.js";
import { blockedBy } from "./blocked.js";
import { collectImages } from "./collect.js";
import { rankImages } from "./rank.js";
import type { BestImage } from "./rank.js";
import {
  PAGE_STOPPED,
  parseRendered,
  RENDER_TIMEOUT,
  renderScript,
} from "./render.js";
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
 * without both does not compile. The types cannot tell a Playwright `act`
 * from another, such as Firecrawl's, so `bestImages` checks the provider at
 * run time; see `RENDERERS`.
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
  /** Bounds the read and the render together, in milliseconds. */
  timeout?: number;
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
   * Why the render failed, when "auto" rendered and the render failed, so the
   * images are the read's. Set only then; a failed render the read cannot
   * stand in for (it found no images, or `render` is "always") throws.
   */
  renderError?: FieldworkError;
  /**
   * The usage of every call made, added up, with their warnings. `requestId`
   * is set only when one call ran; each call's own is in `raw`.
   */
  meta?: Meta;
  /**
   * The provider's response to each call made: the read, and each of the
   * render's `act` calls in order (a second when the page failed in the
   * browser and was rendered again with other sites' scripts blocked).
   */
  raw: { read?: unknown; act?: unknown[] };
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

/** Throws `InvalidRequest` unless `url` parses and is http or https, before any provider call or browser session. */
const checkUrl = (provider: string, url: string) => {
  const parsed = URL.parse(url);

  if (parsed === null) {
    throw invalidRequest(provider, `cannot read ${url}: it is not a URL`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw invalidRequest(
      provider,
      `reads only http and https URLs, not ${parsed.protocol} (${url})`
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
      statusCode === 404 || statusCode === 410 ? "NotFound" : "ProviderError",
      `${provider} read ${url} but the page answered ${statusCode}`,
      { cause: page.raw, meta, provider, status: statusCode }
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

/** Whether the read settles the ranking for "auto": its top pick is sized and clearly leads the next. */
const hasSizedClearLeader = (images: BestImage[]) => {
  const [top, next] = images;

  return (
    top?.width !== undefined &&
    top.height !== undefined &&
    (next === undefined || top.score >= next.score * CLEAR_LEAD)
  );
};

/** `a + b`, where either may be missing; undefined only when both are. */
const addOptional = (a: number | undefined, b: number | undefined) =>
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
    credits = addOptional(credits, usage?.credits);
    costUsd = addOptional(costUsd, usage?.costUsd);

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

/** What `bestImages` found, before `limit` and with `meta` possibly missing. */
interface Found extends Omit<BestImages, "meta"> {
  meta: Meta | undefined;
}

/** The result: at most `limit` of the images, with `meta` and `renderError` only when set. */
const resultOf = (
  { images, meta, renderError, ...found }: Found,
  limit: number | undefined
): BestImages => ({
  ...found,
  images: images.slice(0, limit),
  ...(meta && { meta }),
  ...(renderError && { renderError }),
});

/** The read, when there was one: its page and the images ranked from it. */
interface Read {
  images: BestImage[];
  page: Page;
  /** What the page is instead of the page, such as "a captcha", when it has no images; see `blockedBy`. */
  blocked?: string;
}

/** The cheap path: the page's HTML, read and ranked. */
const readImages = async (
  web: ImageRouter,
  provider: string,
  url: string,
  call: Call
): Promise<Read> => {
  const page = await web.read(url, { format: "raw", ...call });
  const document = createDocument(htmlOf(provider, url, page));

  try {
    const images = rankImages(collectImages(document, page.url));

    const blocked =
      images.length === 0 ? blockedBy(document, page.url) : undefined;

    return { images, page, ...(blocked !== undefined && { blocked }) };
  } catch (error) {
    // domino recurses through the tree for `textContent`, so a deeply nested page overflows the stack.
    if (!(error instanceof RangeError)) {
      throw error;
    }

    throw new FieldworkError(
      "ProviderError",
      `${provider} read ${url} but its HTML is nested too deeply to look through for images`,
      { cause: error, provider, ...(page.meta && { meta: page.meta }) }
    );
  }
};

/** Providers whose `act` runs the render script: a Playwright script given `page`. */
export const RENDERERS: readonly string[] = ["kernel"];

/**
 * The provider that runs `act`. Throws `Unsupported` when `web` has none, or
 * one whose `act` does not run a Playwright script, such as Firecrawl's.
 */
const actProvider = (web: ImageRouter): string => {
  const provider = web.providerFor("act");

  if (provider === undefined) {
    throw new FieldworkError(
      "Unsupported",
      "this Fieldwork does not offer act"
    );
  }

  if (!RENDERERS.includes(provider)) {
    throw new FieldworkError(
      "Unsupported",
      `${provider} act does not run the render script; bestImages renders through ${RENDERERS.join(" or ")}`,
      { provider }
    );
  }

  return provider;
};

/** The cheap path's result: the read's images, not rendered. */
const readResult = ({ images, page }: Read, limit: number | undefined) =>
  resultOf(
    { images, meta: page.meta, raw: { read: page.raw }, rendered: false },
    limit
  );

/** Whether `read` found images that can stand in for a failed render. */
const canStandIn = (read: Read | undefined): read is Read =>
  read !== undefined && read.images.length > 0;

/**
 * Whether a script error is the page failing in the browser (it stopped
 * responding, did not load in time or crashed the tab), which a second
 * render or the read can stand in for, rather than the script breaking,
 * which must throw.
 */
const pageFailed = (error: string) =>
  error.includes(PAGE_STOPPED) ||
  /\bTimeout \d+ms exceeded\b/u.test(error) ||
  error.includes("Target page, context or browser has been closed");

/** The warning on a result whose page was rendered again with other sites' scripts blocked. */
const RENDERED_AGAIN =
  "the page failed in the browser, so it was rendered again with other sites' scripts blocked";

/**
 * The render path's images, from the render script's value. Throws `NotFound`
 * for 404/410 and `ProviderError` otherwise, with `meta` covering every call
 * so far, when the script returned something else, the page answered an error
 * status, or it has no images and is a bot check, captcha or consent wall
 * instead.
 */
const renderedImages = (
  provider: string,
  url: string,
  act: ActResult,
  meta: Meta | undefined
): BestImage[] => {
  const fail = (
    message: string,
    cause: unknown,
    code: "NotFound" | "ProviderError" = "ProviderError",
    status?: number
  ) =>
    new FieldworkError(code, `${provider} ${message}`, {
      cause,
      provider,
      ...(meta && { meta }),
      ...(status !== undefined && { status }),
    });

  let rendered: RenderedPage;

  try {
    rendered = parseRendered(act);
  } catch (error) {
    throw fail(`rendered ${url} but the script returned something else`, error);
  }

  const { status } = rendered;

  if (status !== undefined && (status < 200 || status > 299)) {
    throw fail(
      `rendered ${url} but the page answered ${status}`,
      act.raw,
      status === 404 || status === 410 ? "NotFound" : "ProviderError",
      status
    );
  }

  const images = rankImages(rendered.candidates, rendered.measured);

  if (images.length === 0 && rendered.blocked !== undefined) {
    throw fail(
      `rendered ${url} but got ${rendered.blocked} instead of the page`,
      act.raw
    );
  }

  return images;
};

/** Attaches combined `meta` to a rethrown `FieldworkError` when earlier calls already ran. */
const withCombinedMeta = (
  error: FieldworkError,
  meta: Meta | undefined
): FieldworkError =>
  meta === undefined
    ? error
    : new FieldworkError(error.code, error.message, {
        cause: error.cause,
        jobId: error.jobId,
        meta,
        provider: error.provider,
        retryAfter: error.retryAfter,
        retryable: error.retryable,
        status: error.status,
      });

/**
 * Renders the page through `act` and ranks what it shows. A page that fails
 * in the browser is rendered once more with other sites' scripts blocked,
 * since ads, trackers and chat widgets keep some pages too busy to answer;
 * the result then carries `RENDERED_AGAIN` in `meta.warnings`. When the
 * provider or the page still fails (a Fieldwork error from `act` other than
 * `Aborted`, or a page that failed in the browser) after a read that found
 * images, the read's images come back with the failure as `renderError`.
 * Anything else throws: a broken script, a value the script never returns,
 * an error status, and any error in ranking.
 */
const renderWithReadFallback = async (
  web: ImageRouter,
  actor: string,
  url: string,
  read: Read | undefined,
  options: BestImagesOptions,
  call: Call,
  deadline: number | undefined
): Promise<BestImages> => {
  const acts: ActResult[] = [];

  /** Every call's usage: the read's, each act's, and `thrown`'s, an act that threw. */
  const metaOf = (thrown?: FieldworkError) =>
    combined([
      read?.page.meta,
      ...acts.map((act) => act.meta),
      thrown?.meta,
      acts.length > 1 ? { warnings: [RENDERED_AGAIN] } : undefined,
    ]);

  const rawOf = () => ({
    ...(read && { read: read.page.raw }),
    ...(acts.length > 0 && { act: acts.map((act) => act.raw) }),
  });

  const fallBack = (
    stand: Read,
    renderError: FieldworkError,
    thrown?: FieldworkError
  ) =>
    resultOf(
      {
        images: stand.images,
        meta: metaOf(thrown),
        raw: rawOf(),
        renderError,
        rendered: false,
      },
      options.limit
    );

  const render = async (blockOtherSitesScripts: boolean) => {
    const remaining =
      deadline === undefined ? undefined : deadline - Date.now();

    const timeout =
      remaining === undefined
        ? RENDER_TIMEOUT
        : Math.max(1, Math.min(RENDER_TIMEOUT, remaining));

    const act = await web.act(renderScript(url, { blockOtherSitesScripts }), {
      ...call,
      timeout,
    });

    acts.push(act);

    return act;
  };

  let act: ActResult;

  try {
    act = await render(false);

    if (
      act.error !== undefined &&
      pageFailed(act.error) &&
      call.signal?.aborted !== true
    ) {
      act = await render(true);
    }
  } catch (error) {
    if (error instanceof FieldworkError) {
      if (canStandIn(read) && error.code !== "Aborted") {
        return fallBack(read, error, error);
      }

      if (read !== undefined || acts.length > 0) {
        throw withCombinedMeta(error, metaOf(error));
      }
    }

    throw error;
  }

  const meta = metaOf();

  if (act.error !== undefined) {
    const failure = new FieldworkError(
      "ProviderError",
      `${actor} could not render ${url}: ${act.error}`,
      { cause: act.raw, provider: actor, ...(meta && { meta }) }
    );

    if (canStandIn(read) && pageFailed(act.error)) {
      return fallBack(read, failure);
    }

    throw failure;
  }

  return resultOf(
    {
      images: renderedImages(actor, url, act, meta),
      meta,
      raw: rawOf(),
      rendered: true,
    },
    options.limit
  );
};

/** Combines `signal` with a deadline from `timeout`, when either is set. */
const callSignal = (
  signal: AbortSignal | undefined,
  timeout: number | undefined
): AbortSignal | undefined => {
  const signals = [
    signal,
    timeout === undefined ? undefined : AbortSignal.timeout(timeout),
  ].filter((item) => item !== undefined);

  return signals.length > 1 ? AbortSignal.any(signals) : signals[0];
};

/** Resolves the providers `render` requires, throwing `Unsupported` when either is missing. */
const providersFor = (
  web: ImageRouter,
  render: "never" | "always" | "auto"
) => {
  const reader = render === "always" ? undefined : web.providerFor("read");

  if (render !== "always" && reader === undefined) {
    throw new FieldworkError(
      "Unsupported",
      "this Fieldwork does not offer read"
    );
  }

  const actor = render === "never" ? undefined : actProvider(web);

  return { actor, primary: reader ?? actor ?? "fieldwork", reader };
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
 * Under "auto", a render that fails after a read that found images does not
 * throw: the read's images come back, with `rendered: false` and the
 * failure as `renderError`.
 *
 * Throws what the read or act throws, `Unsupported` when `web` cannot read
 * or act, `NotFound` for a 404 or 410 page, `ProviderError` for another error
 * status, an empty page, a page with no images that is a bot check, captcha,
 * access-denied page or consent wall, or a failed render the read cannot stand
 * in for (with the usage so far), and `InvalidRequest` for an invalid URL,
 * `timeout`, `retries` or a `limit` that is not a positive whole number.
 */
export const bestImages = async <R extends ImageRouter>(
  web: R & RawReader<R>,
  url: string,
  options: BestImagesOptions = {}
): Promise<BestImages> => {
  const render = options.render ?? "auto";
  const { actor, primary, reader } = providersFor(web, render);
  checkLimit(primary, options.limit);
  checkUrl(primary, url);
  checkCallSettings({ retries: options.retries, timeout: options.timeout });

  const deadline =
    options.timeout === undefined ? undefined : Date.now() + options.timeout;

  const call: Call = {
    retries: options.retries,
    signal: callSignal(options.signal, options.timeout),
  };

  const read =
    reader === undefined ? undefined : await readImages(web, reader, url, call);

  if (render === "never" && read !== undefined && reader !== undefined) {
    if (read.blocked !== undefined) {
      throw new FieldworkError(
        "ProviderError",
        `${reader} read ${url} but got ${read.blocked} instead of the page`,
        {
          cause: read.page.raw,
          provider: reader,
          ...(read.page.meta && { meta: read.page.meta }),
        }
      );
    }

    return readResult(read, options.limit);
  }

  if (read !== undefined && hasSizedClearLeader(read.images)) {
    return readResult(read, options.limit);
  }

  return await renderWithReadFallback(
    web,
    actor ?? actProvider(web),
    url,
    read,
    options,
    call,
    deadline
  );
};
