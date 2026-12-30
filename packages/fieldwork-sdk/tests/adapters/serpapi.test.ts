import { describe, expect, it, vi } from "vitest";

import { serpapi } from "../../src/adapters/serpapi.js";
import { FieldworkError } from "../../src/errors.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: serpapi({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const params = (calls: readonly { url: URL }[], index = 0) =>
  Object.fromEntries(nth(calls, index).url.searchParams);

const metadata = { id: "abc123", status: "Success" };

describe("serpapi adapter: google web search", () => {
  it("sends the key as api_key and Google's parameter names", async () => {
    const { web, calls } = client({ body: { search_metadata: metadata } });
    await web.search("terrazzo tile", {
      country: "GB",
      device: "mobile",
      language: "en",
      location: "London, England, United Kingdom",
      noCache: true,
      recency: "week",
      safe: "active",
      start: 10,
    });

    expect(nth(calls, 0).method).toBe("GET");
    expect(nth(calls, 0).url.origin + nth(calls, 0).url.pathname).toBe(
      "https://serpapi.com/search"
    );
    expect(nth(calls, 0).body).toBeUndefined();
    expect(params(calls)).toStrictEqual({
      api_key: "k",
      device: "mobile",
      engine: "google",
      gl: "uk",
      hl: "en",
      location: "London, England, United Kingdom",
      no_cache: "true",
      q: "terrazzo tile",
      safe: "active",
      start: "10",
      tbs: "qdr:w",
    });
  });

  it("converts a date range to a tbs custom range", async () => {
    const { web, calls } = client({ body: { search_metadata: metadata } });
    await web.search("tile", {
      publishedAfter: "2026-01-05",
      publishedBefore: "2026-03-31",
    });

    expect(params(calls).tbs).toBe("cdr:1,cd_min:1/5/2026,cd_max:3/31/2026");
  });

  it("sends one open end of a range on its own", async () => {
    const { web, calls } = client({ body: { search_metadata: metadata } });
    await web.search("tile", { publishedAfter: "2026-01-05" });

    expect(params(calls).tbs).toBe("cdr:1,cd_min:1/5/2026");
  });

  it("normalizes organic results, the answer box and meta", async () => {
    const { web } = client({
      body: {
        answer_box: {
          answer: "Terrazzo is chips set in cement.",
          snippet: "A long featured passage.",
          type: "organic_result",
        },
        organic_results: [
          {
            author: "A. Writer",
            date: "2 days ago",
            favicon: "https://a.test/f.png",
            link: "https://a.test/terrazzo",
            position: 1,
            snippet: "Chips of marble in a binder.",
            thumbnail: "https://a.test/t.png",
            title: "Terrazzo",
          },
          { position: 2, title: "No link" },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("terrazzo");

    expect(response.answer).toBe("Terrazzo is chips set in cement.");
    expect(response.results).toStrictEqual([
      {
        author: "A. Writer",
        favicon: "https://a.test/f.png",
        image: "https://a.test/t.png",
        kind: "web",
        publishedAt: "2 days ago",
        snippet: "Chips of marble in a binder.",
        title: "Terrazzo",
        url: "https://a.test/terrazzo",
      },
    ]);
    expect(response.meta).toStrictEqual({ requestId: "abc123" });
    expect(response.raw).toMatchObject({ organic_results: expect.any(Array) });
  });

  it("reads a calculator answer from result and the first of an answer list", async () => {
    const calculator = client({
      body: {
        answer_box: { result: "3.14159", type: "calculator_result" },
        search_metadata: metadata,
      },
    });

    const calculated = await calculator.web.search("pi");

    expect(calculated.answer).toBe("3.14159");

    const list = client({
      body: {
        answer_box_list: [{ snippet: "First.", type: "organic_result" }],
        search_metadata: metadata,
      },
    });

    const listed = await list.web.search("x");

    expect(listed.answer).toBe("First.");
  });

  it("returns an empty result with the provider's note as a warning", async () => {
    const { web } = client({
      body: {
        error: "Google hasn't returned any results for this query.",
        search_information: { organic_results_state: "Fully empty" },
        search_metadata: metadata,
      },
    });

    const response = await web.search("zzzzqqqq");

    expect(response.results).toStrictEqual([]);
    expect(response.meta).toStrictEqual({
      requestId: "abc123",
      warnings: ["Google hasn't returned any results for this query."],
    });
  });

  it("refuses limit, because SerpApi documents no result count for Google", async () => {
    const { web, calls } = client();

    // @ts-expect-error limit is not an option of the google engine
    await expect(web.search("tile", { limit: 5 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses recency with a date range, which share tbs", async () => {
    const { web, calls } = client();

    await expect(
      web.search("tile", { publishedAfter: "2026-01-01", recency: "day" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", { publishedBefore: "2026-01-01", recency: "day" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses a date that is not YYYY-MM-DD", async () => {
    const { web, calls } = client();

    await expect(
      web.search("tile", { publishedAfter: "01/05/2026" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses an engine it does not know", async () => {
    const { web, calls } = client();

    await expect(
      // @ts-expect-error not an engine
      web.search("tile", { engine: "yahoo" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("serpapi adapter: images", () => {
  it("searches google_images with its filters", async () => {
    const { web, calls } = client({
      body: {
        images_results: [
          {
            link: "https://en.wikipedia.org/wiki/Coffee",
            original: "https://i.test/o.jpg",
            original_height: 2000,
            original_width: 3200,
            position: 1,
            source: "Wikipedia",
            thumbnail: "https://i.test/t.jpg",
            title: "Coffee - Wikipedia",
          },
          { position: 2, title: "No original" },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.images("coffee", {
      aspectRatio: "w",
      color: "brown",
      country: "GB",
      device: "desktop",
      imageType: "photo",
      language: "en",
      license: "fc",
      location: "Austin, Texas",
      noCache: true,
      page: 1,
      recency: "month",
      safe: "active",
      size: "2mp",
    });

    expect(nth(calls, 0).method).toBe("GET");
    expect(nth(calls, 0).url.pathname).toBe("/search");
    expect(params(calls)).toStrictEqual({
      api_key: "k",
      device: "desktop",
      engine: "google_images",
      gl: "uk",
      hl: "en",
      ijn: "1",
      image_color: "brown",
      image_type: "photo",
      imgar: "w",
      imgsz: "2mp",
      licenses: "fc",
      location: "Austin, Texas",
      no_cache: "true",
      period_unit: "m",
      q: "coffee",
      safe: "active",
    });
    expect(response.results).toStrictEqual([
      {
        height: 2000,
        sourceUrl: "https://en.wikipedia.org/wiki/Coffee",
        thumbnailUrl: "https://i.test/t.jpg",
        title: "Coffee - Wikipedia",
        url: "https://i.test/o.jpg",
        width: 3200,
      },
    ]);
    expect(response.meta).toStrictEqual({ requestId: "abc123" });
  });

  it("converts a date range to YYYYMMDD", async () => {
    const { web, calls } = client({ body: { search_metadata: metadata } });
    await web.images("coffee", {
      publishedAfter: "2024-12-01",
      publishedBefore: "2024-12-31",
    });

    expect(params(calls)).toMatchObject({
      end_date: "20241231",
      start_date: "20241201",
    });
  });

  it("refuses recency with a date range", async () => {
    const { web, calls } = client();

    await expect(
      web.images("coffee", { publishedAfter: "2024-12-01", recency: "day" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses limit, which google_images does not document", async () => {
    const { web, calls } = client();

    // @ts-expect-error limit is not an option of images
    await expect(web.images("coffee", { limit: 5 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("serpapi adapter: usage", () => {
  it("reads the account and leaves out the API key", async () => {
    const { web, calls } = client({
      body: {
        account_email: "demo@serpapi.com",
        account_id: "5ac5",
        account_rate_limit_per_hour: 6000,
        api_key: "k",
        extra_credits: 0,
        last_hour_searches: 42,
        plan_name: "Big Data Plan",
        plan_renewal_date: "2026-11-30",
        plan_searches_left: 5958,
        searches_per_month: 30_000,
        this_hour_searches: 87,
        this_month_usage: 24_042,
        total_searches_left: 5958,
      },
    });

    const usage = await web.usage();

    expect(nth(calls, 0).method).toBe("GET");
    expect(nth(calls, 0).url.pathname).toBe("/account");
    expect(params(calls)).toStrictEqual({ api_key: "k" });
    expect(usage).toMatchObject({
      breakdown: { last_hour_searches: 42, this_hour_searches: 87 },
      limit: 30_000,
      periodEnd: "2026-11-30",
      remaining: 5958,
      used: 24_042,
    });
    expect(JSON.stringify(usage)).not.toContain('"api_key"');
  });

  it("keeps the rest of the account response in raw", async () => {
    const { web } = client({
      body: { api_key: "k", extra_credits: 3, plan_name: "Big Data Plan" },
    });

    const usage = await web.usage();

    expect(usage.raw).toStrictEqual({
      extra_credits: 3,
      plan_name: "Big Data Plan",
    });
  });

  it("leaves periodEnd out for an account with no monthly plan", async () => {
    const { web } = client({
      body: {
        plan_renewal_date: null,
        plan_searches_left: 0,
        searches_per_month: 0,
        this_month_usage: 10,
        total_searches_left: 40,
      },
    });

    const usage = await web.usage();

    expect(usage.periodEnd).toBeUndefined();
    expect(usage.remaining).toBe(0);
  });
});

describe("serpapi adapter: errors and setup", () => {
  it("maps an invalid key to Unauthorized without echoing the key", async () => {
    const { web } = client({
      body: {
        error:
          "Invalid API key. Your API key should be here: https://serpapi.com/manage-api-key",
      },
      status: 401,
    });

    const failure = web.search("x");

    await expect(failure).rejects.toBeInstanceOf(FieldworkError);
    await expect(failure).rejects.toMatchObject({
      code: "Unauthorized",
      status: 401,
    });
    await expect(failure).rejects.not.toThrow("api_key=k");
  });

  it("maps a spent allowance to RateLimited", async () => {
    const { web } = client({
      body: { error: "Your account has run out of searches." },
      headers: { "retry-after": "60" },
      status: 429,
    });

    await expect(web.search("x")).rejects.toMatchObject({
      code: "RateLimited",
      retryAfter: 60,
      retryable: true,
    });
  });

  it("maps a missing parameter to InvalidRequest", async () => {
    const { web } = client({
      body: { error: "Missing query `q` parameter." },
      status: 400,
    });

    await expect(web.search("")).rejects.toMatchObject({
      code: "InvalidRequest",
    });
  });

  it("throws a retryable ProviderError for a search whose status is Error", async () => {
    const { web } = client({
      body: {
        error:
          "We couldn't get valid results for this search. Please try again later.",
        search_metadata: { id: "e1", status: "Error" },
      },
    });

    await expect(web.search("x")).rejects.toMatchObject({
      code: "ProviderError",
      retryable: true,
    });
  });

  it("applies the key to raw requests", async () => {
    const { web, calls } = client({ body: [{ id: "1" }] });
    await web.raw.request("GET", "/locations.json", { query: { q: "Austin" } });

    expect(params(calls)).toStrictEqual({ api_key: "k", q: "Austin" });
  });

  it("offers search, images, reverseImage and usage, and nothing else", () => {
    const { web } = client();

    expect(web.provider).toBe("serpapi");
    expect(web.capabilities).toMatchObject({
      answer: false,
      images: true,
      read: false,
      research: false,
      reverseImage: true,
      search: true,
      usage: true,
    });
  });

  it("needs a key", () => {
    vi.stubEnv("SERPAPI_API_KEY", "");

    expect(() => serpapi()).toThrow(/SERPAPI_API_KEY/u);

    vi.unstubAllEnvs();
  });

  it("reads the key from the environment", async () => {
    vi.stubEnv("SERPAPI_API_KEY", "from-env");
    const { fetch, calls } = fakeFetch({ body: { search_metadata: metadata } });
    const web = fieldwork({ adapter: serpapi({ fetch, retries: 0 }) });
    await web.search("x");

    expect(params(calls).api_key).toBe("from-env");

    vi.unstubAllEnvs();
  });
});
