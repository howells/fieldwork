import { describe, expect, it } from "vitest";
import { z } from "zod";

import { FieldworkError } from "../../src/errors.js";
import { bestImages } from "../../src/image.js";
import { nth } from "../helpers.js";
import { kernelRendering, shown, URL_APP } from "./kernel-reading.js";

describe("best images on a rendered page", () => {
  it("finds the images a client-rendered page loads with JavaScript, at their measured sizes", async () => {
    const { calls, web } = kernelRendering({
      rendered: {
        candidates: [
          shown("https://app.test/img/dunes.jpg", 1, {
            height: 600,
            lcp: true,
            width: 900,
          }),
          shown("https://app.test/img/cliffs.jpg", 2, {
            height: 200,
            width: 300,
          }),
        ],
        measured: [
          { height: 2000, url: "https://app.test/img/dunes.jpg", width: 3000 },
          { height: 800, url: "https://app.test/img/cliffs.jpg", width: 1200 },
        ],
        status: 200,
        url: URL_APP,
      },
    });

    const result = await bestImages(web, URL_APP, { render: "always" });

    expect(result.rendered).toBe(true);
    expect(
      result.images.map(({ score: _score, ...image }) => image)
    ).toStrictEqual([
      {
        height: 2000,
        measured: true,
        sources: ["img", "lcp"],
        url: "https://app.test/img/dunes.jpg",
        variants: [],
        verified: true,
        width: 3000,
      },
      {
        height: 800,
        measured: true,
        sources: ["img"],
        url: "https://app.test/img/cliffs.jpg",
        variants: [],
        verified: true,
        width: 1200,
      },
    ]);
    expect(nth(calls, 1).body).toMatchObject({
      code: expect.stringContaining(JSON.stringify(URL_APP)),
    });
  });
});

/** A read page whose content holds `images`, each an img's attributes. */
const page = (...images: string[]) =>
  `<html><body><main>${images.map((attributes) => `<img ${attributes}>`).join("")}</main></body></html>`;

/** A render that finds one measured image. */
const RENDER_ONE = {
  candidates: [
    shown("https://app.test/img/dunes.jpg", 1, { height: 600, width: 900 }),
  ],
  measured: [
    { height: 2000, url: "https://app.test/img/dunes.jpg", width: 3000 },
  ],
  status: 200,
  url: URL_APP,
};

