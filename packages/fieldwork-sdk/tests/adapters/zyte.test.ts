import { afterEach, describe, expect, it, vi } from "vitest";

import { zyte } from "../../src/adapters/zyte.js";
import { fieldwork } from "../../src/index.js";
import { toolsFor } from "../../src/tools.js";
import { fakeFetch, nth } from "../helpers.js";

const URL_PRODUCT = "https://shop.test/coats/navy";
const image = { url: "https://shop.test/navy.jpg" };
const other = { url: "https://shop.test/back.jpg" };

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  const web = fieldwork({
    adapter: zyte({ apiKey: "test-key", fetch, retries: 0 }),
  });

  return { calls, web };
};

describe("Zyte", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires a key and reads it from ZYTE_API_KEY", async () => {
    vi.stubEnv("ZYTE_API_KEY", undefined);

    expect(() => zyte()).toThrow(/ZYTE_API_KEY/u);

    vi.stubEnv("ZYTE_API_KEY", "test-key");
    const { calls, fetch } = fakeFetch({ body: { product: { name: "Coat" } } });
    const web = fieldwork({ adapter: zyte({ fetch }) });

    await web.product(URL_PRODUCT);

    expect(nth(calls, 0).headers.authorization).toBe(
      `Basic ${btoa("test-key:")}`
    );
  });

  it("extracts the requested product once and keeps each variant's facts separate", async () => {
    const properties = [
      { name: "Length", value: "> 100 cm" },
      { name: "Material", value: "Wool" },
      { name: "Material", value: "Cotton lining" },
    ];

    const alternate = "https://shop.test/coats/red";

    const body = {
      product: {
        additionalProperties: properties,
        availability: "InStock",
        brand: { name: "West" },
        color: "Navy",
        currency: "GBP",
        description: "A long coat",
        gtin: [{ type: "gtin13", value: "0012345678901" }],
        images: [other, image, other],
        mainImage: image,
        material: "Wool",
        metadata: { probability: 0.97 },
        mpn: "C42",
        name: "Coat",
        price: "99.00",
        regularPrice: "150.00",
        size: "S",
        sku: "N-001",
        style: "Long",
        url: URL_PRODUCT,
        variants: [
          { color: "Navy", url: URL_PRODUCT },
          { url: alternate },
          {
            additionalProperties: [{ name: "Length", value: "92 cm" }],
            availability: "OutOfStock",
            color: "Red",
            currency: "EUR",
            mainImage: other,
            price: "0.00",
            size: "M",
            sku: "R-002",
            url: alternate,
          },
          { price: "111.00", size: "L" },
        ],
      },
      statusCode: 200,
      url: URL_PRODUCT,
    };

    const { calls, web } = client({
      body,
      headers: { "request-id": "request-1" },
    });

    const product = await web.product(URL_PRODUCT, { timeout: 1234 });

    expect(calls).toHaveLength(1);

    const call = nth(calls, 0);

    expect(call.method).toBe("POST");
    expect(call.url.href).toBe("https://api.zyte.com/v1/extract");
    expect(call.body).toStrictEqual({
      product: true,
      productOptions: { extractFrom: "httpResponseBody" },
      url: URL_PRODUCT,
    });

    expect(product).toStrictEqual({
      availability: "InStock",
      brand: "West",
      description: "A long coat",
      gtin: "0012345678901",
      images: [image, other],
      inStock: true,
      material: "Wool",
      meta: { requestId: "request-1" },
      mpn: "C42",
      originalPrice: { amount: "150.00", currency: "GBP" },
      price: { amount: "99.00", currency: "GBP" },
      properties,
      raw: body,
      sku: "N-001",
      title: "Coat",
      url: URL_PRODUCT,
      values: { color: "Navy", size: "S", style: "Long" },
      variants: [
        { url: URL_PRODUCT, values: { color: "Navy" } },
        { url: alternate },
        {
          availability: "OutOfStock",
          images: [other],
          inStock: false,
          price: { amount: "0.00", currency: "EUR" },
          properties: [{ name: "Length", value: "92 cm" }],
          sku: "R-002",
          url: alternate,
          values: { color: "Red", size: "M" },
        },
        { price: { amount: "111.00" }, values: { size: "L" } },
      ],
    });
  });

  it("offers only read_product, without Firecrawl's cache controls or raw response", async () => {
    const product = {
      additionalProperties: [
        { name: "Fit", value: "Long" },
        { name: "Missing" },
      ],
      availability: "PreOrder",
      images: [{ url: "not a link" }],
      metadata: { probability: 0.5 },
      sku: "00007",
      variants: [
        null,
        {},
        { unsupported: true },
        { url: "file:///etc/example" },
      ],
    };

    const { web, calls } = client({ body: { product } });
    const tools = toolsFor(web);

    expect(tools.map((tool) => tool.name)).toStrictEqual(["read_product"]);

    const tool = nth(tools, 0);

    expect(tool.inputSchema.properties).not.toHaveProperty("maxAge");
    await expect(
      tool.execute({ maxAge: 0, url: URL_PRODUCT })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
    await expect(tool.execute({ url: URL_PRODUCT })).resolves.toStrictEqual({
      availability: "PreOrder",
      properties: [{ name: "Fit", value: "Long" }],
      sku: "00007",
      url: URL_PRODUCT,
      variants: [],
    });
  });

  it("rejects unsafe URLs and unsupported options before contacting Zyte", async () => {
    const { calls, web } = client();

    await expect(web.product("file:///tmp/page")).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      // @ts-expect-error Only Firecrawl can set a cache age.
      web.product(URL_PRODUCT, { maxAge: 10 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(web.supports("read")).toBe(false);
    expect(web.supports("extract")).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it.each([
    { product: { metadata: { probability: 0.49 }, name: "Search results" } },
    { product: { url: URL_PRODUCT } },
    { product: {} },
    { statusCode: 200 },
    { product: { name: "Gone" }, statusCode: 410 },
    { product: { name: "Missing" }, statusCode: 404 },
  ])("reports NotFound for a non-product or missing page: %j", async (body) => {
    const { web } = client({ body });

    await expect(web.product(URL_PRODUCT)).rejects.toMatchObject({
      code: "NotFound",
      provider: "zyte",
    });
  });

  it("distinguishes a blocked target from rejected API credentials", async () => {
    const { web } = client(
      { body: { product: { name: "Access denied" }, statusCode: 403 } },
      { body: { detail: "Missing credentials" }, status: 401 }
    );

    await expect(web.product(URL_PRODUCT)).rejects.toMatchObject({
      code: "ProviderError",
      status: 403,
    });
    await expect(web.product(URL_PRODUCT)).rejects.toMatchObject({
      code: "Unauthorized",
      status: 401,
    });
  });
});
