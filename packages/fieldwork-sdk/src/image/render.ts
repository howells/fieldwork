// The render path's script and its result. The script loads the page in the
// provider's browser (its document, then its load event up to a cap, since
// some pages never finish loading), reads the largest contentful paint before any scroll,
// scrolls to wake lazy loading, runs the collector with a layout probe, and
// loads the originals of the images likeliest to rank first to measure them:
// the largest shown, and those the page names without showing. Every step has
// a time cap, so one slow page cannot hang a batch. A page whose own scripts
// keep its main thread busy (ads, trackers and chat widgets, on Kernel's
// browser) stops answering the script's calls into it; those calls are
// capped too, and the script fails with "the page stopped responding".

import { z } from "zod/mini";

import type { ActResult } from "../types.js";
import { blockedBy } from "./blocked.js";
import { collectImagesSource } from "./collect.js";
import type { ImageCandidate } from "./collect.js";
import { resolveOriginal } from "./resolve.js";
import { shownCandidate } from "./shown.js";

/** The time caps, in milliseconds, and how many images the script measures. */
export const RENDER_CAPS = {
  /** Loading the page's document, to its DOMContentLoaded event. */
  document: 30_000,
  /**
   * How many images the script measures: this many of the largest shown,
   * and this many of those the page names without showing (sharing images
   * and JSON-LD).
   */
  images: 12,
  /** Waiting for the page's load event, after its document has loaded. */
  load: 10_000,
  /** Loading the originals to measure them, all at once. */
  measure: 5000,
  /** Waiting for the largest contentful paint to be reported. */
  paint: 1000,
  /**
   * How long past its own cap a call into the page may take before the page
   * counts as not responding.
   */
  respond: 10_000,
  /** Scrolling the page, in steps of one viewport. */
  scroll: 8000,
  /** Waiting for the network to settle after the load event. */
  settle: 3000,
  /** The pause after each scroll step, for lazy images to start loading. */
  step: 250,
};

/** The script's error when a call into the page outlives its cap. */
export const PAGE_STOPPED = "the page stopped responding";

/** The whole script's limit: the caps above, with room for the browser's own work. */
export const RENDER_TIMEOUT = 90_000;

/**
 * The Playwright script that renders `url` and returns a `Rendered`. The
 * collector, resolver and `shownCandidate` go in as their own source; see
 * their files.
 */
