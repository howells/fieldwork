import { describe, expect, it } from "vitest";

import { firecrawl } from "../../src/adapters/firecrawl.js";
import type { FirecrawlSearchOptions } from "../../src/adapters/firecrawl.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: firecrawl({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

/** The body a read sends for a page, given the caller's timeout. */
const scrapeBody = async (timeout?: number) => {
  const { web, calls } = client({
    body: { data: { markdown: "# Portmore" }, success: true },
  });

  await web.read(url, { timeout });

  return nth(calls, 0).body;
};

describe("firecrawl scrape limit", () => {
  it("tells Firecrawl how long the caller will wait, within its limits", async () => {
    await expect(scrapeBody(120_000)).resolves.toMatchObject({
      timeout: 120_000,
    });
    await expect(scrapeBody(500)).resolves.toMatchObject({ timeout: 1000 });
    await expect(scrapeBody(900_000)).resolves.toMatchObject({
      timeout: 300_000,
    });
  });

  it("leaves Firecrawl's own limit in place without one", async () => {
    await expect(scrapeBody()).resolves.toStrictEqual({
      formats: ["markdown"],
      url,
    });
  });
});

describe("firecrawl search", () => {
  it("sends the documented search body", async () => {
    const { web, calls } = client({ body: { data: {}, success: true } });
    await web.search("glazed tile", {
      categories: ["developer", "pdf"],
      content: true,
      country: "gb",
      includeDomains: ["tilebar.com"],
      limit: 5,
      location: "London,England,United Kingdom",
      recency: "week",
      safe: true,
      sources: ["web", "news", "papers"],
    });

    expect(calls[0]).toMatchObject({
      headers: { authorization: "Bearer k" },
      method: "POST",
    });
    expect(nth(calls, 0).url.pathname).toBe("/v2/search");
    expect(nth(calls, 0).body).toStrictEqual({
      categories: [{ type: "developer" }, { type: "pdf" }],
      country: "GB",
      includeDomains: ["tilebar.com"],
      limit: 5,
      location: "London,England,United Kingdom",
      query: "glazed tile",
      safe: true,
      scrapeOptions: { formats: ["markdown"] },
      sources: [{ type: "web" }, { type: "news" }, { type: "papers" }],
      tbs: "qdr:w",
    });
  });

  it("returns web, news and paper results with meta", async () => {
    const { web } = client({
      body: {
        creditsUsed: 2,
        data: {
          news: [
            {
              date: "2026-10-30",
              imageUrl: "https://n.test/story.jpg",
              snippet: "Snippet",
              title: "Story",
              url: "https://n.test/story",
            },
          ],
          papers: [
            {
              abstract: "An abstract",
              paperId: "p1",
              primaryId: "arxiv:2105.05233",
              score: 0.91,
              title: "Diffusion",
            },
            {
              abstract: "More",
              paperId: "p2",
              primaryId: "pmid:123",
              score: 0.5,
              title: "Cells",
            },
            {
              abstract: "Even more",
              paperId: "p3",
              primaryId: "doi:10.1101/2024.01.01",
              score: 0.4,
              title: "Preprint",
            },
            {
              abstract: "",
              paperId: "web:https://c.test/paper",
              primaryId: "web:https://c.test/paper",
              score: 0.3,
              title: "From the web",
            },
          ],
          web: [
            {
              category: "pdf",
              description: "A spec",
              markdown: "# Spec",
              title: "Spec",
              url: "https://a.test/spec.pdf",
            },
            { description: "plain", title: "B", url: "https://b.test/" },
          ],
        },
        id: "s1",
        success: true,
        warning: "slow",
        warnings: ["research changes on 2026-11-16"],
      },
    });

    const response = await web.search("tile");

    expect(response.results).toStrictEqual([
      {
        content: "# Spec",
        kind: "pdf",
        snippet: "A spec",
        title: "Spec",
        url: "https://a.test/spec.pdf",
      },
      { kind: "web", snippet: "plain", title: "B", url: "https://b.test/" },
      {
        image: "https://n.test/story.jpg",
        kind: "news",
        publishedAt: "2026-10-30",
        snippet: "Snippet",
        title: "Story",
        url: "https://n.test/story",
      },
      {
        kind: "research",
        score: 0.91,
        snippet: "An abstract",
        title: "Diffusion",
        url: "https://arxiv.org/abs/2105.05233",
      },
      {
        kind: "research",
        score: 0.5,
        snippet: "More",
        title: "Cells",
        url: "https://pubmed.ncbi.nlm.nih.gov/123/",
      },
      {
        kind: "research",
        score: 0.4,
        snippet: "Even more",
        title: "Preprint",
        url: "https://doi.org/10.1101/2024.01.01",
      },
      {
        kind: "research",
        score: 0.3,
        title: "From the web",
        url: "https://c.test/paper",
      },
    ]);
    expect(response.meta).toStrictEqual({
      requestId: "s1",
      usage: { credits: 2 },
      warnings: ["slow", "research changes on 2026-11-16"],
    });
    expect(response.images).toBeUndefined();
  });

  it("returns images that come back with the results", async () => {
    const { web, calls } = client({
      body: {
        data: {
          images: [
            {
              imageHeight: 600,
              imageUrl: "https://i.test/tile.jpg",
              imageWidth: 800,
              title: "Tile",
              url: "https://i.test/page",
            },
          ],
          web: [],
        },
        success: true,
      },
    });

    const response = await web.search("tile", { sources: ["web", "images"] });

    expect(nth(calls, 0).body).toMatchObject({
      sources: [{ type: "web" }, { type: "images" }],
    });
    expect(response.images).toStrictEqual([
      {
        height: 600,
        sourceUrl: "https://i.test/page",
        title: "Tile",
        url: "https://i.test/tile.jpg",
        width: 800,
      },
    ]);
  });

  it("sends a date range as a custom time filter", async () => {
    const { web, calls } = client(
      { body: { data: {}, success: true } },
      { body: { data: {}, success: true } }
    );

    await web.search("tile", {
      publishedAfter: "2026-01-05",
      publishedBefore: "2026-03-31",
    });
    await web.search("tile", { publishedAfter: "2026-01-05" });

    expect(nth(calls, 0).body).toHaveProperty(
      "tbs",
      "cdr:1,cd_min:01/05/2026,cd_max:03/31/2026"
    );
    expect(nth(calls, 1).body).toHaveProperty("tbs", "cdr:1,cd_min:01/05/2026");
  });

  const refusals: [string, FirecrawlSearchOptions][] = [
    [
      "include and exclude domains together",
      { excludeDomains: ["b.test"], includeDomains: ["a.test"] },
    ],
    ["gov with another category", { categories: ["gov", "pdf"] }],
    [
      "recency with publishedAfter",
      { publishedAfter: "2026-01-01", recency: "day" },
    ],
    [
      "recency with publishedBefore",
      { publishedBefore: "2026-01-01", recency: "day" },
    ],
    ["tbs with recency", { recency: "day", tbs: "sbd:1" }],
    ["a date that is not YYYY-MM-DD", { publishedAfter: "01/05/2026" }],
  ];

  it.each(refusals)(
    "refuses %s before sending anything",
    async (_name, options) => {
      const { web, calls } = client();

      await expect(web.search("tile", options)).rejects.toMatchObject({
        code: "InvalidRequest",
      });
      expect(calls).toHaveLength(0);
    }
  );
});