describe("render: auto", () => {
  it("stays with the read when its top pick is sized and clearly ahead", async () => {
    const { calls, web } = kernelRendering({
      read: {
        html: page(
          'src="/big.jpg" width="1600" height="1200"',
          'src="/small.jpg" width="400" height="300"'
        ),
        url: URL_APP,
      },
      rendered: RENDER_ONE,
    });

    const result = await bestImages(web, URL_APP);

    expect(result.rendered).toBe(false);
    expect(nth(result.images, 0).url).toBe("https://app.test/big.jpg");
    expect(calls).toHaveLength(4);
  });

  it.each([
    { html: page(), name: "the read finds no images" },
    {
      html: page('src="/a.jpg" alt="Dunes"'),
      name: "the top pick has no size",
    },
    {
      html: page(
        'src="/a.jpg" width="800" height="600"',
        'src="/b.jpg" width="790" height="600"'
      ),
      name: "the top pick barely leads the next",
    },
  ])("renders when $name", async ({ html }) => {
    const { calls, web } = kernelRendering({
      read: { html, url: URL_APP },
      rendered: RENDER_ONE,
    });

    const result = await bestImages(web, URL_APP, { render: "auto" });

    expect(result.rendered).toBe(true);
    expect(nth(result.images, 0)).toMatchObject({
      measured: true,
      url: "https://app.test/img/dunes.jpg",
    });
    expect(calls).toHaveLength(8);
  });

  it("keeps both responses in raw and adds up their usage in meta", async () => {
    const { web } = kernelRendering({
      read: { html: page(), url: URL_APP },
      rendered: RENDER_ONE,
    });

    const result = await bestImages(web, URL_APP);

    expect(result.raw).toMatchObject({
      act: [{ execute: { result: { url: URL_APP } } }],
      read: { execute: { result: { url: URL_APP } } },
    });
    expect(result.meta).toStrictEqual({
      usage: { units: { uptime_ms: 8400 } },
    });
  });

  it("leaves out an image the page holds but does not show, such as a tracking pixel", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [
          shown("https://app.test/img/dunes.jpg", 1, {
            height: 600,
            width: 900,
          }),
          shown("https://bat.bing.test/action/0?ti=1&evt=pageLoad", 2, {
            height: 0,
            width: 0,
          }),
        ],
        failed: [],
        measured: [
          { height: 2000, url: "https://app.test/img/dunes.jpg", width: 3000 },
        ],
        status: 200,
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://app.test/img/dunes.jpg",
    ]);
  });

  it("leaves out an image the browser could not load, such as a sharing image that names a missing file", async () => {
    const { web } = kernelRendering({
      rendered: {
        candidates: [
          shown("https://app.test/img/dunes.jpg", 1, {
            height: 600,
            width: 900,
          }),
          {
            element: 2,
            source: "og:image",
            url: "https://app.test/missing.jpg",
          },
        ],
        failed: ["https://app.test/missing.jpg"],
        measured: [
          { height: 2000, url: "https://app.test/img/dunes.jpg", width: 3000 },
        ],
        status: 200,
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://app.test/img/dunes.jpg",
    ]);
  });

  it("keeps the page's own URL when only the CDN original failed to load", async () => {
    const own = "https://app.test/cdn/shop/files/dunes_large.jpg";
    const original = "https://app.test/cdn/shop/files/dunes.jpg";

    const { web } = kernelRendering({
      rendered: {
        candidates: [shown(own, 1, { height: 600, width: 900 })],
        failed: [original],
        measured: [{ height: 1200, url: own, width: 1800 }],
        status: 200,
        url: URL_APP,
      },
    });

    const { images } = await bestImages(web, URL_APP, { render: "always" });

    expect(images.map((image) => image.url)).toStrictEqual([own]);
  });

  it("renders a page that stopped responding again, with other sites' scripts blocked, and says so", async () => {
    const { calls, web } = kernelRendering({
      read: { html: page(), url: URL_APP },
      rendered: [{ error: "Error: the page stopped responding" }, RENDER_ONE],
    });

    const result = await bestImages(web, URL_APP);

    expect(result).toMatchObject({
      images: [{ url: "https://app.test/img/dunes.jpg" }],
      meta: {
        usage: { units: { uptime_ms: 12_600 } },
        warnings: [
          "the page failed in the browser, so it was rendered again with other sites' scripts blocked",
        ],
      },
      raw: { act: [{}, {}] },
      rendered: true,
    });
    // Only the second render blocks other sites' scripts.
    expect(
      [nth(calls, 5), nth(calls, 9)].map(({ body }) =>
        JSON.stringify(body).includes("page.route")
      )
    ).toStrictEqual([false, true]);
  });

  it("renders a page that crashed the browser's tab again", async () => {
    const { web } = kernelRendering({
      rendered: [
        {
          error:
            "page.evaluate: Target page, context or browser has been closed",
        },
        RENDER_ONE,
      ],
    });

    const result = await bestImages(web, URL_APP, { render: "always" });

    expect(result.rendered).toBe(true);
  });

  it("falls back to the read's images when the render fails twice, and says the render failed", async () => {
    const { web } = kernelRendering({
      read: { html: page('src="/a.jpg" alt="Dunes"'), url: URL_APP },
      rendered: [
        { error: "Error: the page stopped responding" },
        { error: "Error: the page stopped responding" },
      ],
    });

    const result = await bestImages(web, URL_APP);

    expect(result.rendered).toBe(false);
    expect(nth(result.images, 0).url).toBe("https://app.test/a.jpg");
    expect(result.renderError).toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("the page stopped responding"),
      provider: "kernel",
    });
    expect(result.meta).toStrictEqual({
      usage: { units: { uptime_ms: 12_600 } },
      warnings: [
        "the page failed in the browser, so it was rendered again with other sites' scripts blocked",
      ],
    });
    expect(result.raw).toMatchObject({
      act: [{ execute: { success: false } }, { execute: { success: false } }],
      read: { execute: { result: { url: URL_APP } } },
    });
  });

  it("throws, rather than falling back, when the render script returns something it never returns", async () => {
    const { web } = kernelRendering({
      read: { html: page('src="/a.jpg" alt="Dunes"'), url: URL_APP },
      rendered: { candidates: [{ element: "one" }], url: URL_APP },
    });

    await expect(bestImages(web, URL_APP)).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("returned something else"),
    });
  });

  it("throws, rather than falling back, when the render script itself breaks", async () => {
    const { web } = kernelRendering({
      read: { html: page('src="/a.jpg" alt="Dunes"'), url: URL_APP },
      rendered: { error: "ReferenceError: collectImages is not defined" },
    });

    await expect(bestImages(web, URL_APP)).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("ReferenceError"),
    });
  });

  it("falls back to the read's images when the page times out in the browser", async () => {
    const { web } = kernelRendering({
      read: { html: page('src="/a.jpg" alt="Dunes"'), url: URL_APP },
      rendered: [
        { error: "page.goto: Timeout 30000ms exceeded." },
        { error: "page.goto: Timeout 30000ms exceeded." },
      ],
    });

    const result = await bestImages(web, URL_APP);

    expect(result.rendered).toBe(false);
    expect(result.renderError?.message).toContain("Timeout 30000ms exceeded");
  });

  it("throws, with the usage of both calls, when the render fails and the read found no images", async () => {
    const { web } = kernelRendering({
      read: { html: page(), url: URL_APP },
      rendered: [
        { error: "Timeout 45000ms exceeded" },
        { error: "Timeout 45000ms exceeded" },
      ],
    });

    await expect(bestImages(web, URL_APP)).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("Timeout 45000ms exceeded"),
      meta: { usage: { units: { uptime_ms: 12_600 } } },
      provider: "kernel",
    });
  });
});

