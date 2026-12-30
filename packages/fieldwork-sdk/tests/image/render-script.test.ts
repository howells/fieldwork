// The render script as Kernel runs it: its source, from the build, in a
// sandbox whose only names are Playwright's `page` and a stub browser page
// over a domino document. It proves the script, with the collector, resolver
// and `shownCandidate` serialised into it, runs with nothing else in scope.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

import { createDocument } from "@mixmark-io/domino";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type * as Kernel from "../../src/adapters/kernel.js";
import type * as Image from "../../src/image.js";
import { nodeList } from "../../src/image/collect/markup.js";
import type * as Index from "../../src/index.js";

const dist = (name: string) =>
  fileURLToPath(new URL(`../../dist/${name}.js`, import.meta.url));

/** A page whose lead image comes from a Shopify URL whose original does not load, beside a logo in the header, with a sharing image it does not show. */
const PAGE = `<!doctype html><html><head><title>Shirt</title>
<meta property="og:image" content="https://shop.test/img/share.jpg"></head><body>
<header><img src="/logo.png" width="120" height="40" alt="Shop"></header>
<main>
  <img id="lead" src="https://cdn.shopify.com/s/files/1/shirt_800x.jpg" alt="Shirt">
  <img src="https://shop.test/img/detail.jpg" alt="Detail">
</main></body></html>`;

/** The browser globals the script uses, as a stub: images in `loads` load at that size, any other fails; #lead is the largest contentful paint and the largest box. */
const BROWSER = `
class Image {
  set src(url) {
    const size = loads[url];
    setTimeout(() => {
      if (size === undefined) return this.onerror();
      [this.naturalWidth, this.naturalHeight] = size;
      this.onload();
    }, 1);
  }
}
class PerformanceObserver {
  constructor(report) { this.report = report; this.disconnected = false; }
  observe() {
    observing(this);
    this.report({ getEntries: () => [{ element: document.querySelector("#lead") }] });
  }
  disconnect() { this.disconnected = true; }
}
for (const element of document.querySelectorAll("*")) {
  const lead = element.id === "lead";
  element.getBoundingClientRect = () => ({ height: lead ? 500 : 30, top: 10, width: lead ? 400 : 40 });
}
`;

const Execute = z.object({ code: z.string() });

/** A request the stub page makes once it loads, which the script's route, when it set one, decides. */
interface StubRequest {
  resourceType: string;
  url: string;
}

/** What the script's route did with a request. */
interface RouteDecision {
  action: "abort" | "continue";
  url: string;
}

/** A Playwright route, as the stub hands one to the script's handler. */
interface StubRoute {
  abort: () => void;
  continue: () => void;
  request: () => { resourceType: () => string; url: () => string };
}

/** The LCP observer as the stub browser makes it. */
interface StubObserver {
  disconnected: boolean;
}

/** How the stub page behaves. Its clock runs a thousand times fast while it hangs. */
interface Stub {
  /** The page never answers a script. */
  hangs?: boolean;
  /** The page never answers a script that does not block other sites' scripts. */
  hangsUntilBlocking?: boolean;
  /** Where the page lands after its redirects. */
  redirectTo?: string;
  /** Requests the page makes once it loads. */
  requests?: readonly StubRequest[];
  /** Filled with what the script's route did with each request. */
  decisions?: RouteDecision[];
  /** Images the page has already loaded, by URL, at their natural width and height. */
  loaded?: Readonly<Record<string, readonly [number, number]>>;
  /** Filled, at each scroll, with whether the LCP observer had been disconnected. */
  observerDisconnectedAtScroll?: boolean[];
}

/** What `handler` does with `request`. */
const decide = (
  handler: (route: StubRoute) => void,
  request: StubRequest
): RouteDecision => {
  let action: RouteDecision["action"] = "continue";
  handler({
    abort: () => {
      action = "abort";
    },
    continue: () => {
      action = "continue";
    },
    request: () => ({
      resourceType: () => request.resourceType,
      url: () => request.url,
    }),
  });

  return { action, url: request.url };
};

