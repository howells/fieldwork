import { describe, expect, it } from "vitest";

import { firecrawl } from "../../src/adapters/firecrawl.js";
import { Fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";
const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);
  return {
    calls,
    web: new Fieldwork({
      adapter: firecrawl({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const requests = (calls: { method: string; url: URL }[]) =>
  calls.map((call) => `${call.method} ${call.url.pathname}`);

describe("firecrawl extract", () => {
  it("asks for the json format and returns the values", async () => {
    const { web, calls } = client({
      body: {
        data: {
          json: { sku: "TLPRSRNAQU3X8" },
          metadata: { creditsUsed: 5, scrapeId: "sc2" },
          warning: "one field guessed",
        },
        success: true,
      },
    });
    const result = await web.extract<{ sku: string }>(url, {
      onlyMainContent: true,
      prompt: "the sku",
      schema,
    });
    expect(nth(calls, 0).body).toStrictEqual({
      formats: [{ prompt: "the sku", schema, type: "json" }],
      onlyMainContent: true,
      url,
    });
    expect(result.data).toStrictEqual({ sku: "TLPRSRNAQU3X8" });
    expect(result.meta).toStrictEqual({
      requestId: "sc2",
      usage: { credits: 5 },
      warnings: ["one field guessed"],
    });
  });

  it("throws when Firecrawl returns no values", async () => {
    const { web } = client({
      body: { data: { warning: "page too long" }, success: true },
    });
    await expect(web.extract(url, { schema })).rejects.toThrow(
      /no JSON.*page too long/u
    );
  });

  it("fails as NotFound, as read does, when the page answered 404 or 410", async () => {
    const gone = (statusCode: number) => ({
      body: {
        data: {
          json: { sku: "invented from the error page" },
          metadata: { statusCode, url },
        },
        success: true,
      },
    });
    const { web } = client(gone(404), gone(410));
    await expect(web.extract(url, { schema })).rejects.toMatchObject({
      code: "NotFound",
      message: `firecrawl could not read ${url}: the page returned 404`,
      provider: "firecrawl",
      status: 404,
    });
    await expect(web.extract(url, { schema })).rejects.toMatchObject({
      code: "NotFound",
      status: 410,
    });
  });
});

describe("firecrawl product", () => {
  it("reads product variants without a model", async () => {
    const { web, calls } = client({
      body: {
        data: {
          product: {
            brand: "TileBar",
            title: "Portmore",
            variants: [
              {
                availability: { inStock: true },
                price: { amount: "53.53", currency: "USD" },
                sku: "TLPRSRNAQU3X8",
                values: { color: "Aqua", size: "3x8" },
              },
            ],
          },
        },
        success: true,
      },
    });
    const product = await web.product(url);
    expect(nth(calls, 0).body).toMatchObject({ formats: ["product"] });
    expect(product.variants).toStrictEqual([
      {
        inStock: true,
        price: { amount: "53.53", currency: "USD" },
        sku: "TLPRSRNAQU3X8",
        values: { color: "Aqua", size: "3x8" },
      },
    ]);
  });

  it("keeps image captions, prices, sale price, availability and barcode", async () => {
    const { web } = client({
      body: {
        data: {
          metadata: { scrapeId: "sc3" },
          product: {
            title: "Headphones",
            url: "https://shop.test/headphones",
            variants: [
              {
                availability: { inStock: false, text: "Ships in 2-3 weeks" },
                gtin13: 5_012_345_678_900,
                id: "black",
                images: [
                  { alt: "Front", url: "https://shop.test/b1.jpg" },
                  { url: "https://shop.test/b2.jpg" },
                ],
                price: {
                  amount: 199.99,
                  currency: "USD",
                  formatted: "$199.99",
                },
                sale: {
                  originalPrice: { amount: 249.99, formatted: "$249.99" },
                },
                title: "Black",
              },
              {
                availability: { inStock: true },
                gtin: "00012345678905",
                id: "white",
                images: [
                  { alt: "Front", url: "https://shop.test/b1.jpg" },
                  { alt: "White", url: "https://shop.test/w1.jpg" },
                ],
              },
            ],
          },
          warning: "currency not stated",
        },
        success: true,
      },
    });
    const product = await web.product("https://shop.test/headphones");
    expect(product.variants[0]).toStrictEqual({
      availability: "Ships in 2-3 weeks",
      gtin: "5012345678900",
      id: "black",
      images: [
        { alt: "Front", url: "https://shop.test/b1.jpg" },
        { url: "https://shop.test/b2.jpg" },
      ],
      inStock: false,
      originalPrice: { amount: "249.99", formatted: "$249.99" },
      price: { amount: "199.99", currency: "USD", formatted: "$199.99" },
      title: "Black",
    });
    expect(nth(product.variants, 1).gtin).toBe("00012345678905");
    expect(product.images).toStrictEqual([
      { alt: "Front", url: "https://shop.test/b1.jpg" },
      { url: "https://shop.test/b2.jpg" },
      { alt: "White", url: "https://shop.test/w1.jpg" },
    ]);
    expect(product.meta).toStrictEqual({
      requestId: "sc3",
      warnings: ["currency not stated"],
    });
  });

  it("reports a page with no product, with Firecrawl's reason", async () => {
    const { web } = client({
      body: { data: { warning: "No product found on page" }, success: true },
    });
    await expect(web.product(url)).rejects.toMatchObject({
      code: "NotFound",
      message: expect.stringContaining("No product found on page"),
    });
  });

  it.each([false, "", 0, "none", []])(
    "reports a product of %j as NotFound",
    async (product) => {
      const { web } = client({ body: { data: { product }, success: true } });
      await expect(web.product(url)).rejects.toMatchObject({
        code: "NotFound",
      });
    }
  );
});

describe("firecrawl research", () => {
  it("starts an agent run with Firecrawl's names and returns its thread", async () => {
    const { web, calls } = client(
      { body: { id: "r1", success: true, threadId: "t1", threadTurn: 1 } },
      { body: { status: "processing", success: true } },
      {
        body: {
          creditsUsed: 120,
          data: { sku: "X" },
          status: "completed",
          success: true,
          threadId: "t1",
        },
      }
    );
    const run = await web.research<{ sku: string }>("find the sku", {
      continueFrom: "t0",
      country: "gb",
      effort: "low",
      interval: 1,
      maxCredits: 500,
      model: "spark-2",
      schema,
      strictConstrainToURLs: true,
      urls: [url],
    });
    expect(nth(calls, 0).url.pathname).toBe("/v2/agent");
    expect(nth(calls, 0).body).toStrictEqual({
      effort: "low",
      location: { country: "GB" },
      maxCredits: 500,
      model: "spark-2",
      prompt: "find the sku",
      schema,
      strictConstrainToURLs: true,
      threadId: "t0",
      urls: [url],
    });
    expect(run).toMatchObject({
      continuationId: "t1",
      id: "r1",
      meta: { requestId: "r1", usage: { credits: 120 } },
      output: { sku: "X" },
      sources: [],
      status: "completed",
    });
    expect(run.stopReason).toBeUndefined();
  });

  it("returns what a run found before its credit limit as partial", async () => {
    const { web } = client(
      { body: { id: "r2", success: true } },
      {
        body: {
          creditsUsed: 500,
          error: "Credit limit reached",
          message: "Two of five pages read",
          partial: { rows: [1, 2] },
          partialSchemaValid: false,
          status: "failed",
          stopReason: "credit_limit_reached",
          success: true,
          threadId: "t2",
        },
      }
    );
    const run = await web.research("rows", { interval: 1 });
    expect(run).toMatchObject({
      continuationId: "t2",
      id: "r2",
      meta: {
        usage: { credits: 500 },
        warnings: [
          "Two of five pages read",
          "the partial output does not match the schema",
        ],
      },
      output: { rows: [1, 2] },
      status: "partial",
      stopReason: "credit_limit_reached",
    });
  });

  it("throws JobFailed with the job id when a failed run has no output", async () => {
    const { web } = client(
      { body: { id: "r3", success: true } },
      { body: { error: "site blocked", status: "failed" } }
    );
    await expect(web.research("x", { interval: 1 })).rejects.toMatchObject({
      code: "JobFailed",
      jobId: "r3",
      message: expect.stringContaining("site blocked"),
    });
  });

  it("throws JobFailed with the job id when a completed run has no output", async () => {
    const { web } = client(
      { body: { id: "r5", success: true } },
      { body: { status: "completed", success: true } }
    );
    await expect(web.research("x", { interval: 1 })).rejects.toMatchObject({
      cause: { status: "completed", success: true },
      code: "JobFailed",
      jobId: "r5",
      message: expect.stringContaining("r5"),
    });
  });

  it("fails at once, with the job id, on a run status Firecrawl does not document", async () => {
    const { web, calls } = client(
      { body: { id: "r6", success: true } },
      { body: { status: "queued", success: true } }
    );
    await expect(web.research("x", { interval: 1 })).rejects.toMatchObject({
      code: "ProviderError",
      jobId: "r6",
      message: expect.stringContaining('"queued"'),
    });
    expect(calls).toHaveLength(2);
  });

  it("resumes a run by id without starting another", async () => {
    const { web, calls } = client({
      body: { data: { ok: true }, status: "completed" },
    });
    const run = await web.research("x", { resume: "r4" });
    expect(requests(calls)).toStrictEqual(["GET /v2/agent/r4"]);
    expect(run.output).toStrictEqual({ ok: true });
  });
});
