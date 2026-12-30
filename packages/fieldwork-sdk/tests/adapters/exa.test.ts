import { describe, expect, it } from "vitest";

import { exa } from "../../src/adapters/exa.js";
import type { ExaSearchOptions } from "../../src/adapters/exa.js";
import { fieldwork } from "../../src/index.js";
import type { JsonObject } from "../../src/json.js";
import { fakeFetch, nth } from "../helpers.js";

const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({ adapter: exa({ apiKey: "k", fetch, retries: 0 }) }),
  };
};

const readFailing = async (error: JsonObject) =>
  await client({
    body: { results: [], statuses: [{ error, id: url, status: "error" }] },
  }).web.read(url);

const refusesSearch = async (
  web: ReturnType<typeof client>["web"],
  options: ExaSearchOptions,
  pattern: RegExp
) => {
  await expect(web.search("tile", options)).rejects.toMatchObject({
    code: "InvalidRequest",
    message: expect.stringMatching(pattern),
  });
};

describe("exa search", () => {
  it("sends Exa's current field names and asks for highlights", async () => {
    const { web, calls } = client({ body: { results: [] } });
    await web.search("tile", {
      additionalQueries: ["glazed ceramic"],
      category: "publication",
      content: true,
      country: "GB",
      excludeDomains: ["b.test"],
      includeDomains: ["a.test"],
      limit: 5,
      maxAge: 7200,
      moderation: true,
      publishedAfter: "2026-01-01",
      publishedBefore: "2026-02-01",
      type: "deep",
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/search");
    expect(nth(calls, 0).headers["x-api-key"]).toBe("k");
    expect(nth(calls, 0).body).toStrictEqual({
      additionalQueries: ["glazed ceramic"],
      category: "publication",
      contents: { highlights: true, maxAgeHours: 2, text: true },
      endPublishedDate: "2026-02-01T23:59:59.999Z",
      excludeDomains: ["b.test"],
      includeDomains: ["a.test"],
      moderation: true,
      numResults: 5,
      query: "tile",
      startPublishedDate: "2026-01-01T00:00:00.000Z",
      type: "deep",
      userLocation: { country: "GB" },
    });
  });

  it("never sends the crawl-date or text-match fields Exa ignores or deprecates", async () => {
    const { web, calls } = client({ body: { results: [] } });
    await web.search("tile", {
      // @ts-expect-error Exa's deprecated fields are not in the types
      crawledAfter: "2026-01-01",
      includeText: ["x"],
    });

    expect(nth(calls, 0).body).toStrictEqual({
      contents: { highlights: true },
      query: "tile",
    });
  });

  it("steers highlights and drops them when asked", async () => {
    const steered = client({ body: { results: [] } });
    await steered.web.search("tile", {
      highlights: { query: "glaze" },
      maxCharsPerResult: 500,
      summary: { query: "who makes it" },
    });

    expect(nth(steered.calls, 0).body).toMatchObject({
      contents: {
        highlights: { maxCharacters: 500, query: "glaze" },
        summary: { query: "who makes it" },
      },
    });

    const capped = client({ body: { results: [] } });
    await capped.web.search("tile", { maxCharsPerResult: 400 });

    expect(nth(capped.calls, 0).body).toStrictEqual({
      contents: { highlights: { maxCharacters: 400 } },
      query: "tile",
    });

    const plain = client({ body: { results: [] } });
    await plain.web.search("tile", { highlights: false });

    expect(nth(plain.calls, 0).body).toStrictEqual({ query: "tile" });
  });

  it("caps page text and asks for links", async () => {
    const { web, calls } = client({ body: { results: [] } });
    await web.search("tile", {
      highlights: false,
      linkLimit: 100,
      maxContentChars: 4000,
    });

    expect(nth(calls, 0).body).toStrictEqual({
      contents: { extras: { links: 100 }, text: { maxCharacters: 4000 } },
      query: "tile",
    });
  });

  it("accepts a legacy type Exa still serves", async () => {
    const { web, calls } = client({ body: { results: [] } });
    await web.search("tile", { type: "fast" });

    expect(nth(calls, 0).body).toMatchObject({ type: "fast" });
  });

  it("normalizes results, meta, warnings and notices", async () => {
    const { web } = client({
      body: {
        costDollars: { total: 0.007 },
        notices: [{ code: "NOTE", message: "y was adjusted", path: "y" }],
        requestId: "req_1",
        results: [
          {
            author: "Ada",
            entities: [{ name: "A Ltd", type: "company" }],
            favicon: "https://a.test/f.ico",
            highlightScores: [0.9, 0.5],
            highlights: ["one", "two"],
            image: "https://a.test/i.png",
            publishedDate: "2026-01-01T00:00:00.000Z",
            summary: "kept in raw",
            text: "body",
            title: "A",
            url: "https://a.test",
          },
        ],
        warnings: [
          { code: "IGNORED_FIELD", message: "x was ignored", path: "x" },
        ],
      },
    });

    const response = await web.search("tile");

    expect(response.results).toStrictEqual([
      {
        author: "Ada",
        content: "body",
        favicon: "https://a.test/f.ico",
        image: "https://a.test/i.png",
        publishedAt: "2026-01-01T00:00:00.000Z",
        snippet: "one … two",
        title: "A",
        url: "https://a.test",
      },
    ]);
    expect(response.meta).toStrictEqual({
      requestId: "req_1",
      usage: { costUsd: 0.007 },
      warnings: ["x was ignored", "y was adjusted"],
    });
    expect(response.answer).toBeUndefined();
    expect(response.raw).toHaveProperty("results.0.entities.length", 1);
  });

  it("fills answer from the generated output", async () => {
    const text = client({
      body: {
        output: { content: "Portmore is glazed ceramic.", grounding: [] },
        results: [],
      },
    });

    const answered = await text.web.search("tile", {
      outputSchema: { description: "one sentence", type: "text" },
      systemPrompt: "Be brief",
    });

    expect(nth(text.calls, 0).body).toMatchObject({
      outputSchema: { description: "one sentence", type: "text" },
      systemPrompt: "Be brief",
    });
    expect(answered.answer).toBe("Portmore is glazed ceramic.");

    const object = client({
      body: {
        output: { content: { sku: "T1" }, grounding: [] },
        results: [],
      },
    });

    const structured = await object.web.search("tile", {
      outputSchema: { properties: { sku: { type: "string" } }, type: "object" },
    });

    expect(structured.answer).toBe('{"sku":"T1"}');
  });

  it("refuses options Exa rejects, before sending anything", async () => {
    const { web, calls } = client();

    const refused = async (options: ExaSearchOptions, pattern: RegExp) => {
      await refusesSearch(web, options, pattern);
    };

    await refused({ summary: true, type: "lite" }, /lite.*summary/u);
    await refused({ maxAge: 0, type: "lite" }, /lite.*maxAge/u);
    await refused({ additionalQueries: ["x"] }, /additionalQueries/u);
    await refused(
      { additionalQueries: ["x"], type: "fast" },
      /additionalQueries/u
    );
    await refused(
      { category: "company", publishedAfter: "2026-01-01" },
      /company/u
    );
    await refused(
      { category: "people", excludeDomains: ["a.test"] },
      /people/u
    );
    await refused(
      { highlights: false, maxCharsPerResult: 500 },
      /maxCharsPerResult/u
    );
    await refused({ linkLimit: 10, type: "lite" }, /lite.*linkLimit/u);
    await refused({ content: false, maxContentChars: 500 }, /maxContentChars/u);
    await refused({ maxContentChars: 0 }, /maxContentChars/u);
    await refused({ maxCharsPerResult: 0 }, /maxCharsPerResult/u);
    await refused({ maxCharsPerResult: 1.5 }, /maxCharsPerResult/u);

    expect(calls).toHaveLength(0);
  });
});

describe("exa read", () => {
  it("reads one URL through /contents", async () => {
    const { web, calls } = client({
      body: {
        results: [{ text: "# Portmore", url }],
        statuses: [{ id: url, source: "cached", status: "success" }],
      },
    });

    await web.read(url, {
      imageLimit: 0,
      linkLimit: 10,
      maxAge: 0,
      maxCharsPerResult: 600,
      maxContentChars: 2000,
      query: "size",
      snapshotAsOf: "2026-01-15",
      summary: { query: "what is it" },
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/contents");
    expect(nth(calls, 0).body).toStrictEqual({
      extras: { links: 10 },
      highlights: { maxCharacters: 600, query: "size" },
      maxAgeHours: 0,
      snapshotAsOf: "2026-01-15",
      summary: { query: "what is it" },
      text: { maxCharacters: 2000 },
      urls: [url],
    });
  });

  it("asks for plain text and 100 links and images by default, and converts maxAge to hours", async () => {
    const { web, calls } = client({
      body: { results: [{ url }], statuses: [{ id: url, status: "success" }] },
    });

    await web.read(url, { maxAge: 90_000 });

    expect(nth(calls, 0).body).toStrictEqual({
      extras: { imageLinks: 100, links: 100 },
      maxAgeHours: 25,
      text: true,
      urls: [url],
    });
  });

  it("normalizes the page and its meta", async () => {
    const { web } = client({
      body: {
        costDollars: { total: 0.002 },
        requestId: "req_2",
        results: [
          {
            author: "Tilebar",
            extras: {
              imageLinks: ["https://x.test/i.jpg"],
              links: ["https://x.test"],
            },
            favicon: "https://tilebar.com/f.ico",
            highlights: ["3x8"],
            image: "https://tilebar.com/i.png",
            publishedDate: "2026-02-02",
            summary: "A tile.",
            text: "# Portmore",
            title: "Portmore",
            url,
          },
        ],
        statuses: [{ id: url, status: "success" }],
      },
    });

    const page = await web.read(url);

    expect(page).toMatchObject({
      author: "Tilebar",
      excerpts: ["3x8"],
      favicon: "https://tilebar.com/f.ico",
      image: "https://tilebar.com/i.png",
      images: ["https://x.test/i.jpg"],
      links: ["https://x.test"],
      markdown: "# Portmore",
      meta: { requestId: "req_2", usage: { costUsd: 0.002 } },
      publishedAt: "2026-02-02",
      summary: "A tile.",
      title: "Portmore",
      url,
    });
  });

  it("maps a per-URL failure to an error code", async () => {
    const failing = readFailing;

    await expect(failing({ tag: "CRAWL_NOT_FOUND" })).rejects.toMatchObject({
      code: "NotFound",
    });
    await expect(failing({ tag: "CRAWL_TIMEOUT" })).rejects.toMatchObject({
      code: "Timeout",
    });
    await expect(
      failing({ httpStatusCode: 403, tag: "SOURCE_NOT_AVAILABLE" })
    ).rejects.toMatchObject({
      code: "ProviderError",
      message: expect.stringContaining("SOURCE_NOT_AVAILABLE"),
      status: 403,
    });
    await expect(failing({ httpStatusCode: 404 })).rejects.toMatchObject({
      code: "NotFound",
    });
  });

  it("reports a response with no result at all", async () => {
    const { web } = client({ body: { results: [], statuses: [] } });

    await expect(web.read(url)).rejects.toMatchObject({
      code: "ProviderError",
    });
  });

  it("refuses zero or non-integer character caps before sending", async () => {
    const { web, calls } = client();

    await expect(web.read(url, { maxCharsPerResult: 0 })).rejects.toMatchObject(
      { code: "InvalidRequest", provider: "exa" }
    );
    await expect(web.read(url, { maxContentChars: 0 })).rejects.toMatchObject({
      code: "InvalidRequest",
      provider: "exa",
    });
    await expect(
      web.read(url, { maxContentChars: 12.5 })
    ).rejects.toMatchObject({ code: "InvalidRequest", provider: "exa" });
    expect(calls).toHaveLength(0);
  });
});

describe("exa readMany", () => {
  const second = "https://example.test/b";

  it("sends every URL in one /contents call", async () => {
    const { web, calls } = client({ body: { results: [], statuses: [] } });
    await web.readMany([url, second], { maxAge: 3600 });

    expect(calls).toHaveLength(1);
    expect(nth(calls, 0).url.pathname).toBe("/contents");
    expect(nth(calls, 0).body).toMatchObject({
      maxAgeHours: 1,
      urls: [url, second],
    });
  });

  it("returns pages and lists per-URL failures instead of throwing", async () => {
    const { web } = client({
      body: {
        costDollars: { total: 0.004 },
        requestId: "req_3",
        results: [{ text: "body", title: "Portmore", url }],
        statuses: [
          { id: url, status: "success" },
          {
            error: { httpStatusCode: 404, tag: "CRAWL_NOT_FOUND" },
            id: second,
            status: "error",
          },
        ],
      },
    });

    const batch = await web.readMany([url, second]);

    expect(batch.pages).toHaveLength(1);
    expect(batch.pages[0]).toMatchObject({
      markdown: "body",
      title: "Portmore",
      url,
    });
    expect(batch.failed).toStrictEqual([
      { error: "CRAWL_NOT_FOUND", url: second },
    ]);
    expect(batch.meta).toStrictEqual({
      requestId: "req_3",
      usage: { costUsd: 0.004 },
    });
  });

  it("refuses an empty list and more than 100 URLs", async () => {
    const { web, calls } = client();

    await expect(web.readMany([])).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      web.readMany(Array.from({ length: 101 }, (_, n) => `https://a.test/${n}`))
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("exa extract", () => {
  it("parses a schema summary from /contents", async () => {
    const { web, calls } = client({
      body: {
        costDollars: { total: 0.001 },
        requestId: "req_4",
        results: [{ summary: '{"sku":"TLPRSRNAQU3X8"}', url }],
        statuses: [{ id: url, status: "success" }],
      },
    });

    const result = await web.extract(url, {
      maxAge: 0,
      prompt: "the selected tile",
      schema,
    });

    expect(result.data).toStrictEqual({ sku: "TLPRSRNAQU3X8" });
    expect(result.meta).toStrictEqual({
      requestId: "req_4",
      usage: { costUsd: 0.001 },
    });
    expect(nth(calls, 0).url.pathname).toBe("/contents");
    expect(nth(calls, 0).body).toStrictEqual({
      maxAgeHours: 0,
      summary: { query: "the selected tile", schema },
      urls: [url],
    });
  });

  it("reports a missing summary", async () => {
    const { web } = client({
      body: { results: [{ url }], statuses: [{ id: url, status: "success" }] },
    });

    await expect(web.extract(url, { schema })).rejects.toMatchObject({
      code: "ProviderError",
    });
  });
});

describe("exa answer", () => {
  it("fails loudly when Exa returns no answer text", async () => {
    const { web } = client({ body: { answer: "", citations: [] } });

    await expect(web.answer("q")).rejects.toMatchObject({
      code: "ProviderError",
    });
  });

  it("calls /answer and returns the cited answer", async () => {
    const { web, calls } = client({
      body: {
        answer: "Portmore is ceramic.",
        citations: [
          { text: "ignored", title: "Portmore", url },
          { title: "Portmore again", url },
        ],
        costDollars: { total: 0.005 },
        requestId: "req_5",
      },
    });

    const result = await web.answer("What is Portmore?", {
      country: "US",
      model: "exa-pro",
      systemPrompt: "Be brief",
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/answer");
    expect(nth(calls, 0).body).toStrictEqual({
      model: "exa-pro",
      query: "What is Portmore?",
      systemPrompt: "Be brief",
      userLocation: { country: "US" },
    });
    expect(result).toMatchObject({
      answer: "Portmore is ceramic.",
      citations: [{ title: "Portmore", url }],
      meta: { requestId: "req_5", usage: { costUsd: 0.005 } },
    });
    expect(result.output).toBeUndefined();
  });

  it("returns each citation's page text when asked", async () => {
    const { web, calls } = client({
      body: {
        answer: "Portmore is ceramic.",
        citations: [{ text: "the page", title: "Portmore", url }],
      },
    });

    const result = await web.answer("What is Portmore?", { content: true });

    expect(nth(calls, 0).body).toStrictEqual({
      query: "What is Portmore?",
      text: true,
    });
    expect(result.citations).toStrictEqual([
      { content: "the page", title: "Portmore", url },
    ]);
  });

  it("returns a structured answer as output", async () => {
    const { web, calls } = client({
      body: { answer: { sku: "T1" }, citations: [] },
    });

    const result = await web.answer("SKU?", { schema });

    expect(nth(calls, 0).body).toMatchObject({ outputSchema: schema });
    expect(result.output).toStrictEqual({ sku: "T1" });
    expect(result.answer).toBe('{"sku":"T1"}');
  });
});

describe("exa capabilities", () => {
  it("offers only what Exa has", () => {
    const { web } = client();

    expect(web.capabilities).toMatchObject({
      answer: true,
      crawl: false,
      extract: true,
      images: false,
      map: false,
      monitor: true,
      read: true,
      readMany: true,
      research: true,
      search: true,
      usage: false,
    });
  });
});
