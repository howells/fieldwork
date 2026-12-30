import { readFileSync } from "node:fs";

import { createDocument } from "@mixmark-io/domino";
import { describe, expect, it } from "vitest";

import { brave } from "../../src/adapters/brave.js";
import { browserbase } from "../../src/adapters/browserbase.js";
import { firecrawl } from "../../src/adapters/firecrawl.js";
import { kernel } from "../../src/adapters/kernel.js";
import { bestImages, collectImages, rankImages } from "../../src/image.js";
import { fieldwork, FieldworkError, router } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";
import { kernelReading } from "./kernel-reading.js";

/** A large img of `name`, larger than any content image in a test that uses it. */
const big = (name: string) =>
  `<img src="https://shop.test/img/${name}.jpg" width="1600" height="1600" alt="">`;

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf-8");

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

    expect(images.map(({ score: _score, ...image }) => image)).toStrictEqual([
      {
        height: 1366,
        measured: false,
        sources: ["data-attribute", "noscript"],
        url: "https://media.blog.test/uploads/harris-beach-2048.jpg",
        variants: ["https://media.blog.test/uploads/harris-beach-1024.jpg"],
        verified: true,
        width: 2048,
      },
      {
        height: 600,
        measured: false,
        sources: ["img", "data-attribute", "noscript"],
        url: "https://media.blog.test/uploads/standing-stones.jpg",
        variants: ["https://media.blog.test/uploads/placeholder.gif"],
        verified: true,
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
      read: { browser: { session_id: "s1" }, execute: { success: true } },
    });
    expect(result.raw).not.toHaveProperty("act");
  });

  it("returns at most limit images", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const { web } = kernelReading(url, fixture("shop.html"));

    const { images } = await bestImages(web, url, {
      limit: 2,
      render: "never",
    });

    // The og:image outranks the back view: an image named for sharing weighs more.
    expect(images.map((image) => image.url)).toStrictEqual([
      "https://cdn.shop.test/files/linen-shirt_1600x.jpg",
      "https://cdn.shop.test/files/linen-shirt-card.jpg",
    ]);
  });

  it("ranks a document the caller already has the same way, through collectImages and rankImages", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const html = fixture("shop.html");
    const { web } = kernelReading(url, html);

    const { images } = await bestImages(web, url, { render: "never" });

    expect(rankImages(collectImages(createDocument(html), url))).toStrictEqual(
      images
    );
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

  it("throws a FieldworkError, with the read's usage, for a page nested too deeply to look through", async () => {
    const url = "https://shop.test/deep";
    const depth = 20_000;

    const { web } = kernelReading(
      url,
      `<html><body><h1>${"<span>".repeat(depth)}x${"</span>".repeat(depth)}</h1></body></html>`
    );

    await expect(
      bestImages(web, url, { render: "never" })
    ).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("nested too deeply"),
      meta: { usage: { units: { uptime_ms: 4200 } } },
      name: "FieldworkError",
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

  it("leaves out SVG images and 1×1 tracking pixels", async () => {
    const url = "https://shop.test/journal";

    const { web } = kernelReading(
      url,
      `<html><body><main>
        <img src="/art/hero.svg" width="1600" height="900" alt="Pattern">
        <img src="/art/divider.SVG?v=2" width="1200" height="200">
        <img src="https://t.tracker.test/p.gif?id=1" width="1" height="1">
        <img src="/photos/kiln.jpg" width="800" height="600" alt="Kiln">
      </main></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://shop.test/photos/kiln.jpg",
    ]);
  });

  it.each([
    {
      cause: "a Cloudflare challenge",
      html: `<html><head><title>Just a moment...</title></head><body><div id="challenge-stage"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>`,
    },
    {
      cause: "a captcha",
      html: `<html><head><title>Are you a robot?</title></head><body><form id="challenge"><div class="g-recaptcha" data-sitekey="x"></div></form></body></html>`,
    },
    {
      cause: "an Access Denied page",
      html: `<html><head><title>Access Denied</title></head><body><h1>Access Denied</h1><p>You don't have permission to access this page.</p></body></html>`,
    },
    {
      cause: "a consent wall",
      html: `<html><head><title>Before you continue</title></head><body><div class="sp_veil"></div><p>We value your privacy.</p></body></html>`,
    },
  ])(
    "throws, naming the cause, when the page is $cause instead of the page",
    async ({ cause, html }) => {
      const url = "https://shop.test/products/linen-shirt";
      const { web } = kernelReading(url, html);

      await expect(
        bestImages(web, url, { render: "never" })
      ).rejects.toMatchObject({
        code: "ProviderError",
        message: expect.stringContaining(cause),
        provider: "kernel",
      });
    }
  );

  it("leaves out the site's header, navigation, footer and pop-up dialogs, including articles nested inside them, but keeps a hero also shown in main", async () => {
    const url = "https://shop.test/products/lamp";

    const { web } = kernelReading(
      url,
      `<html><body>
<header>${big("header")}<img src="https://shop.test/img/hero.jpg" width="400" height="400" alt="Hero"></header><nav>${big("nav")}</nav>
<dialog open>${big("newsletter")}<article>${big("dialog-article")}</article></dialog><div role="dialog">${big("promo")}</div>
<main><img src="https://shop.test/img/hero.jpg" width="1200" height="900" alt="Hero"><img src="https://shop.test/img/lamp.jpg" width="800" height="800" alt="Lamp">
<dialog>${big("lightbox")}</dialog></main>
<footer>${big("footer")}<article>${big("footer-article")}</article></footer></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://shop.test/img/lightbox.jpg",
      "https://shop.test/img/hero.jpg",
      "https://shop.test/img/lamp.jpg",
    ]);
  });

  it("prefers og:image:secure_url over http og:image even when dimensions come between them", async () => {
    const url = "https://shop.test/";

    const { web } = kernelReading(
      url,
      `<html><head>
<meta property="og:image" content="http://shop.test/img/hero.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:secure_url" content="https://shop.test/img/hero.jpg">
</head><body></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(nth(images, 0)).toMatchObject({
      height: 630,
      url: "https://shop.test/img/hero.jpg",
      width: 1200,
    });
  });

  it("lets a picture's source inherit its img's aspect ratio so a wider source beats a smaller fallback img", async () => {
    const url = "https://shop.test/story";

    const { web } = kernelReading(
      url,
      `<html><body><main><picture>
        <source type="image/webp" srcset="https://shop.test/hero-1600.webp 1600w">
        <img src="https://shop.test/hero-400.jpg" width="400" height="300" alt="Hero">
      </picture></main></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(nth(images, 0)).toMatchObject({
      height: 1200,
      url: "https://shop.test/hero-1600.webp",
      width: 1600,
    });
  });

  it("reads JSON-LD scripts with a charset parameter and every url() in a multi-layer inline background", async () => {
    const url = "https://shop.test/studio";

    const { web } = kernelReading(
      url,
      `<html><head>
        <script type="application/ld+json; charset=utf-8">{"@type":"Article","image":{"url":"https://shop.test/ld.jpg","width":1600,"height":1000}}</script>
      </head><body><main>
        <div style="background-image: url('/overlay.png'), url('/hero-bg.jpg')"></div>
      </main></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://shop.test/ld.jpg",
      "https://shop.test/overlay.png",
      "https://shop.test/hero-bg.jpg",
    ]);
  });

  it("refuses a non-http or invalid URL before opening a browser, even with render always", async () => {
    const { calls, web } = kernelReading("https://shop.test/", "");

    await expect(
      bestImages(web, "file:///etc/passwd", { render: "always" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      bestImages(web, "not a url", { render: "always" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("returns an image once when the page names it at http and https, and at sizes of one original", async () => {
    const url = "https://shop.test/";

    const { web } = kernelReading(
      url,
      `<html><head>
<meta property="og:image" content="http://shop.test/cdn/shop/files/logo.jpg">
<meta property="og:image:secure_url" content="https://shop.test/cdn/shop/files/logo.jpg">
<meta name="twitter:image" content="https://shop.test/cdn/shop/files/logo.jpg?crop=center&height=1200&width=1200">
</head><body><main><img src="https://shop.test/img/room.jpg" width="1600" height="1000" alt="A room"></main></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://shop.test/img/room.jpg",
      "https://shop.test/cdn/shop/files/logo.jpg",
    ]);
  });

  it("returns no images, without throwing, for a page whose only captcha guards a form", async () => {
    const url = "https://shop.test/contact";

    const { web } = kernelReading(
      url,
      `<html><head><title>Contact us</title></head><body><main><p>Write to us.</p><form><div class="g-recaptcha" data-sitekey="x"></div></form></main></body></html>`
    );

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images).toStrictEqual([]);
  });

  it("returns a page's images even when it shows a cookie banner", async () => {
    const url = "https://shop.test/products/linen-shirt";

    const html = fixture("shop.html").replace(
      "</body>",
      '<div id="onetrust-consent-sdk" class="sp_veil"></div></body>'
    );

    const { web } = kernelReading(url, html);

    const { images } = await bestImages(web, url, { render: "never" });

    expect(images.length).toBeGreaterThan(0);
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

  it("refuses, before any call, a router whose act does not run the page script", async () => {
    const url = "https://shop.test/products/linen-shirt";
    const { calls, fetch } = fakeFetch();

    const web = fieldwork({
      adapter: router({
        act: firecrawl({ apiKey: "f", fetch, retries: 0 }),
        read: kernel({ apiKey: "k", fetch, retries: 0 }),
      }),
    });

    const call = bestImages(web, url);

    await expect(call).rejects.toMatchObject({
      code: "Unsupported",
      message: expect.stringContaining("firecrawl"),
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses at compile time a Fieldwork that cannot read raw HTML and act", () => {
    const searchOnly = fieldwork({ adapter: brave({ apiKey: "k" }) });
    const markdownOnly = fieldwork({ adapter: firecrawl({ apiKey: "k" }) });
    const readOnly = fieldwork({ adapter: browserbase({ apiKey: "k" }) });

    const call = () => {
      // @ts-expect-error Browserbase reads raw HTML but has no act.
      void bestImages(readOnly, "https://shop.test/");
      // @ts-expect-error Brave has no read.
      void bestImages(searchOnly, "https://shop.test/");
      // @ts-expect-error Firecrawl's read has no format "raw".
      void bestImages(markdownOnly, "https://shop.test/");
    };

    expect(call).toBeTypeOf("function");
  });
});
