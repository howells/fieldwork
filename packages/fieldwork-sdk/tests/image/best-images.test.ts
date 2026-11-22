import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { brave } from "../../src/adapters/brave.js";
import { firecrawl } from "../../src/adapters/firecrawl.js";
import { kernel } from "../../src/adapters/kernel.js";
import { bestImages } from "../../src/image.js";
import { Fieldwork, FieldworkError } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf-8");

const created = { body: { cdp_ws_url: "wss://cdp.test", session_id: "s1" } };
// Kernel answers 204; the fake cannot build a 204 with a body, so an empty 200 stands in.
const deleted = { text: "" };
const billed = { body: { usage: { uptime_ms: 4200 }, usage_status: "ready" } };

/** A Fieldwork over Kernel whose read renders `html` at `url` with `status`. */
const kernelReading = (url: string, html: string, status = 200) => {
  const { calls, fetch } = fakeFetch(
    created,
    { body: { result: { html, status, title: "", url }, success: true } },
    deleted,
    billed
  );
  const web = new Fieldwork({
    adapter: kernel({ apiKey: "kernel-key", fetch, retries: 0 }),
  });
  return { calls, web };
};

describe("best images on a page", () => {
  it("returns a shop page's largest product image first, with its declared size", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const { web } = kernelReading(url, fixture("shop.html"));

    const result = await bestImages(web, url, { render: "never" });

    expect(nth(result.images, 0)).toMatchObject({
      height: 2000,
      measured: false,
      sources: ["img", "srcset"],
      url: "https://cdn.shop.test/files/linen-shirt_1600x.jpg",
      width: 1600,
    });
    expect(result.rendered).toBe(false);
  });

  it("sends every request to the provider: the module fetches nothing itself", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const { calls, web } = kernelReading(url, fixture("shop.html"));

    await bestImages(web, url, { render: "never" });

    expect(calls.map((call) => call.url.host)).toStrictEqual([
      "api.onkernel.com",
      "api.onkernel.com",
      "api.onkernel.com",
      "api.onkernel.com",
    ]);
    expect(nth(calls, 1).body).toMatchObject({
      code: expect.stringContaining(JSON.stringify(url)),
    });
  });

  it.each([
    {
      name: "a news article's lead photo, named by JSON-LD and its picture",
      page: "news.html",
      sources: ["json-ld", "img", "srcset", "picture"],
      top: "https://img.news.test/2026/11/cranes-2400.jpg",
      url: "https://news.test/2026/11/cranes",
    },
    {
      name: "a lazy-loaded blog photo at its widest data-srcset entry",
      page: "blog.html",
      sources: ["data-attribute", "noscript"],
      top: "https://media.blog.test/uploads/harris-beach-2048.jpg",
      url: "https://blog.test/hebrides",
    },
    {
      name: "a portfolio's hero background",
      page: "portfolio.html",
      sources: ["css-background"],
      top: "https://studio.test/work/kiln-house-hero.jpg",
      url: "https://studio.test/",
    },
  ])("finds $name", async ({ page, sources, top, url }) => {
    const { web } = kernelReading(url, fixture(page));

    const { images } = await bestImages(web, url, { render: "never" });

    expect(nth(images, 0).url).toBe(top);
    expect(nth(images, 0).sources).toStrictEqual(sources);
  });

  it("groups an image's srcset, lazy attributes, placeholder and noscript fallback into one entry", async () => {
    const url = "https://blog.test/hebrides";
    const { web } = kernelReading(url, fixture("blog.html"));

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images).toStrictEqual([
      {
        height: 1366,
        measured: false,
        score: 2048 * 1366,
        sources: ["data-attribute", "noscript"],
        url: "https://media.blog.test/uploads/harris-beach-2048.jpg",
        variants: ["https://media.blog.test/uploads/harris-beach-1024.jpg"],
        width: 2048,
      },
      {
        height: 600,
        measured: false,
        score: 900 * 600,
        sources: ["img", "data-attribute", "noscript"],
        url: "https://media.blog.test/uploads/standing-stones.jpg",
        variants: ["https://media.blog.test/uploads/placeholder.gif"],
        width: 900,
      },
    ]);
  });

  it("keeps the read's response in raw and its usage in meta", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const { web } = kernelReading(url, fixture("shop.html"));

    const result = await bestImages(web, url, { render: "never" });

    expect(result.meta).toStrictEqual({
      requestId: "s1",
      usage: { units: { uptime_ms: 4200 } },
    });
    expect(result.raw).toMatchObject({
      browser: { session_id: "s1" },
      execute: { success: true },
    });
  });

  it("returns at most limit images", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const { web } = kernelReading(url, fixture("shop.html"));

    const { images } = await bestImages(web, url, {
      limit: 2,
      render: "never",
    });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://cdn.shop.test/files/linen-shirt_1600x.jpg",
      "https://cdn.shop.test/files/linen-shirt-back_800x.jpg",
    ]);
  });

  it("refuses a limit that is not a positive whole number before reading", async () => {
    const { calls, web } = kernelReading("https://shop.test/", "");

    await expect(
      bestImages(web, "https://shop.test/", { limit: 0, render: "never" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("throws, with the read's usage, when the page answers with an error status", async () => {
    const url = "https://shop.test/blocked";
    const { web } = kernelReading(
      url,
      "<html><body><h1>Access denied</h1></body></html>",
      403
    );

    const call = bestImages(web, url, { render: "never" });

    await expect(call).rejects.toBeInstanceOf(FieldworkError);
    await expect(call).rejects.toMatchObject({
      code: "ProviderError",
      meta: { usage: { units: { uptime_ms: 4200 } } },
      provider: "kernel",
    });
  });

  it("throws rather than returning no images when the page is empty", async () => {
    const url = "https://shop.test/empty";
    const { web } = kernelReading(url, "  ");

    await expect(
      bestImages(web, url, { render: "never" })
    ).rejects.toMatchObject({ code: "ProviderError", provider: "kernel" });
  });

  it("returns no images, without throwing, for a page that has none", async () => {
    const url = "https://shop.test/about";
    const { web } = kernelReading(
      url,
      "<html><body><p>About us.</p></body></html>"
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images).toStrictEqual([]);
  });

  it("refuses at compile time a Fieldwork whose read cannot return raw HTML", () => {
    const searchOnly = new Fieldwork({ adapter: brave({ apiKey: "k" }) });
    const markdownOnly = new Fieldwork({ adapter: firecrawl({ apiKey: "k" }) });
    const call = () => {
      // @ts-expect-error Brave has no read.
      void bestImages(searchOnly, "https://shop.test/");
      // @ts-expect-error Firecrawl's read has no format "raw".
      void bestImages(markdownOnly, "https://shop.test/");
    };
    expect(call).toBeTypeOf("function");
  });
});