/** Marks the page's img elements in `loaded` as complete, at their natural sizes. */
const markLoaded = (
  document: ReturnType<typeof createDocument>,
  loaded: Readonly<Record<string, readonly [number, number]>>
) => {
  for (const image of nodeList(document.querySelectorAll("img"))) {
    const src = image.getAttribute("src") ?? "";
    const size = loaded[src];

    if (size !== undefined) {
      Object.assign(image, {
        complete: true,
        currentSrc: src,
        naturalHeight: size[1],
        naturalWidth: size[0],
      });
    }
  }
};

/** Runs `code` as the body of an async function, with `page` and the stub browser in scope. */
const runInStubPage = async (
  code: string,
  html: string,
  stub: Stub
): Promise<object> => {
  const hangs =
    stub.hangs === true ||
    (stub.hangsUntilBlocking === true && !code.includes("page.route"));

  const document = createDocument(html);
  Object.assign(document.querySelector("html") ?? {}, { scrollHeight: 2000 });
  markLoaded(document, stub.loaded ?? {});
  let currentUrl = "about:blank";
  let lcpObserver: StubObserver | undefined;
  const routes: ((route: StubRoute) => void)[] = [];

  const page = {
    evaluate: async <A>(run: (arg: A) => Promise<object> | object, arg: A) => {
      if (hangs) {
        // A promise nothing resolves: the page never answers.
        return await Promise.withResolvers<object>().promise;
      }

      return await run(arg);
    },
    goto: async (target: string) => {
      currentUrl = stub.redirectTo ?? target;
      stub.decisions?.push(
        ...(stub.requests ?? []).flatMap((request) =>
          routes.map((handler) => decide(handler, request))
        )
      );

      return await Promise.resolve({ status: () => 200 });
    },
    route: async (_pattern: string, handler: (route: StubRoute) => void) => {
      routes.push(handler);
      await Promise.resolve();
    },
    url: () => currentUrl,
    waitForLoadState: async () => {
      await Promise.resolve();
    },
  };

  const sandbox = createContext({
    URL,
    clearTimeout,
    document,
    innerHeight: 800,
    loads: {
      "https://cdn.shopify.com/s/files/1/shirt_800x.jpg": [800, 1000],
      "https://shop.test/img/detail.jpg": [400, 300],
      "https://shop.test/img/share.jpg": [1200, 630],
      ...Object.fromEntries(
        Array.from({ length: 13 }, (_, n) => [
          `https://shop.test/img/related-${n}.jpg`,
          [3000, 3000],
        ])
      ),
    },
    location: { href: stub.redirectTo ?? "https://shop.test/products/shirt" },
    observing: (observer: StubObserver) => {
      lcpObserver = observer;
    },
    page,
    scrollTo: () => {
      stub.observerDisconnectedAtScroll?.push(
        lcpObserver?.disconnected === true
      );

      return 0;
    },
    scrollY: 0,
    setTimeout: hangs
      ? (run: () => void, ms: number) => setTimeout(run, ms / 1000)
      : setTimeout,
    window: {},
  });

  runInContext(BROWSER, sandbox);

  return z
    .object({})
    .loose()
    .parse(await runInContext(`(async () => {${code}\n})()`, sandbox));
};

/** Kernel over a fetch that runs each script in the stub page over `html`. */
const kernelRunningScripts =
  (html: string, stub: Stub): typeof fetch =>
  async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);

    if (url.pathname.endsWith("/playwright/execute")) {
      const { code } = Execute.parse(JSON.parse(z.string().parse(init.body)));

      try {
        return Response.json({
          result: await runInStubPage(code, html, stub),
          success: true,
        });
      } catch (error) {
        return Response.json({ error: String(error), success: false });
      }
    }

    if (init.method === "DELETE") {
      return new Response("");
    }

    return Response.json(
      init.method === "POST"
        ? { cdp_ws_url: "wss://cdp.test", session_id: "s1" }
        : { usage: { uptime_ms: 9000 }, usage_status: "ready" }
    );
  };

/** The built `bestImages`, rendering `html` at `url` in the stub page. */
const renderInStub = async (
  html: string,
  stub: Stub = {},
  url = "https://shop.test/products/shirt"
) => {
  if (!existsSync(dist("image"))) {
    throw new Error("dist/image.js is missing; run `pnpm build` first");
  }

  const { bestImages }: typeof Image = await import(dist("image"));
  const { kernel }: typeof Kernel = await import(dist("kernel"));
  const { fieldwork }: typeof Index = await import(dist("index"));

  const web = fieldwork({
    adapter: kernel({
      apiKey: "k",
      fetch: kernelRunningScripts(html, stub),
      retries: 0,
    }),
  });

  return await bestImages(web, url, { render: "always" });
};