describe("firecrawl images", () => {
  it("searches the images source", async () => {
    const { web, calls } = client({
      body: {
        creditsUsed: 2,
        data: {
          images: [
            {
              imageHeight: 900,
              imageUrl: "https://i.test/t.jpg",
              imageWidth: 1200,
              position: 1,
              title: "Terrazzo",
              url: "https://i.test/p",
            },
            { title: "No image url", url: "https://i.test/q" },
          ],
        },
        id: "i1",
        success: true,
      },
    });

    const response = await web.images("terrazzo", {
      country: "us",
      limit: 3,
      safe: true,
    });

    expect(nth(calls, 0).url.pathname).toBe("/v2/search");
    expect(nth(calls, 0).body).toStrictEqual({
      country: "US",
      limit: 3,
      query: "terrazzo",
      safe: true,
      sources: [{ type: "images" }],
    });
    expect(response.results).toStrictEqual([
      {
        height: 900,
        sourceUrl: "https://i.test/p",
        title: "Terrazzo",
        url: "https://i.test/t.jpg",
        width: 1200,
      },
    ]);
    expect(response.meta).toStrictEqual({
      requestId: "i1",
      usage: { credits: 2 },
    });
  });
});

describe("firecrawl read", () => {
  it("reads a page with extra formats", async () => {
    const { web, calls } = client({
      body: {
        data: {
          links: ["https://a.test"],
          markdown: "# Portmore",
          metadata: { sourceURL: url, title: "Portmore" },
          rawHtml: "<html>",
        },
        success: true,
      },
    });

    const page = await web.read(url, {
      include: ["rawHtml", "links"],
      maxAge: 0,
    });

    expect(nth(calls, 0).headers.authorization).toBe("Bearer k");
    expect(nth(calls, 0).body).toStrictEqual({
      formats: ["markdown", "rawHtml", "links"],
      maxAge: 0,
      url,
    });
    expect(page).toMatchObject({
      links: ["https://a.test"],
      markdown: "# Portmore",
      rawHtml: "<html>",
      title: "Portmore",
      url,
    });
  });

  it("sends page settings in Firecrawl's units and names", async () => {
    const { web, calls } = client({ body: { data: {}, success: true } });
    await web.read(url, {
      actions: [
        { selector: "#more", type: "click" },
        { milliseconds: 500, type: "wait" },
      ],
      excludeTags: ["nav"],
      include: ["screenshot", "summary", "html", "images"],
      includeTags: ["main"],
      location: { country: "DE", languages: ["de-DE"] },
      maxAge: 3600,
      mobile: true,
      onlyMainContent: false,
      parsers: [{ maxPages: 5, mode: "fast", type: "pdf" }],
      proxy: "enhanced",
      waitFor: 1500,
    });

    expect(nth(calls, 0).body).toStrictEqual({
      actions: [
        { selector: "#more", type: "click" },
        { milliseconds: 500, type: "wait" },
      ],
      excludeTags: ["nav"],
      formats: ["markdown", "screenshot", "summary", "html", "images"],
      includeTags: ["main"],
      location: { country: "DE", languages: ["de-DE"] },
      maxAge: 3_600_000,
      mobile: true,
      onlyMainContent: false,
      parsers: [{ maxPages: 5, mode: "fast", type: "pdf" }],
      proxy: "enhanced",
      url,
      waitFor: 1500,
    });
  });

  it("normalizes what the page and Firecrawl report", async () => {
    const { web } = client({
      body: {
        data: {
          images: ["https://a.test/1.jpg"],
          markdown: "# Portmore",
          metadata: {
            author: "TileBar",
            creditsUsed: 2,
            description: "Glazed ceramic",
            favicon: "https://a.test/favicon.ico",
            language: "en-US",
            ogImage: "https://a.test/og.jpg",
            publishedTime: "2026-02-01",
            scrapeId: "sc1",
            sourceURL: url,
            statusCode: 200,
            title: ["Portmore", "Other"],
            url: "https://www.tilebar.com/final",
          },
          screenshot: "https://shots.test/1.png",
          summary: "A tile",
          warning: "partly rendered",
        },
        success: true,
      },
    });

    const page = await web.read(url);

    expect(page).toMatchObject({
      author: "TileBar",
      description: "Glazed ceramic",
      favicon: "https://a.test/favicon.ico",
      image: "https://a.test/og.jpg",
      images: ["https://a.test/1.jpg"],
      language: "en",
      meta: {
        requestId: "sc1",
        usage: { credits: 2 },
        warnings: ["partly rendered"],
      },
      publishedAt: "2026-02-01",
      screenshot: "https://shots.test/1.png",
      statusCode: 200,
      summary: "A tile",
      title: "Portmore",
      url: "https://www.tilebar.com/final",
    });
  });

  it("answers a query with highlights, or a question on request", async () => {
    const { web, calls } = client(
      {
        body: {
          data: { highlights: "The tile is 3x8.", markdown: "x" },
          success: true,
        },
      },
      {
        body: { data: { answer: "3x8 inches", markdown: "x" }, success: true },
      }
    );

    const highlighted = await web.read(url, { query: "What size?" });

    const answered = await web.read(url, {
      query: "What size?",
      queryFormat: "question",
    });

    expect(nth(calls, 0).body).toHaveProperty("formats", [
      "markdown",
      { query: "What size?", type: "highlights" },
    ]);
    expect(nth(calls, 1).body).toHaveProperty("formats", [
      "markdown",
      { question: "What size?", type: "question" },
    ]);
    expect(highlighted.excerpts).toStrictEqual(["The tile is 3x8."]);
    expect(answered.excerpts).toStrictEqual(["3x8 inches"]);
  });

  it("fails as NotFound when the page answered 404 or 410, as Exa does", async () => {
    const { web } = client(
      {
        body: {
          data: {
            markdown: "Sorry, we couldn't find anything here",
            metadata: { statusCode: 404, title: "Not found", url },
          },
          success: true,
        },
      },
      {
        body: {
          data: { markdown: "Gone", metadata: { statusCode: 410, url } },
          success: true,
        },
      }
    );

    await expect(web.read(url)).rejects.toMatchObject({
      code: "NotFound",
      provider: "firecrawl",
      status: 404,
    });
    await expect(web.read(url)).rejects.toMatchObject({
      code: "NotFound",
      status: 410,
    });
  });
});

