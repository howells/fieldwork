import { describe, expect, it } from "vitest";

import { serpapi } from "../../src/adapters/serpapi.js";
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

describe("serpapi adapter: other engines", () => {
  it("searches Google News and flattens story groups", async () => {
    const { web, calls } = client({
      body: {
        news_results: [
          {
            date: "11/12/2024, 09:03 AM, +0200 EET",
            iso_date: "2024-11-12T07:09:00Z",
            link: "https://n.test/1",
            position: 1,
            source: {
              authors: ["A. One", "B. Two"],
              icon: "https://n.test/icon.png",
              name: "Daily",
            },
            thumbnail: "https://n.test/1.jpg",
            title: "Flat story",
          },
          {
            highlight: {
              iso_date: "2024-11-20T04:37:00Z",
              link: "https://n.test/2",
              source: { name: "Wire" },
              title: "Lead story",
            },
            position: 2,
            stories: [
              {
                date: "11/19/2024",
                link: "https://n.test/3",
                source: { name: "Other" },
                title: "Related story",
              },
            ],
          },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("pizza", {
      country: "US",
      engine: "google_news",
      language: "en",
    });

    expect(params(calls)).toStrictEqual({
      api_key: "k",
      engine: "google_news",
      gl: "us",
      hl: "en",
      q: "pizza",
    });
    expect(response.results).toStrictEqual([
      {
        author: "A. One, B. Two",
        favicon: "https://n.test/icon.png",
        image: "https://n.test/1.jpg",
        kind: "news",
        publishedAt: "2024-11-12T07:09:00Z",
        title: "Flat story",
        url: "https://n.test/1",
      },
      {
        kind: "news",
        publishedAt: "2024-11-20T04:37:00Z",
        title: "Lead story",
        url: "https://n.test/2",
      },
      {
        kind: "news",
        publishedAt: "11/19/2024",
        title: "Related story",
        url: "https://n.test/3",
      },
    ]);
    expect(response.answer).toBeUndefined();
  });

  it("refuses options the news engine does not document", async () => {
    const { web, calls } = client();

    await expect(
      web.search("pizza", {
        engine: "google_news",
        // @ts-expect-error recency is not an option of google_news
        recency: "day",
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("searches Google Shopping with price filters", async () => {
    const { web, calls } = client({
      body: {
        search_metadata: metadata,
        shopping_results: [
          {
            extracted_price: 92,
            position: 1,
            price: "$92.00",
            product_link: "https://www.google.com/search?ibp=oshop&q=zellige",
            rating: 4.3,
            reviews: 64,
            snippet: "Easy to set up",
            source: "Walmart",
            thumbnail: "https://s.test/t.webp",
            title: "Zellige tile",
          },
          {
            extracted_price: 10.5,
            link: "https://shop.test/offer",
            position: 2,
            price: "$10.50",
            title: "Linked offer",
          },
        ],
      },
    });

    const response = await web.search("zellige tile", {
      country: "us",
      engine: "google_shopping",
      freeShipping: true,
      maxPrice: 100,
      minPrice: 5,
      onSale: true,
      smallBusiness: true,
      sortBy: 1,
    });

    expect(params(calls)).toStrictEqual({
      api_key: "k",
      engine: "google_shopping",
      free_shipping: "true",
      gl: "us",
      max_price: "100",
      min_price: "5",
      on_sale: "true",
      q: "zellige tile",
      small_business: "true",
      sort_by: "1",
    });
    expect(response.results).toStrictEqual([
      {
        image: "https://s.test/t.webp",
        kind: "shopping",
        price: { amount: "92", formatted: "$92.00" },
        rating: 4.3,
        reviewCount: 64,
        snippet: "Easy to set up",
        title: "Zellige tile",
        url: "https://www.google.com/search?ibp=oshop&q=zellige",
      },
      {
        kind: "shopping",
        price: { amount: "10.5", formatted: "$10.50" },
        title: "Linked offer",
        url: "https://shop.test/offer",
      },
    ]);
  });

  it("falls back to categorized shopping results when the main list is empty", async () => {
    const { web } = client({
      body: {
        categorized_shopping_results: [
          {
            shopping_results: [
              {
                extracted_price: 5,
                price: "$5",
                product_link: "https://g.test/chair",
                title: "Chair",
              },
            ],
            title: "Chairs",
          },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("chair", { engine: "google_shopping" });

    expect(response.results.map((item) => item.title)).toStrictEqual(["Chair"]);
  });

  it("searches Google Maps from coordinates and returns places", async () => {
    const { web, calls } = client({
      body: {
        local_results: [
          {
            address: "1 Broadway, New York, NY 10018",
            description: "Natural stone supplier.",
            gps_coordinates: { latitude: 40.75, longitude: -73.98 },
            place_id: "ChIJabc",
            position: 1,
            rating: 4.5,
            reviews: 120,
            thumbnail: "https://m.test/t.jpg",
            title: "Stone Yard",
            website: "https://stoneyard.test/",
          },
          {
            gps_coordinates: { latitude: 1, longitude: 2 },
            place_id: "ChIJdef",
            position: 2,
            title: "No Site & Co",
          },
          { position: 3, title: "Nothing to link" },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("stone supplier", {
      engine: "google_maps",
      language: "en",
      latitude: 40.7455096,
      longitude: -74.0083012,
      start: 20,
      zoom: 14,
    });

    expect(params(calls)).toStrictEqual({
      api_key: "k",
      engine: "google_maps",
      hl: "en",
      lat: "40.7455096",
      lon: "-74.0083012",
      q: "stone supplier",
      start: "20",
      type: "search",
      z: "14",
    });
    expect(response.results).toStrictEqual([
      {
        image: "https://m.test/t.jpg",
        kind: "place",
        place: {
          address: "1 Broadway, New York, NY 10018",
          latitude: 40.75,
          longitude: -73.98,
        },
        rating: 4.5,
        reviewCount: 120,
        snippet: "Natural stone supplier.",
        title: "Stone Yard",
        url: "https://stoneyard.test/",
      },
      {
        kind: "place",
        place: { latitude: 1, longitude: 2 },
        title: "No Site & Co",
        url: "https://www.google.com/maps/search/?api=1&query=No%20Site%20%26%20Co&query_place_id=ChIJdef",
      },
    ]);
  });

  it("links a place whose title or id has a lone surrogate, with U+FFFD in its place", async () => {
    const { web } = client({
      body: {
        local_results: [
          { place_id: "ChIJ\uD800", position: 1, title: "Oak \uDC00" },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("oak", { engine: "google_maps" });

    expect(response.results.map((item) => item.url)).toStrictEqual([
      "https://www.google.com/maps/search/?api=1&query=Oak%20%EF%BF%BD&query_place_id=ChIJ%EF%BF%BD",
    ]);
  });

  it("reads a single place_results object when the query names one place", async () => {
    const { web } = client({
      body: {
        place_results: {
          gps_coordinates: { latitude: 40.7, longitude: -73.9 },
          place_id: "ChIJT2h",
          title: "Stumptown Coffee Roasters",
          website: "https://stumptown.test/",
        },
        search_metadata: metadata,
      },
    });

    const response = await web.search("stumptown", { engine: "google_maps" });

    expect(response.results).toStrictEqual([
      {
        kind: "place",
        place: { latitude: 40.7, longitude: -73.9 },
        title: "Stumptown Coffee Roasters",
        url: "https://stumptown.test/",
      },
    ]);
  });

  it("sends a Maps location with its zoom", async () => {
    const { web, calls } = client({ body: { search_metadata: metadata } });
    await web.search("tile", {
      engine: "google_maps",
      location: "Austin, Texas",
      zoom: 12,
    });

    expect(params(calls)).toMatchObject({
      location: "Austin, Texas",
      z: "12",
    });
  });

  it("refuses Maps origins that are incomplete or conflict", async () => {
    const { web, calls } = client();

    await expect(
      web.search("tile", { engine: "google_maps", location: "Austin" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", { engine: "google_maps", latitude: 1, zoom: 3 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", { engine: "google_maps", zoom: 3 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("tile", {
        engine: "google_maps",
        latitude: 1,
        location: "Austin",
        longitude: 2,
        zoom: 3,
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("searches Google Scholar and keeps results that only have a full-text link", async () => {
    const { web, calls } = client({
      body: {
        organic_results: [
          {
            link: "https://s.test/abstract",
            position: 0,
            publication_info: { summary: "JL Harper - 1977 - cabdirect.org" },
            snippet: "The first chapter is concerned with experiments.",
            title: "Population biology of plants.",
          },
          {
            position: 1,
            resources: [
              {
                file_format: "PDF",
                link: "https://x.edu/ch6.pdf",
                title: "x.edu",
              },
            ],
            title: "Molecular cell biology",
          },
          { position: 2, title: "Circular statistics in biology." },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("biology", {
      engine: "google_scholar",
      language: "en",
      limit: 20,
      safe: "off",
      start: 10,
      yearFrom: 2018,
      yearTo: 2024,
    });

    expect(params(calls)).toStrictEqual({
      api_key: "k",
      as_yhi: "2024",
      as_ylo: "2018",
      engine: "google_scholar",
      hl: "en",
      num: "20",
      q: "biology",
      safe: "off",
      start: "10",
    });
    expect(response.results).toStrictEqual([
      {
        kind: "scholar",
        snippet: "The first chapter is concerned with experiments.",
        title: "Population biology of plants.",
        url: "https://s.test/abstract",
      },
      {
        kind: "scholar",
        title: "Molecular cell biology",
        url: "https://x.edu/ch6.pdf",
      },
    ]);
  });

  it("refuses a result count outside the engine's range", async () => {
    const { web, calls } = client();

    await expect(
      web.search("x", { engine: "google_scholar", limit: 21 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("x", { engine: "google_patents", limit: 9 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("x", { engine: "duckduckgo", limit: 51 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("searches Google Patents with publication dates", async () => {
    const { web, calls } = client({
      body: {
        organic_results: [
          {
            assignee: "Kraft Foods",
            inventor: "Bary Lyn Zeller",
            patent_id: "patent/US8110241B2/en",
            patent_link: "https://patents.google.com/patent/US8110241B2/en",
            position: 1,
            publication_date: "2012-02-07",
            snippet: "An instant coffee powder.",
            thumbnail: "https://p.test/t.png",
            title: "Foaming soluble coffee powder",
          },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("(Coffee) OR (Tea)", {
      assignee: "Kraft",
      engine: "google_patents",
      inventor: "Zeller",
      limit: 10,
      page: 2,
      publishedAfter: "2024-01-05",
      publishedBefore: "2025-12-31",
      sort: "new",
      status: "GRANT",
    });

    expect(params(calls)).toStrictEqual({
      after: "publication:20240105",
      api_key: "k",
      assignee: "Kraft",
      before: "publication:20251231",
      engine: "google_patents",
      inventor: "Zeller",
      num: "10",
      page: "2",
      q: "(Coffee) OR (Tea)",
      sort: "new",
      status: "GRANT",
    });
    expect(response.results).toStrictEqual([
      {
        author: "Bary Lyn Zeller",
        image: "https://p.test/t.png",
        kind: "patent",
        publishedAt: "2012-02-07",
        snippet: "An instant coffee powder.",
        title: "Foaming soluble coffee powder",
        url: "https://patents.google.com/patent/US8110241B2/en",
      },
    ]);
  });

  it("searches Bing", async () => {
    const { web, calls } = client({
      body: {
        organic_results: [
          {
            link: "https://www.britannica.com/topic/coffee",
            position: 1,
            snippet: "Coffee, beverage brewed from roasted seeds.",
            thumbnail: "https://b.test/t.png",
            title: "Coffee | Britannica",
          },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("coffee", {
      country: "GB",
      device: "tablet",
      engine: "bing",
      first: 11,
      location: "Leeds, England",
      safeSearch: "Strict",
    });

    expect(params(calls)).toStrictEqual({
      api_key: "k",
      cc: "gb",
      device: "tablet",
      engine: "bing",
      first: "11",
      location: "Leeds, England",
      q: "coffee",
      safeSearch: "Strict",
    });
    expect(response.results).toStrictEqual([
      {
        image: "https://b.test/t.png",
        kind: "web",
        snippet: "Coffee, beverage brewed from roasted seeds.",
        title: "Coffee | Britannica",
        url: "https://www.britannica.com/topic/coffee",
      },
    ]);
  });

  it("refuses Bing country and market together", async () => {
    const { web, calls } = client();

    await expect(
      web.search("x", { country: "US", engine: "bing", market: "en-US" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("searches DuckDuckGo with a count and a date range", async () => {
    const { web, calls } = client({
      body: {
        organic_results: [
          {
            favicon: "https://d.test/apple.ico",
            link: "https://www.apple.com/",
            position: 1,
            snippet: "Shop online.",
            title: "Apple",
          },
        ],
        search_metadata: metadata,
      },
    });

    const response = await web.search("apple inc.", {
      engine: "duckduckgo",
      limit: 25,
      publishedAfter: "2021-06-15",
      publishedBefore: "2024-06-16",
      region: "us-en",
      safe: -2,
      start: 50,
    });

    expect(params(calls)).toStrictEqual({
      api_key: "k",
      df: "2021-06-15..2024-06-16",
      engine: "duckduckgo",
      kl: "us-en",
      m: "25",
      q: "apple inc.",
      safe: "-2",
      start: "50",
    });
    expect(response.results).toStrictEqual([
      {
        favicon: "https://d.test/apple.ico",
        kind: "web",
        snippet: "Shop online.",
        title: "Apple",
        url: "https://www.apple.com/",
      },
    ]);
  });

  it("sends a DuckDuckGo recency window", async () => {
    const { web, calls } = client({ body: { search_metadata: metadata } });
    await web.search("apple", { engine: "duckduckgo", recency: "month" });

    expect(params(calls).df).toBe("m");
  });

  it("refuses DuckDuckGo date filters it cannot express", async () => {
    const { web, calls } = client();

    await expect(
      web.search("x", { engine: "duckduckgo", publishedAfter: "2024-01-01" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      web.search("x", {
        engine: "duckduckgo",
        publishedAfter: "2024-01-01",
        publishedBefore: "2024-02-01",
        recency: "day",
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      // @ts-expect-error DuckDuckGo has no hour window
      web.search("x", { engine: "duckduckgo", recency: "hour" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});
