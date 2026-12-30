import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { browserbase } from "../../src/adapters/browserbase.js";
import { kernel } from "../../src/adapters/kernel.js";
import { fieldwork, router } from "../../src/index.js";
import { BEST_IMAGES_OUTPUT } from "../../src/tool-specs/outputs.js";
import { toolsFor } from "../../src/tools.js";
import { problem } from "../../src/tools/validate.js";
import { fakeFetch } from "../helpers.js";
import { kernelReading, kernelRendering } from "../image/kernel-reading.js";
import { undeclared } from "./fixtures.js";
import { toolNamed, webFor } from "./support.js";

const shop = readFileSync(
  new URL("../image/fixtures/shop.html", import.meta.url),
  "utf-8"
);

const URL_SHOP = "https://shop.test/products/linen-shirt";

const findImagesOn = (provider: string) =>
  toolsFor(webFor(provider, fakeFetch().fetch)).some(
    (tool) => tool.name === "find_images"
  );

describe("find_images", () => {
  it("is offered where the read returns a page's HTML and act renders it, and nowhere else", () => {
    expect(findImagesOn("kernel")).toBe(true);
    // Firecrawl reads and acts, but its read returns no raw HTML.
    expect(findImagesOn("firecrawl")).toBe(false);
    // Browserbase reads raw HTML but has no act.
    expect(findImagesOn("browserbase")).toBe(false);
    expect(findImagesOn("tavily")).toBe(false);
  });

  it("is offered by a router that reads with one provider and acts with another", () => {
    const { fetch } = fakeFetch();

    const web = fieldwork({
      adapter: router({
        act: kernel({ apiKey: "k", fetch, retries: 0 }),
        read: browserbase({
          apiKey: "k",
          fetch,
          projectId: "p",
          retries: 0,
        }),
      }),
    });

    expect(toolsFor(web).map((tool) => tool.name)).toContain("find_images");
  });

  it("is read-only and not destructive, and is offered without allowing act", () => {
    const { web } = kernelReading(URL_SHOP, shop);
    const tool = toolNamed(toolsFor(web), "find_images");

    expect(tool.annotations).toMatchObject({
      destructiveHint: false,
      readOnlyHint: true,
    });
    expect(tool.provider).toBe("kernel");
    expect(Object.keys(tool.inputSchema.properties ?? {})).toStrictEqual([
      "url",
      "limit",
      "render",
      "maxCharacters",
    ]);
    expect(tool.inputSchema.required).toStrictEqual(["url"]);
  });

  it("returns at most limit images, best first, without the provider's response", async () => {
    const { calls, web } = kernelReading(URL_SHOP, shop);
    const tool = toolNamed(toolsFor(web), "find_images");

    const result = await tool.execute({
      limit: 2,
      render: "never",
      url: URL_SHOP,
    });

    expect(result).toMatchObject({
      images: [
        {
          height: 2000,
          measured: false,
          url: "https://cdn.shop.test/files/linen-shirt_1600x.jpg",
          width: 1600,
        },
        { url: "https://cdn.shop.test/files/linen-shirt-card.jpg" },
      ],
      meta: { usage: { units: { uptime_ms: 4200 } } },
      rendered: false,
    });
    expect(result.images).toHaveLength(2);
    expect(result).not.toHaveProperty("raw");
    // One Kernel session that reads the page: render "never" makes no act.
    expect(calls).toHaveLength(4);
  });

  it("returns what its output schema declares, and nothing else", async () => {
    const { web } = kernelReading(URL_SHOP, shop);
    const tool = toolNamed(toolsFor(web), "find_images");

    const result = await tool.execute({ render: "never", url: URL_SHOP });

    expect(undeclared(BEST_IMAGES_OUTPUT, result, "find_images")).toStrictEqual(
      []
    );
    expect(problem(BEST_IMAGES_OUTPUT, result, "find_images")).toBeUndefined();
  });

  it("renders the page when render is always", async () => {
    const { calls, web } = kernelRendering({
      rendered: {
        candidates: [],
        measured: [],
        status: 200,
        url: URL_SHOP,
      },
    });

    const tool = toolNamed(toolsFor(web), "find_images");

    const result = await tool.execute({ render: "always", url: URL_SHOP });

    expect(result).toStrictEqual({
      images: [],
      meta: expect.anything(),
      rendered: true,
    });
    expect(calls).toHaveLength(4);
  });

  it("returns the read's images, and says the render failed, when an auto render fails", async () => {
    const { web } = kernelRendering({
      // An image with no size: "auto" renders.
      read: {
        html: '<html><body><img src="/shirt.jpg" alt="Shirt"></body></html>',
        url: URL_SHOP,
      },
      // It fails again with other sites' scripts blocked.
      rendered: [
        { error: "Error: the page stopped responding" },
        { error: "Error: the page stopped responding" },
      ],
    });

    const tool = toolNamed(toolsFor(web), "find_images");

    const result = await tool.execute({ url: URL_SHOP });

    expect(result).toMatchObject({
      images: [{ url: "https://shop.test/shirt.jpg" }],
      renderError: {
        code: "ProviderError",
        message: expect.stringContaining("the page stopped responding"),
      },
      rendered: false,
    });
    expect(undeclared(BEST_IMAGES_OUTPUT, result, "find_images")).toStrictEqual(
      []
    );
    expect(problem(BEST_IMAGES_OUTPUT, result, "find_images")).toBeUndefined();
  });

  it("refuses a render it does not know before sending anything", async () => {
    const { calls, web } = kernelReading(URL_SHOP, shop);
    const tool = toolNamed(toolsFor(web), "find_images");

    await expect(
      tool.execute({ render: "sometimes", url: URL_SHOP })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("passes the call's signal to the provider", async () => {
    const { calls, fetch } = fakeFetch();

    // As a real fetch does, refuse a request whose signal has aborted.
    const honouring: typeof fetch = async (input, init) => {
      if (init?.signal?.aborted === true) {
        throw init.signal.reason;
      }

      return await fetch(input, init);
    };

    const web = fieldwork({
      adapter: kernel({ apiKey: "k", fetch: honouring, retries: 0 }),
    });

    const tool = toolNamed(toolsFor(web), "find_images");

    await expect(
      tool.execute({ url: URL_SHOP }, { signal: AbortSignal.abort() })
    ).rejects.toMatchObject({ code: "Aborted" });
    expect(calls).toHaveLength(0);
  });
});
