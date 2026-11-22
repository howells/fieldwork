// precision@1 over the labelled corpus: saved pages, each read through the
// Kernel adapter over a fake fetch, scored on whether `bestImages` puts the
// labelled image first. The floor fails CI when ranking gets worse.
//
// The pages were rendered by Kernel's read and saved gzipped, without the
// scripts (other than JSON-LD), styles and SVG path data that the collector
// never reads. labels.json records where and when each page came from.

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { bestImages } from "../../src/image.js";
import { kernelReading } from "./kernel-reading.js";

/** precision@1 as measured when the floor was set (0.48 before the ranking rules); raise it as ranking improves. */
const FLOOR = 0.69;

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

const corpus = new URL("corpus/", import.meta.url);
const { pages } = Labels.parse(
  JSON.parse(readFileSync(new URL("labels.json", corpus), "utf-8"))
);

/** Each page's top pick, and whether it is the labelled image or one of its URLs. */
const picks = await Promise.all(
  pages.map(async (page) => {
    const html = gunzipSync(
      readFileSync(new URL(`pages/${page.file}`, corpus))
    ).toString("utf-8");
    const { web } = kernelReading(page.url, html);
    const { images } = await bestImages(web, page.url, { render: "never" });
    const [top] = images;
    return {
      file: page.file,
      hit:
        top !== undefined &&
        [top.url, ...top.variants].some((url) => page.best.includes(url)),
      top: top?.url,
    };
  })
);

const hits = picks.filter((pick) => pick.hit).length;
const precision = Math.round((hits / picks.length) * 1000) / 1000;

describe("the labelled corpus", () => {
  it(`puts the labelled image first on ${hits} of ${picks.length} pages: precision@1 ${precision}`, () => {
    const misses = picks
      .filter((pick) => !pick.hit)
      .map((pick) => `${pick.file}: ${pick.top ?? "no images"}`);
    expect(precision, misses.join("\n")).toBeGreaterThanOrEqual(FLOOR);
  });
});