describe("the render script", () => {
  it("collects, lays out and measures the page's images with nothing in scope but the page", async () => {
    const { images } = await renderInStub(PAGE);

    // The logo sits in the header; the Shopify original failed, so the page's URL stands, measured.
    // The sharing image is not shown, but is measured all the same.
    expect(images.map(({ score: _score, ...image }) => image)).toStrictEqual([
      {
        height: 1000,
        measured: true,
        sources: ["img", "lcp"],
        url: "https://cdn.shopify.com/s/files/1/shirt_800x.jpg",
        variants: [],
        verified: true,
        width: 800,
      },
      {
        height: 630,
        measured: true,
        sources: ["og:image"],
        url: "https://shop.test/img/share.jpg",
        variants: [],
        verified: true,
        width: 1200,
      },
      {
        height: 300,
        measured: true,
        sources: ["img"],
        url: "https://shop.test/img/detail.jpg",
        variants: [],
        verified: true,
        width: 400,
      },
    ]);
  });

  it("measures the images that rank first, even past its cap on how many it measures", async () => {
    // Thirteen related images declare huge sizes but show as small boxes far down the page.
    const related = Array.from(
      { length: 13 },
      (_, n) =>
        `<img src="https://shop.test/img/related-${n}.jpg" width="3000" height="3000">`
    ).join("");

    const { images } = await renderInStub(
      PAGE.replace("</main>", `</main><section>${related}</section>`)
    );

    expect(
      images
        .slice(0, 2)
        .map(({ measured, url, width }) => ({ measured, url, width }))
    ).toStrictEqual([
      {
        measured: true,
        url: "https://cdn.shopify.com/s/files/1/shirt_800x.jpg",
        width: 800,
      },
      { measured: true, url: "https://shop.test/img/share.jpg", width: 1200 },
    ]);
  });

  it("disconnects the LCP observer before scrolling, and keeps the sizes of images the page already loaded", async () => {
    const observerDisconnectedAtScroll: boolean[] = [];

    const { images } = await renderInStub(PAGE, {
      loaded: { "https://shop.test/img/detail.jpg": [1400, 900] },
      observerDisconnectedAtScroll,
    });

    // Two steps down the 2000px page, then back to the top.
    expect(observerDisconnectedAtScroll).toStrictEqual([true, true, true]);
    expect(
      images.find((image) => image.url === "https://shop.test/img/detail.jpg")
    ).toMatchObject({ height: 900, measured: true, width: 1400 });
  });

  it("renders a page that stops responding again, blocking scripts from sites other than the one it redirected to", async () => {
    const decisions: RouteDecision[] = [];

    const { rendered } = await renderInStub(
      PAGE,
      {
        decisions,
        hangsUntilBlocking: true,
        redirectTo: "https://www.newbrand.co.uk/products/shirt",
        requests: [
          { resourceType: "script", url: "https://cdn.newbrand.co.uk/app.js" },
          { resourceType: "script", url: "https://tracker.ads.test/pixel.js" },
          { resourceType: "script", url: "blob:https://www.newbrand.co.uk/1" },
          { resourceType: "image", url: "https://cdn.other.test/hero.jpg" },
        ],
      },
      "https://old.brand.test/products/shirt"
    );

    expect(rendered).toBe(true);
    expect(decisions).toStrictEqual([
      { action: "continue", url: "https://cdn.newbrand.co.uk/app.js" },
      { action: "abort", url: "https://tracker.ads.test/pixel.js" },
      { action: "continue", url: "blob:https://www.newbrand.co.uk/1" },
      { action: "continue", url: "https://cdn.other.test/hero.jpg" },
    ]);
  });

  it("fails within its caps, not the whole script's limit, when the page stops answering scripts", async () => {
    await expect(renderInStub(PAGE, { hangs: true })).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("the page stopped responding"),
    });
  }, 2000);
});
