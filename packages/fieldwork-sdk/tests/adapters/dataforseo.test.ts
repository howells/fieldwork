import { describe, expect, it } from "vitest";

import { dataforseo } from "../../src/adapters/dataforseo.js";
import { fieldwork } from "../../src/index.js";
import type { JsonObject } from "../../src/json.js";
import { fakeFetch, nth } from "../helpers.js";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: dataforseo({
        apiKey: "user@example.com:secret",
        fetch,
        retries: 0,
      }),
    }),
  };
};

const envelope = (
  result: JsonObject[],
  overrides: {
    cost?: number;
    id?: string;
    status_code?: number;
    status_message?: string;
    task_status?: number;
    task_message?: string;
  } = {}
) => ({
  cost: overrides.cost ?? 0.002,
  status_code: overrides.status_code ?? 20_000,
  status_message: overrides.status_message ?? "Ok.",
  tasks: [
    {
      cost: overrides.cost ?? 0.002,
      id: overrides.id ?? "task-123",
      result,
      status_code: overrides.task_status ?? 20_000,
      status_message: overrides.task_message ?? "Ok.",
    },
  ],
});

describe("dataforseo adapter: auth & search", () => {
  it("encodes login:password as HTTP Basic auth and posts Google organic parameters", async () => {
    const { web, calls } = client({ body: envelope([{ items: [] }]) });
    await web.search("terrazzo tile", {
      country: "GB",
      depth: 10,
      device: "mobile",
      language: "zh-TW",
      loadAsyncAiOverview: true,
      os: "ios",
      recency: "week",
      resolvePoisonedResults: false,
    });

    const call = nth(calls, 0);

    expect(call.method).toBe("POST");
    expect(call.url.href).toBe(
      "https://api.dataforseo.com/v3/serp/google/organic/live/advanced"
    );
    expect(call.headers.authorization).toBe(
      `Basic ${Buffer.from("user@example.com:secret", "utf-8").toString("base64")}`
    );
    expect(call.body).toStrictEqual([
      {
        depth: 10,
        device: "mobile",
        keyword: "terrazzo tile",
        language_code: "zh-TW",
        load_async_ai_overview: true,
        location_code: 2826,
        os: "ios",
        resolve_poisoned_results: false,
        search_param: "&tbs=qdr:w",
      },
    ]);
  });

  it("defaults to US location_code 2840 and language_code en, and encodes custom date ranges", async () => {
    const { web, calls } = client({ body: envelope([{ items: [] }]) });
    await web.search("tile", {
      publishedAfter: "2026-01-05",
      publishedBefore: "2026-03-31",
    });

    expect(nth(calls, 0).body).toStrictEqual([
      {
        keyword: "tile",
        language_code: "en",
        location_code: 2840,
        search_param: "&tbs=cdr:1,cd_min:1/5/2026,cd_max:3/31/2026",
      },
    ]);
  });

  it("normalizes organic results, AI Overview markdown, cost and request id", async () => {
    const { web } = client({
      body: envelope(
        [
          {
            items: [
              {
                markdown: "Terrazzo is chips set in cement.",
                type: "ai_overview",
              },
              {
                description: "Marble chips in cement.",
                price: {
                  currency: "USD",
                  current: 14.5,
                  displayed_price: "$14.50",
                },
                rating: { value: 4.8, votes_count: 120 },
                timestamp: "2026-02-01 00:00:00 +00:00",
                title: "Terrazzo Guide",
                type: "organic",
                url: "https://a.test/terrazzo",
              },
              { title: "Missing URL", type: "organic" },
              { title: "People also ask", type: "people_also_ask" },
            ],
          },
        ],
        { cost: 0.004, id: "org-1" }
      ),
    });

    const response = await web.search("terrazzo");

    expect(response.answer).toBe("Terrazzo is chips set in cement.");
    expect(response.results).toStrictEqual([
      {
        kind: "web",
        price: { amount: "14.5", currency: "USD", formatted: "$14.50" },
        publishedAt: "2026-02-01 00:00:00 +00:00",
        rating: 4.8,
        reviewCount: 120,
        snippet: "Marble chips in cement.",
        title: "Terrazzo Guide",
        url: "https://a.test/terrazzo",
      },
    ]);
    expect(response.meta).toStrictEqual({
      requestId: "org-1",
      usage: { costUsd: 0.004 },
    });
    expect(response.raw).toMatchObject({ status_code: 20_000 });
  });

  it("supports google_news engine with location_name", async () => {
    const { web, calls } = client({
      body: envelope([
        {
          items: [
            {
              image_url: "https://img.test/n.jpg",
              snippet: "Breaking story.",
              timestamp: "2026-12-03 10:00:00 +00:00",
              title: "News Headline",
              type: "news_search",
              url: "https://news.test/1",
            },
          ],
        },
      ]),
    });

    const news = await web.search("tile", {
      engine: "google_news",
      location: "London,England,United Kingdom",
    });

    expect(nth(calls, 0).url.pathname).toBe(
      "/v3/serp/google/news/live/advanced"
    );
    expect(nth(calls, 0).body).toStrictEqual([
      {
        keyword: "tile",
        language_code: "en",
        location_name: "London,England,United Kingdom",
      },
    ]);
    expect(news.results).toStrictEqual([
      {
        image: "https://img.test/n.jpg",
        kind: "news",
        publishedAt: "2026-12-03 10:00:00 +00:00",
        snippet: "Breaking story.",
        title: "News Headline",
        url: "https://news.test/1",
      },
    ]);
  });

  it("supports bing engine with locationCode", async () => {
    const { web, calls } = client({
      body: envelope([
        {
          items: [
            {
              description: "Bing snippet.",
              title: "Bing Hit",
              type: "organic",
              url: "https://bing.test/1",
            },
          ],
        },
      ]),
    });

    const bing = await web.search("tile", {
      engine: "bing",
      locationCode: 2826,
    });

    expect(nth(calls, 0).url.pathname).toBe(
      "/v3/serp/bing/organic/live/advanced"
    );
    expect(bing.results).toStrictEqual([
      {
        kind: "web",
        snippet: "Bing snippet.",
        title: "Bing Hit",
        url: "https://bing.test/1",
      },
    ]);
  });

  it("treats task status 40102 (No Search Results) as an empty result with a warning", async () => {
    const { web } = client({
      body: envelope([], {
        cost: 0.002,
        task_message: "No Search Results.",
        task_status: 40_102,
      }),
    });

    const response = await web.search("zzzzqqqq");

    expect(response.results).toStrictEqual([]);
    expect(response.meta?.warnings).toStrictEqual(["No Search Results."]);
  });

  it("treats task status 40106 (partial results) as a success with a warning", async () => {
    const { web } = client({
      body: envelope(
        [
          {
            items: [
              {
                description: "Partial snippet.",
                title: "Partial Hit",
                type: "organic",
                url: "https://a.test/partial",
              },
            ],
          },
        ],
        {
          cost: 0.002,
          task_message: "Task completed with partial results.",
          task_status: 40_106,
        }
      ),
    });

    const response = await web.search("tile");

    expect(response.results).toHaveLength(1);
    expect(response.meta?.warnings).toStrictEqual([
      "Task completed with partial results.",
    ]);
  });

  it("refuses conflicting location and date options before sending", async () => {
    const { web, calls } = client();

    await expect(
      web.search("tile", { country: "US", location: "New York" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(web.search("tile", { country: "ZZ" })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      web.search("tile", { publishedAfter: "2026-01-01", recency: "day" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", { recency: "day", searchParam: "&tbs=qdr:d" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses mismatched device/os, out-of-range depth and bad engine options", async () => {
    const { web, calls } = client();

    await expect(
      web.search("tile", { device: "desktop", os: "ios" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", { device: "mobile", os: "macos" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(web.search("tile", { depth: 201 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      // @ts-expect-error recency is not an option of the bing engine
      web.search("tile", { engine: "bing", recency: "day" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses resolvePoisonedResults where DataForSEO has none", async () => {
    const { web, calls } = client();

    await expect(
      // @ts-expect-error resolvePoisonedResults is not an option of the bing engine
      web.search("tile", { engine: "bing", resolvePoisonedResults: true })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", {
        engine: "google_news",
        // @ts-expect-error resolvePoisonedResults is not an option of the google_news engine
        resolvePoisonedResults: true,
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", {
        resolvePoisonedResults: true,
        searchParam: "&udm=14",
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("dataforseo adapter: images", () => {
  it("maps source_url to url, url to sourceUrl, and encoded_url to thumbnailUrl", async () => {
    const { web, calls } = client({
      body: envelope([
        {
          items: [
            { title: "Related", type: "carousel" },
            {
              alt: "Mainboard photo",
              encoded_url: "https://tbn.test/1",
              source_url: "https://cdn.test/mainboard.png",
              subtitle: "Framework",
              title: "Framework Mainboard",
              type: "images_search",
              url: "https://frame.work/blog/mainboard",
            },
            {
              title: "No image URL",
              type: "images_search",
              url: "https://frame.work/broken",
            },
          ],
        },
      ]),
    });

    const response = await web.images("framework mainboard", {
      country: "US",
      depth: 5,
    });

    expect(nth(calls, 0).url.pathname).toBe(
      "/v3/serp/google/images/live/advanced"
    );
    expect(nth(calls, 0).body).toStrictEqual([
      {
        depth: 5,
        keyword: "framework mainboard",
        language_code: "en",
        location_code: 2840,
      },
    ]);
    expect(response.results).toStrictEqual([
      {
        description: "Framework",
        sourceUrl: "https://frame.work/blog/mainboard",
        thumbnailUrl: "https://tbn.test/1",
        title: "Framework Mainboard",
        url: "https://cdn.test/mainboard.png",
      },
    ]);
    expect(response.meta?.warnings).toStrictEqual([
      "1 image results had no image URL and were left out",
    ]);
  });

  it("refuses Google Images depth above 200 before sending", async () => {
    const { web, calls } = client();

    await expect(web.images("tile", { depth: 201 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });
});
