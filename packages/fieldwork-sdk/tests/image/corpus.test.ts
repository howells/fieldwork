// precision@1 over the labelled corpus, on both paths, scored on whether
// `bestImages` puts the labelled image first. The floors fail CI when ranking
// gets worse.
//
// The cheap path reads saved pages through the Kernel adapter over a fake
// fetch. The pages were rendered by Kernel's read and saved gzipped, without
// the scripts (other than JSON-LD), styles and SVG path data that the
// collector never reads. labels.json records where and when each came from.
//
// The render path answers the render script with what it returned in Kernel's
// browser for the same pages, saved gzipped in renders/. renders.json records
// where and when they came from, the pages dropped because they timed out
// or blocked the browser, and the pages that failed in the browser and were
// rendered again with other sites' scripts blocked: for those, the first
// render answers that the page stopped responding. "auto" reads the saved page, then answers with the
// saved render when the read is not conclusive.

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { bestImages } from "../../src/image.js";
import type { BestImage } from "../../src/image.js";
import { kernelReading, kernelRendering } from "./kernel-reading.js";

/** The cheap path's precision@1 when its floor was set, over 120 pages with the interior studio and material pages (0.658 before the rules that followed them); raise it as ranking improves. */
const CHEAP_FLOOR = 0.725;

/** The render path's precision@1 when its floor was set, over 116 rendered pages, 16 of them rendered again with other sites' scripts blocked (0.86 over the 100 that rendered first time); raise it as ranking improves. */
const RENDER_FLOOR = 0.845;

/** `render: "auto"`'s precision@1 on the rendered pages when its floor was set, over 116 pages (0.81 over the 100 that rendered first time); raise it as ranking improves. */
const AUTO_FLOOR = 0.802;

const Labels = z.object({
  pages: z.array(
    z.object({
      /** Every URL on the page of its best image: the image at each size it is named. */
      best: z.array(z.string()).min(1),
      collected: z.string(),
      file: z.string(),
      kind: z.enum(["shop", "news", "blog", "portfolio"]),
      /** Why `best` is the page's best image. */
      note: z.string(),
      url: z.string(),
    })
  ),
});

const Renders = z.object({
  collected: z.string(),
  /** Pages with no render, by file, with the reason. */
  dropped: z.record(z.string(), z.string()),
  /** Pages whose saved render is the second, with other sites' scripts blocked, by file, with why. */
  renderedAgain: z.record(z.string(), z.string()),
});

/** What the render script returned in Kernel's browser, as saved. */
const Render = z.object({
  candidates: z.array(z.unknown()),
  measured: z.array(
    z.object({ height: z.number(), url: z.string(), width: z.number() })
  ),
  status: z.number(),
  url: z.string(),
});

const corpus = new URL("corpus/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, corpus));
const { pages } = Labels.parse(JSON.parse(read("labels.json").toString()));
const renders = Renders.parse(JSON.parse(read("renders.json").toString()));

type Page = (typeof pages)[number];

/** Whether the top pick is the labelled image, at any of its URLs. */
const pick = (page: Page, images: BestImage[]) => {
  const [top] = images;
  return {
    file: page.file,
    hit:
      top !== undefined &&
      [top.url, ...top.variants].some((url) => page.best.includes(url)),
    top: top?.url,
  };
};

const cheap = await Promise.all(
  pages.map(async (page) => {
    const html = gunzipSync(read(`pages/${page.file}`)).toString("utf-8");
    const { web } = kernelReading(page.url, html);
    const { images } = await bestImages(web, page.url, { render: "never" });
    return pick(page, images);
  })
);

const renderFile = (page: Page) =>
  `renders/${page.file.replace(/\.html\.gz$/u, ".json.gz")}`;

/** The renders the fake Kernel answers for `page`: its saved render, after a page that stopped responding when it was rendered again. */
const rendersOf = (page: Page) => {
  const result = Render.parse(
    JSON.parse(gunzipSync(read(renderFile(page))).toString("utf-8"))
  );
  return renders.renderedAgain[page.file] === undefined
    ? [result]
    : [{ error: "Error: the page stopped responding" }, result];
};

const rendered = pages.filter(
  (page) => renders.dropped[page.file] === undefined
);

const render = await Promise.all(
  rendered.map(async (page) => {
    const { web } = kernelRendering({ rendered: rendersOf(page) });
    const { images } = await bestImages(web, page.url, { render: "always" });
    return pick(page, images);
  })
);

/** "auto" on the same pages: the saved read first, then the saved render when the read is not conclusive. */
const auto = await Promise.all(
  rendered.map(async (page) => {
    const html = gunzipSync(read(`pages/${page.file}`)).toString("utf-8");
    const { web } = kernelRendering({
      read: { html, url: page.url },
      rendered: rendersOf(page),
    });
    const { images } = await bestImages(web, page.url, { render: "auto" });
    return pick(page, images);
  })
);

const precision = (picks: { hit: boolean }[]) =>
  Math.round((picks.filter((p) => p.hit).length / picks.length) * 1000) / 1000;

const misses = (picks: ReturnType<typeof pick>[]) =>
  picks
    .filter((p) => !p.hit)
    .map((p) => `${p.file}: ${p.top ?? "no images"}`)
    .join("\n");

const renderedFiles = new Set(rendered.map((page) => page.file));
const cheapOnRendered = cheap.filter((p) => renderedFiles.has(p.file));

describe("the labelled corpus", () => {
  it(`cheap path puts the labelled image first on ${cheap.filter((p) => p.hit).length} of ${cheap.length} pages: precision@1 ${precision(cheap)}`, () => {
    expect(precision(cheap), misses(cheap)).toBeGreaterThanOrEqual(CHEAP_FLOOR);
  });

  it(`render path puts the labelled image first on ${render.filter((p) => p.hit).length} of ${render.length} rendered pages: precision@1 ${precision(render)}, cheap ${precision(cheapOnRendered)} on the same pages`, () => {
    expect(precision(render), misses(render)).toBeGreaterThanOrEqual(
      RENDER_FLOOR
    );
  });

  it(`render: "auto" puts the labelled image first on ${auto.filter((p) => p.hit).length} of ${auto.length} rendered pages: precision@1 ${precision(auto)}`, () => {
    expect(precision(auto), misses(auto)).toBeGreaterThanOrEqual(AUTO_FLOOR);
  });

  it("render path does at least as well as the cheap path on the same pages", () => {
    expect(precision(render)).toBeGreaterThanOrEqual(
      precision(cheapOnRendered)
    );
  });
});
