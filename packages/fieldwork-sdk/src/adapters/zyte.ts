// Zyte API's single-product extractor. Read the HTTP response in one call,
// without starting a browser or fetching any of the linked variants.
import * as z from "zod/mini";

import { defineAdapter } from "../adapter.js";
import { FieldworkError, invalidRequest } from "../errors.js";
import { createRawClient, requireKey } from "../http.js";
import type { JsonValue } from "../json.js";
import {
  arrayOf,
  looseObject,
  nonEmptyString,
  optionalNumber,
  optionalObject,
  optionalString,
  optionalWebUrl,
  webUrl,
} from "../parse.js";
import type { CallOptions, Product, ProductVariant } from "../types.js";
import {
  callSettings,
  checkReadUrl,
  compact,
  meta,
  presentPage,
} from "../util.js";

const provider = "zyte";

/** Settings for `zyte()`. */
export interface ZyteConfig {
  /** Defaults to ZYTE_API_KEY. */
  apiKey?: string;
  /** Defaults to https://api.zyte.com. */
  baseUrl?: string;
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Repeats of a request that can succeed on repeat. Defaults to 2. */
  retries?: number;
}

export interface ZyteOperations {
  /** Extract the selected product and any variants listed on its page. */
  product: (url: string, options?: CallOptions) => Promise<Product>;
}

const details = {
  additionalProperties: arrayOf(
    z.object({ name: nonEmptyString, value: nonEmptyString })
  ),
  availability: optionalString,
  color: optionalString,
  currency: optionalString,
  gtin: arrayOf(z.object({ value: nonEmptyString })),
  images: arrayOf(z.object({ url: webUrl })),
  mainImage: looseObject({ url: optionalWebUrl }),
  mpn: optionalString,
  name: optionalString,
  price: optionalString,
  regularPrice: optionalString,
  size: optionalString,
  sku: optionalString,
  style: optionalString,
  url: optionalWebUrl,
};

const Variant = z.object(details);

const Reply = looseObject({
  product: optionalObject({
    ...details,
    brand: looseObject({ name: optionalString }),
    description: optionalString,
    material: optionalString,
    metadata: looseObject({ probability: optionalNumber }),
    variants: arrayOf(Variant),
  }),
  statusCode: optionalNumber,
  url: optionalWebUrl,
});

const inStock = (availability?: string) => {
  if (availability === "InStock") {
    return true;
  }

  return availability === "OutOfStock" ? false : undefined;
};

// A missing variant field can mean it matches the selected product or that
// Zyte couldn't extract it. Read each row independently, even its currency.
const productDetails = (item: z.output<typeof Variant>): ProductVariant => {
  const { availability, color, currency, size, style } = item;

  const values = Object.fromEntries(
    Object.entries({ color, size, style }).filter(
      (pair): pair is [string, string] => pair[1] !== undefined
    )
  );

  const urls = new Set([
    item.mainImage.url,
    ...item.images.map((image) => image.url),
  ]);

  const photos = [...urls].flatMap((url) =>
    url === undefined ? [] : [{ url }]
  );

  return compact({
    availability,
    gtin: item.gtin[0]?.value,
    images: photos.length > 0 ? photos : undefined,
    inStock: inStock(availability),
    mpn: item.mpn,
    originalPrice:
      item.regularPrice === undefined
        ? undefined
        : compact({ amount: item.regularPrice, currency }),
    price:
      item.price === undefined
        ? undefined
        : compact({ amount: item.price, currency }),
    properties:
      item.additionalProperties.length > 0
        ? item.additionalProperties
        : undefined,
    sku: item.sku,
    title: item.name,
    url: item.url,
    values: Object.keys(values).length > 0 ? values : undefined,
  });
};

const toProduct = (
  response: JsonValue | undefined,
  url: string,
  requestId?: string
): Product => {
  const reply = z.parse(Reply, response);
  const { product, statusCode } = reply;
  const page = reply.url ?? url;
  const info = meta({ requestId });

  presentPage(provider, { raw: response, statusCode, url: page });

  if (statusCode !== undefined && (statusCode < 200 || statusCode >= 300)) {
    throw new FieldworkError(
      "ProviderError",
      `zyte could not read ${page}: the page returned ${statusCode}`,
      {
        cause: response,
        meta: info,
        provider,
        status: statusCode,
      }
    );
  }

  const noProduct = () =>
    new FieldworkError("NotFound", `zyte found no product on ${page}`, {
      cause: response,
      meta: info,
      provider,
    });

  // Zyte also returns predictions for non-product pages. Its API reference
  // recommends 0.5 as the cutoff for single-item extraction.
  if (
    product === undefined ||
    (product.metadata.probability !== undefined &&
      product.metadata.probability < 0.5)
  ) {
    throw noProduct();
  }

  const selected = compact({
    ...productDetails(product),
    brand: product.brand.name,
    description: product.description,
    material: product.material,
  });

  const variants = product.variants
    .map(productDetails)
    .filter((row) => Object.keys(row).length > 0);

  if (
    variants.length === 0 &&
    Object.keys(selected).every((key) => key === "url")
  ) {
    throw noProduct();
  }

  return compact({
    ...selected,
    meta: info,
    raw: response,
    url: selected.url ?? page,
    variants,
  });
};

/** Zyte API product extraction from the page's HTTP response. */
export const zyte = (config: ZyteConfig = {}) => {
  const key = requireKey(provider, config.apiKey, "ZYTE_API_KEY");

  const raw = createRawClient({
    baseUrl: config.baseUrl ?? "https://api.zyte.com",
    fetch: config.fetch,
    headers: {
      Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
    },
    provider,
    retries: config.retries,
  });

  const operations: ZyteOperations = {
    async product(url, options = {}) {
      checkReadUrl(provider, url);
      const { call, rest } = callSettings(options);
      const [unsupported] = Object.keys(rest);

      if (unsupported !== undefined) {
        throw invalidRequest(
          provider,
          `product does not accept ${unsupported}`
        );
      }

      let requestId: string | undefined;

      const response = await raw.request("POST", "/v1/extract", {
        ...call,
        body: {
          product: true,
          productOptions: { extractFrom: "httpResponseBody" },
          url,
        },
        onResponseHeaders(headers) {
          requestId = headers.get("request-id") ?? undefined;
        },
      });

      return toProduct(response, url, requestId);
    },
  };

  return defineAdapter({ name: provider, operations, raw });
};