describe("firecrawl map", () => {
  it("sends the map options and returns links", async () => {
    const { web, calls } = client({
      body: {
        links: [
          { description: "Page A", title: "A", url: "https://s.test/a" },
          "https://s.test/b",
        ],
        success: true,
      },
    });

    const map = await web.map("https://s.test", {
      ignoreCache: true,
      ignoreQueryParameters: false,
      includeSubdomains: false,
      limit: 50,
      location: { country: "GB" },
      search: "tile",
      sitemap: "only",
    });

    expect(nth(calls, 0).url.pathname).toBe("/v2/map");
    expect(nth(calls, 0).body).toStrictEqual({
      ignoreCache: true,
      ignoreQueryParameters: false,
      includeSubdomains: false,
      limit: 50,
      location: { country: "GB" },
      search: "tile",
      sitemap: "only",
      url: "https://s.test",
    });
    expect(map.links).toStrictEqual([
      { description: "Page A", title: "A", url: "https://s.test/a" },
      { url: "https://s.test/b" },
    ]);
  });
});

describe("firecrawl usage", () => {
  it("reads the team's credit usage", async () => {
    const { web, calls } = client({
      body: {
        data: {
          billingPeriodEnd: "2026-11-30T23:59:59Z",
          billingPeriodStart: "2026-11-01T00:00:00Z",
          planCredits: 1000,
          remainingCredits: 900,
        },
        success: true,
      },
    });

    const usage = await web.usage();

    expect(nth(calls, 0).method).toBe("GET");
    expect(nth(calls, 0).url.pathname).toBe("/v2/team/credit-usage");
    expect(usage).toMatchObject({
      limit: 1000,
      periodEnd: "2026-11-30T23:59:59Z",
      remaining: 900,
    });
    expect(usage.used).toBeUndefined();
  });
});