export const renderScript = (url: string) => `
const caps = ${JSON.stringify(RENDER_CAPS)};
const response = await page.goto(${JSON.stringify(url)}, { waitUntil: "domcontentloaded", timeout: caps.document });
// The load and network-idle waits only give the page time, each up to its cap: a page that never fires them (streaming, polling) is read as it stands, so a timeout there is safe to ignore; any other failure shows at the next call into the page.
await page.waitForLoadState("load", { timeout: caps.load }).catch(() => undefined);
await page.waitForLoadState("networkidle", { timeout: caps.settle }).catch(() => undefined);
const responding = async (call, cap) => {
  let timer;
  const stopped = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(${JSON.stringify(PAGE_STOPPED)})), cap + caps.respond);
  });
  try {
    return await Promise.race([call, stopped]);
  } finally {
    clearTimeout(timer);
  }
};
await responding(page.evaluate((wait) => new Promise((resolve) => {
  setTimeout(resolve, wait);
  new PerformanceObserver((list) => {
    const last = list.getEntries().at(-1);
    if (last !== undefined) window.__fieldworkLcp = last.element;
    resolve();
  }).observe({ type: "largest-contentful-paint", buffered: true });
}), caps.paint), caps.paint);
await responding(page.evaluate(async ({ scroll, step }) => {
  const end = Date.now() + scroll;
  for (let y = innerHeight; y < document.documentElement.scrollHeight && Date.now() < end; y += innerHeight) {
    scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, step));
  }
  scrollTo(0, 0);
}, caps), caps.scroll);
const found = await responding(page.evaluate(async ({ images, measure }) => {
  const collectImages = ${collectImagesSource};
  const blockedBy = ${blockedBy.toString()};
  const resolveOriginal = ${resolveOriginal.toString()};
  const shownCandidate = ${shownCandidate.toString()};
  const probe = (element) => {
    const box = element.getBoundingClientRect();
    return {
      height: Math.round(box.height),
      lcp: element === window.__fieldworkLcp,
      top: Math.round(box.top + scrollY),
      width: Math.round(box.width),
    };
  };
  const candidates = collectImages(document, location.href, probe);
  const groups = new Map();
  for (const candidate of candidates) {
    if (candidate.context?.chrome === true) continue;
    groups.set(candidate.element, [...(groups.get(candidate.element) ?? []), candidate]);
  }
  const placed = [...groups.values()].map((group) => {
    const layout = group.find((candidate) => candidate.context?.layout !== undefined)?.context.layout;
    return { layout, shown: shownCandidate(group) };
  });
  const laidOut = placed
    .filter(({ layout }) => layout !== undefined && layout.width * layout.height > 0)
    .sort((a, b) => Number(b.layout.lcp) - Number(a.layout.lcp) || b.layout.width * b.layout.height - a.layout.width * a.layout.height)
    .slice(0, images);
  const named = placed.filter(({ layout }) => layout === undefined).slice(0, images);
  const likeliest = [...laidOut, ...named];
  const urls = new Set();
  for (const { shown } of likeliest) {
    const original = resolveOriginal(shown.url);
    urls.add(original.url);
    if (!original.verified) urls.add(shown.url);
  }
  const deadline = new Promise((resolve) => setTimeout(resolve, measure));
  const sizes = await Promise.all([...urls].map((src) => Promise.race([
    new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image.naturalWidth > 0 ? { height: image.naturalHeight, url: src, width: image.naturalWidth } : undefined);
      image.onerror = () => resolve({ failed: src });
      image.src = src;
    }),
    deadline.then(() => undefined),
  ])));
  return { blocked: blockedBy(document, location.href) ?? null, candidates, failed: sizes.filter((size) => size?.failed !== undefined).map((size) => size.failed), measured: sizes.filter((size) => size?.width !== undefined), url: location.href };
}, caps), caps.measure);
return { ...found, status: response?.status() ?? null };
`;

const Size = z.object({ height: z.number(), width: z.number() });

const Candidate = z.object({
  context: z.optional(
    z.object({
      alt: z.string(),
      chrome: z.boolean(),
      figure: z.boolean(),
      layout: z.optional(
        z.object({
          height: z.number(),
          lcp: z.boolean(),
          top: z.number(),
          width: z.number(),
        })
      ),
    })
  ),
  element: z.number(),
  height: z.optional(z.number()),
  source: z.enum([
    "og:image",
    "twitter:image",
    "json-ld",
    "img",
    "srcset",
    "picture",
    "data-attribute",
    "noscript",
    "css-background",
  ]),
  url: z.string(),
  width: z.optional(z.number()),
});

/** What the render script returns. */
const Rendered = z.object({
  /** What the page is instead of the page, from `blockedBy`, or null. */
  blocked: z.nullish(z.string()),
  candidates: z.array(Candidate),
  /** The originals and page URLs the browser tried and could not load. */
  failed: z.array(z.string()),
  /** The originals and page URLs that loaded, at their natural sizes. */
  measured: z.array(z.extend(Size, { url: z.string() })),
  /** The page's status, or null when the browser saw none. */
  status: z.nullish(z.number()),
  /** The page's URL after redirects. */
  url: z.string(),
});

/** The render script's value, checked. */
export interface RenderedPage {
  /** What the page is instead of the page, such as "a captcha"; see `blockedBy`. */
  blocked?: string;
  candidates: ImageCandidate[];
  /** Natural sizes by URL for the URLs that loaded, and null for those the browser could not load. */
  measured: Map<string, { width: number; height: number } | null>;
  status?: number;
  url: string;
}

/** Parses the value the render script returned. Throws a ZodError when it is not what the script returns. */
export const parseRendered = (act: ActResult): RenderedPage => {
  const { blocked, candidates, failed, measured, status, url } = z.parse(
    Rendered,
    act.result
  );
  return {
    ...(blocked !== null && blocked !== undefined && { blocked }),
    candidates,
    measured: new Map([
      ...failed.map((src) => [src, null] as const),
      ...measured.map(
        (size) =>
          [size.url, { height: size.height, width: size.width }] as const
      ),
    ]),
    url,
    ...(status !== null && status !== undefined && { status }),
  };
};
