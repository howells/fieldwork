// What a render measures: originals that loaded, placeholders, the largest
// contentful paint, and images too small to be content.

import { describe, expect, it } from "vitest";

import { bestImages } from "../../src/image.js";
import { nth } from "../helpers.js";
import { kernelRendering, shown, URL_APP } from "./kernel-reading.js";

describe("what a render measures", () => {
  const PATTERNED = "https://cdn.shopify.com/s/files/1/shirt_800x.jpg";
  const ORIGINAL = "https://cdn.shopify.com/s/files/1/shirt.jpg";

  it("returns a CDN original that loaded, as verified and measured", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [shown(PATTERNED, 1, { height: 500, width: 400 })],
        measured: [
          { height: 3000, url: ORIGINAL, width: 2400 },
          { height: 1000, url: PATTERNED, width: 800 },
        ],
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(nth(images, 0)).toMatchObject({
      height: 3000,
      measured: true,
      url: ORIGINAL,
      variants: [PATTERNED],
      verified: true,
      width: 2400,
    });
  });

  it.each([
    {
      measured: [{ height: 1000, url: PATTERNED, width: 800 }],
      name: "did not load",
      size: { height: 1000, measured: true, width: 800 },
    },
    { measured: [], name: "was not tried", size: { measured: false } },
  ])(
    "replaces a CDN original that $name with the page's own URL",
    async ({ measured, size }) => {
      const { web } = kernelRendering({
        rendered: {
          candidates: [shown(PATTERNED, 1, { height: 500, width: 400 })],
          measured,
          url: URL_APP,
        },
      });

      const { images } = await bestImages(web, URL_APP, { render: "always" });

      expect(nth(images, 0)).toStrictEqual({
        ...size,
        score: expect.any(Number),
        sources: ["img"],
        url: PATTERNED,
        variants: [],
        verified: true,
      });
    }
  );

  it("keeps the page's own URL when the CDN original loads smaller than it, as a placeholder", async () => {
    // ABC News: its CDN answers an image URL without width and height with a 100×100 placeholder.
    const own =
      "https://cdn.abc.test/7ddb025a?impolicy=crop&cropW=1920&cropH=1080&width=862&height=485";

    const stripped =
      "https://cdn.abc.test/7ddb025a?impolicy=crop&cropW=1920&cropH=1080";

    const { web } = kernelRendering({
      rendered: {
        candidates: [shown(own, 1, { height: 405, lcp: true, width: 720 })],
        measured: [
          { height: 100, url: stripped, width: 100 },
          { height: 485, url: own, width: 862 },
        ],
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(nth(images, 0)).toMatchObject({
      height: 485,
      measured: true,
      url: own,
      verified: true,
      width: 862,
    });
  });

  it("puts the largest contentful paint ahead of a slightly larger image", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [
          shown("https://app.test/img/banner.jpg", 1, {
            height: 400,
            width: 1200,
          }),
          shown("https://app.test/img/lead.jpg", 2, {
            height: 500,
            lcp: true,
            width: 800,
          }),
        ],
        measured: [
          { height: 800, url: "https://app.test/img/banner.jpg", width: 2400 },
          { height: 1500, url: "https://app.test/img/lead.jpg", width: 1200 },
        ],
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://app.test/img/lead.jpg",
      "https://app.test/img/banner.jpg",
    ]);
    expect(images.map((image) => image.sources)).toStrictEqual([
      ["img", "lcp"],
      ["img"],
    ]);
  });

  it("applies the LCP boost even when an earlier non-LCP candidate of the same image comes first", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [
          shown("https://app.test/img/banner.jpg", 1, {
            height: 400,
            width: 1200,
          }),
          {
            context: { alt: "", chrome: false, figure: false },
            element: 2,
            source: "noscript",
            url: "https://app.test/img/lead.jpg",
          },
          shown("https://app.test/img/lead.jpg", 3, {
            height: 500,
            lcp: true,
            width: 800,
          }),
        ],
        measured: [
          { height: 800, url: "https://app.test/img/banner.jpg", width: 2400 },
          { height: 1500, url: "https://app.test/img/lead.jpg", width: 1200 },
        ],
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://app.test/img/lead.jpg",
      "https://app.test/img/banner.jpg",
    ]);
    expect(nth(images, 0).sources).toContain("lcp");
  });

  it("falls back to a working candidate in the same group when the preferred lazy URL failed to load", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [
          {
            ...shown("https://app.test/img/broken-lazy.jpg", 1, {
              height: 500,
              width: 800,
            }),
            source: "data-attribute",
          },
          shown("https://app.test/img/working.jpg", 1, {
            height: 500,
            width: 800,
          }),
        ],
        failed: ["https://app.test/img/broken-lazy.jpg"],
        measured: [
          {
            height: 1000,
            url: "https://app.test/img/working.jpg",
            width: 1600,
          },
        ],
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(nth(images, 0)).toMatchObject({
      height: 1000,
      measured: true,
      url: "https://app.test/img/working.jpg",
      width: 1600,
    });
  });

  it("leaves out icons and logos too small to be content once measured", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [
          shown("https://app.test/img/lead.jpg", 1, {
            height: 500,
            width: 800,
          }),
          shown("https://app.test/img/badge.png", 2, { height: 48, width: 48 }),
        ],
        measured: [
          { height: 1500, url: "https://app.test/img/lead.jpg", width: 1200 },
          { height: 96, url: "https://app.test/img/badge.png", width: 96 },
        ],
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://app.test/img/lead.jpg",
    ]);
  });
});