describe("render: never and always", () => {
  it("never renders, even when the read finds nothing", async () => {
    const { calls, web } = kernelRendering({
      read: { html: page(), url: URL_APP },
      rendered: RENDER_ONE,
    });

    const result = await bestImages(web, URL_APP, { render: "never" });

    expect(result).toMatchObject({ images: [], rendered: false });
    expect(calls).toHaveLength(4);
  });

  it("always renders, without reading, within bounded time caps", async () => {
    const { calls, web } = kernelRendering({ rendered: RENDER_ONE });

    const result = await bestImages(web, URL_APP, { render: "always" });

    expect(result.rendered).toBe(true);
    expect(result.raw).not.toHaveProperty("read");
    expect(result.meta).toStrictEqual({
      requestId: "s1",
      usage: { units: { uptime_ms: 4200 } },
    });
    expect(calls).toHaveLength(4);
    expect(nth(calls, 1).body).toMatchObject({
      code: expect.stringMatching(/"measure":5000.*"scroll":8000/u),
      timeout_sec: 90,
    });
  });

  it("starts on the page once its document has loaded, waiting for its load event only up to a cap", async () => {
    const { calls, web } = kernelRendering({ rendered: RENDER_ONE });

    await bestImages(web, URL_APP, { render: "always" });

    const { code } = z.object({ code: z.string() }).parse(nth(calls, 1).body);

    expect(code).toContain(
      'waitUntil: "domcontentloaded", timeout: caps.document'
    );
    expect(code).toMatch(
      /waitForLoadState\("load", \{ timeout: caps\.load \}\)\.catch/u
    );
  });

  it("throws, naming the cause, when the rendered page is a bot check with no images", async () => {
    const { web } = kernelRendering({
      rendered: {
        blocked: "a Cloudflare challenge",
        candidates: [],
        measured: [],
        url: URL_APP,
      },
    });

    await expect(
      bestImages(web, URL_APP, { render: "always" })
    ).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("Cloudflare challenge"),
      meta: { usage: { units: { uptime_ms: 4200 } } },
    });
  });

  it("throws, with the render's usage and status, when the rendered page answers an error status, and NotFound for 404 or 410", async () => {
    const forbidden = kernelRendering({
      rendered: { ...RENDER_ONE, status: 403 },
    });

    await expect(
      bestImages(forbidden.web, URL_APP, { render: "always" })
    ).rejects.toMatchObject({
      code: "ProviderError",
      meta: { usage: { units: { uptime_ms: 4200 } } },
      status: 403,
    });

    const missing = kernelRendering({
      rendered: { ...RENDER_ONE, status: 404 },
    });

    await expect(
      bestImages(missing.web, URL_APP, { render: "always" })
    ).rejects.toMatchObject({
      code: "NotFound",
      meta: { usage: { units: { uptime_ms: 4200 } } },
      status: 404,
    });
  });

  it("caps act's script timeout to the call's timeout", async () => {
    const { calls, web } = kernelRendering({ rendered: RENDER_ONE });

    await bestImages(web, URL_APP, { render: "always", timeout: 25_000 });

    expect(nth(calls, 1).body).toMatchObject({ timeout_sec: 25 });
  });

  it("keeps the read's and first render's usage on a thrown error when the second render throws", async () => {
    const { web } = kernelRendering({
      read: { html: page(), url: URL_APP },
      rendered: [{ error: "Error: the page stopped responding" }],
    });

    // The first render stops responding; Kernel refuses the second.
    let acts = 0;

    const wrapped = {
      ...web,
      act: async (code: string, options: { timeout: number }) => {
        acts += 1;

        if (acts === 1) {
          return await web.act(code, options);
        }

        throw new FieldworkError("RateLimited", "rate limited", {
          meta: { usage: { units: { uptime_ms: 1000 } } },
          provider: "kernel",
        });
      },
    };

    await expect(bestImages(wrapped, URL_APP)).rejects.toMatchObject({
      code: "RateLimited",
      meta: { usage: { units: { uptime_ms: 9400 } } },
    });
  });
});
